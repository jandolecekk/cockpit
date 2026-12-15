// Smoke tests for every page: the production build served by `next start` with a temporary
// cockpit, once with the demo data (scripts/demo.ts) and once empty (as right after install),
// each in English and Czech. Every route must answer with its status, a <title> naming the page,
// its heading and a few landmarks, and no Next.js error markers in the HTML.
//
//   npm run build && npm run test:pages
//
// Not part of `npm test` (test/*.test.ts): it needs the build. Your own data/cockpit.db and
// cockpit.config.json are never touched: each server gets its own temp folder (COCKPIT_DB,
// COCKPIT_CONFIG, COCKPIT_HOME) and a free port.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { dictionaryOf, type Dict, type Language } from "../../lib/i18n.ts";

const REPO = path.resolve(import.meta.dirname, "..", "..");
const NEXT_BIN = path.join(REPO, "node_modules", "next", "dist", "bin", "next");
const READY_MS = 30_000;
const REQUEST_MS = 15_000;

type Data = "demo" | "empty";
type Variant = { data: Data; lang: Language; name: string; dir: string; port: number; server?: ChildProcess; log: string[]; exited?: string };

const variants: Variant[] = (["demo", "empty"] as const).flatMap((data) =>
  (["en", "cs"] as const).map((lang) => ({ data, lang, name: `${data} · ${lang}`, dir: "", port: 0, log: [] })),
);

const BUILD_ID = path.join(REPO, ".next", "BUILD_ID");
if (!fs.existsSync(BUILD_ID)) {
  console.error("test:pages needs a production build: run `npm run build` first.");
  process.exit(1);
}
// The pages tested are the build's, not the source's: say so when the source is newer.
{
  const newest = (dir: string): number =>
    fs.readdirSync(dir, { withFileTypes: true }).reduce((m, e) => {
      const p = path.join(dir, e.name);
      return Math.max(m, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs);
    }, 0);
  const source = Math.max(...["app", "components", "lib"].map((d) => newest(path.join(REPO, d))));
  if (source > fs.statSync(BUILD_ID).mtimeMs) console.warn("test:pages: app/, components/ or lib/ changed after the last build; run `npm run build` to test the current code.");
}

// ---------------------------------------------------------------------------------------------
// Servers

/** A port nothing listens on right now, from the system. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });
}

/** Demo data or an empty cockpit in a temp folder, written by scripts/demo.ts itself. */
async function makeCockpit(v: Variant) {
  v.dir = fs.mkdtempSync(path.join(os.tmpdir(), `cockpit-pages-${v.data}-${v.lang}-`));
  const args = ["--no-warnings", path.join(REPO, "scripts", "demo.ts"), ...(v.data === "empty" ? ["--empty"] : [])];
  await promisify(execFile)(process.execPath, args, { cwd: REPO, env: { ...env(v), COCKPIT_DEMO_DIR: v.dir, COCKPIT_DEMO_LANG: v.lang } });
}

function env(v: Variant): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = {
    ...process.env,
    COCKPIT_HOME: v.dir,
    COCKPIT_DB: path.join(v.dir, "demo.db"),
    COCKPIT_CONFIG: path.join(v.dir, "demo.config.json"),
    NEXT_TELEMETRY_DISABLED: "1",
  };
  delete e.PORT;
  delete e.NODE_OPTIONS; // node --test passes its own; the server needs none
  return e;
}

/** Start the server; when the free port was taken in the meantime (EADDRINUSE), once more on another. */
async function startServer(v: Variant) {
  try {
    await launch(v);
  } catch (e) {
    if (!v.log.some((l) => l.includes("EADDRINUSE"))) throw e;
    v.log.push(`(port ${v.port} was taken, trying another)`);
    v.server = v.exited = undefined;
    await launch(v);
  }
}

async function launch(v: Variant) {
  v.port = await freePort();
  // Own process group, so stopping it stops anything it started too.
  const child = spawn(process.execPath, [NEXT_BIN, "start", "-H", "127.0.0.1", "-p", String(v.port)], {
    cwd: REPO,
    env: env(v),
    stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
  });
  v.server = child;
  const keep = (b: Buffer) => v.log.push(...b.toString().split("\n").filter((l) => l.trim()));
  child.stdout!.on("data", keep);
  child.stderr!.on("data", keep);
  child.on("exit", (code, signal) => {
    if (v.server === child) v.exited = `exited with ${signal ?? code}`;
  });
  // Ready: the probe answers, and it is this server that answers (still running, and its log
  // says it listens on this port), not something else that took the port first.
  const listening = `127.0.0.1:${v.port}`;
  const until = Date.now() + READY_MS;
  while (Date.now() < until) {
    if (v.exited) throw new Error(`[${v.name}] next start ${v.exited}\n${logTail(v)}`);
    try {
      const r = await fetch(`http://127.0.0.1:${v.port}/api/changes`, { signal: AbortSignal.timeout(2000) });
      if (r.ok && !v.exited && v.log.some((l) => l.includes(listening))) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`[${v.name}] next start did not answer within ${READY_MS / 1000} s\n${logTail(v)}`);
}

function killServer(v: Variant, signal: NodeJS.Signals = "SIGTERM") {
  const child = v.server;
  if (!child?.pid || v.exited) return;
  try {
    if (process.platform !== "win32") process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    // already gone
  }
}

async function stopServer(v: Variant) {
  const child = v.server;
  if (!child || v.exited) return;
  const gone = new Promise<void>((r) => child.once("exit", () => r()));
  killServer(v);
  const timer = setTimeout(() => killServer(v, "SIGKILL"), 5000);
  await gone;
  clearTimeout(timer);
}

function logTail(v: Variant, n = 30): string {
  return v.log.length ? `server log (last ${Math.min(n, v.log.length)} lines):\n  ${v.log.slice(-n).join("\n  ")}` : "server log: empty";
}

// A crash, Ctrl-C or a kill must not leave servers or temp folders behind.
process.on("exit", () => {
  for (const v of variants) {
    killServer(v, "SIGKILL");
    if (v.dir) fs.rmSync(v.dir, { recursive: true, force: true });
  }
});
process.on("SIGINT", () => process.exit(130));
process.on("SIGTERM", () => process.exit(143));

before(async () => {
  await Promise.all(variants.map((v) => makeCockpit(v)));
  await Promise.all(variants.map((v) => startServer(v)));
});

after(async () => {
  await Promise.all(variants.map((v) => stopServer(v)));
  for (const v of variants) if (v.dir) fs.rmSync(v.dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------------------------
// Reading a page

type Page = { status: number; html: string; title: string; h1: string[]; text: string; flight: string };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e.toLowerCase()] ?? m),
  );
}
/** Visible text: no scripts, styles, comments or tags; entities decoded; whitespace collapsed. */
function textOf(html: string): string {
  const bare = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<template\b[\s\S]*?<\/template>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ");
  return decode(bare).replace(/\s+/g, " ").trim();
}
/** The React Server Components payload inlined in the page (self.__next_f.push([1, "…"])). */
function flightOf(html: string): string {
  let out = "";
  for (const m of html.matchAll(/self\.__next_f\.push\((\[[\s\S]*?\])\)<\/script>/g)) {
    try {
      const chunk: unknown = JSON.parse(m[1]);
      if (Array.isArray(chunk) && chunk[0] === 1 && typeof chunk[1] === "string") out += chunk[1];
    } catch {
      // not a data chunk
    }
  }
  return out;
}

async function get(v: Variant, route: string): Promise<Page> {
  const r = await fetch(`http://127.0.0.1:${v.port}${route}`, { redirect: "manual", signal: AbortSignal.timeout(REQUEST_MS) });
  const html = await r.text();
  const head = /<title>([\s\S]*?)<\/title>/i.exec(html);
  const h1 = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => textOf(m[1]));
  return { status: r.status, html, title: head ? decode(head[1]).trim() : "", h1, text: textOf(html), flight: flightOf(html) };
}

/** A raw HTTP request, for headers fetch() will not send as given (Host). */
function raw(v: Variant, route: string, opts: { method?: string; headers?: Record<string, string> } = {}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: v.port, path: route, method: opts.method ?? "GET", headers: opts.headers, timeout: REQUEST_MS }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", reject);
    req.end();
  });
}

// ---------------------------------------------------------------------------------------------
// What a page must show

type Expect = {
  status?: number;
  /** The page's name in the <title>, before " · Cockpit"; a RegExp for a title that varies. */
  title: string | RegExp;
  /** Text the <h1> must contain. */
  h1?: string;
  /** Visible text the page must show (outside scripts). */
  text?: string[];
  /** Visible text the page must not show. */
  absent?: string[];
  /** Strings the raw HTML must contain anywhere (markup, or data handed to client components). */
  raw?: string[];
};

/**
 * What a failed render leaves in the HTML of this Next.js version:
 * - `<html id="__next_error__">`: the shell rendered when the page threw before streaming began
 *   (a 500, or a notFound() thrown in a page, which then renders the not-found UI in the browser);
 * - Next's built-in error page text;
 * - `<!--$!-->`, `$RX(` and `data-dgst`: a part of the page that threw while streaming, left to
 *   the browser to render again (the status stays 200);
 * - an error row (`<id>:E{…}`) in the inlined Server Components payload.
 */
function errorMarkers(p: Page): string[] {
  const found: string[] = [];
  if (/<html[^>]*\bid="__next_error__"/.test(p.html)) found.push('error shell <html id="__next_error__">');
  for (const s of ["This page couldn’t load", "A server error occurred", "Application error"]) if (p.text.includes(s)) found.push(`Next.js error text "${s}"`);
  if (p.html.includes("<!--$!-->")) found.push("a Suspense boundary that failed on the server (<!--$!-->)");
  if (p.html.includes("$RX(")) found.push("client-render-after-error script ($RX)");
  if (p.html.includes("data-dgst=")) found.push("error digest (data-dgst)");
  for (const m of p.flight.matchAll(/^[0-9a-f]+:E(\{.*)$/gm)) found.push(`error in the Server Components payload: ${m[1].slice(0, 200)}`);
  return found;
}

function check(v: Variant, d: Dict, route: string, p: Page, e: Expect): string[] {
  const problems: string[] = [];
  const status = e.status ?? 200;
  if (p.status !== status) problems.push(`status ${p.status}, expected ${status}`);
  if (!p.title) problems.push("no <title> or an empty one");
  else if (typeof e.title === "string" ? p.title !== `${e.title} · Cockpit` : !e.title.test(p.title))
    problems.push(`<title> is "${p.title}", expected ${typeof e.title === "string" ? `"${e.title} · Cockpit"` : e.title}`);

  if (status === 404) {
    // An unknown URL renders the not-found page on the server. A notFound() thrown by a page
    // (an unknown project or person) answers 404 with the error shell and the not-found UI in
    // the payload, which the browser renders: allowed, as long as that is all that went wrong.
    if (!p.html.includes('name="robots" content="noindex"')) problems.push("404 without noindex");
    const shell = /<html[^>]*\bid="__next_error__"/.test(p.html);
    const shown = shell ? p.flight.includes(`"children":${JSON.stringify(d.notFound)}`) : p.text.includes(d.notFound);
    if (!shown) problems.push(`the not-found text "${d.notFound}" is missing`);
    const markers = errorMarkers(p).filter((m) => !(shell && (m.startsWith("error shell") || m.includes('"digest":"NEXT_HTTP_ERROR_FALLBACK;404"'))));
    problems.push(...markers.map((m) => `error marker: ${m}`));
    return problems;
  }

  problems.push(...errorMarkers(p).map((m) => `error marker: ${m}`));
  if (p.html.includes("NEXT_HTTP_ERROR_FALLBACK")) problems.push("a notFound() or other access error after streaming began");
  if (!new RegExp(`<html[^>]*\\blang="${v.lang}"`).test(p.html)) problems.push(`<html lang="${v.lang}"> is missing`);
  if (e.h1 !== undefined) {
    if (!p.h1.length) problems.push(`no <h1> (expected "${e.h1}")`);
    else if (!p.h1.some((h) => h.includes(e.h1!))) problems.push(`<h1> is "${p.h1.join('", "')}", expected it to contain "${e.h1}"`);
  }
  for (const s of e.text ?? []) if (!p.text.includes(s)) problems.push(`missing text "${s}"`);
  for (const s of e.absent ?? []) if (p.text.includes(s)) problems.push(`shows "${s}", which it should not`);
  for (const s of e.raw ?? []) if (!p.html.includes(s)) problems.push(`missing in the HTML: ${s}`);
  return problems;
}

/** Fetch a route and check it; on failure name the variant and route, list every problem, add the server log. */
async function expectPage(v: Variant, route: string, e: Expect): Promise<Page> {
  const d = dictionaryOf(v.lang);
  const p = await get(v, route);
  const problems = check(v, d, route, p, e);
  if (problems.length) assert.fail(`[${v.name}] ${route}\n  - ${problems.join("\n  - ")}\n${logTail(v, 15)}`);
  return p;
}

// Demo content (scripts/demo.ts); the UI strings come from the dictionary of the language served.
const DEMO = {
  project: "Website relaunch",
  leftOff: "Pricing page is built behind a flag",
  newTask: "Send interview feedback for candidate C",
  openTask: "Ship the pricing page to staging",
  person: "Anna Novak",
  newest: "Chloe: hero copy by Friday",
  match: "pipeline: column allowlist (in review)",
};

for (const v of variants) {
  const d = dictionaryOf(v.lang);
  const demo = v.data === "demo";
  const notFound = { status: 404, title: d.notFoundTitle };
  const page = (route: string, e: Expect) => async () => void (await expectPage(v, route, e));

  describe(v.name, () => {
    test(
      "/ (Today)",
      page("/", {
        title: d.today,
        h1: "Alex",
        text: demo ? [d.fresh, DEMO.newTask, d.fullBrief, d.waiting] : [d.neverSynced, d.start1Title],
      }),
    );

    test("/tasks", page("/tasks", { title: d.tasks, h1: d.tasks, text: demo ? [DEMO.openTask] : [] }));

    test("/projects", page("/projects", { title: d.projects, h1: d.projects, text: [demo ? DEMO.project : d.noProjects] }));

    test(
      "/projects/<slug>",
      page("/projects/website", demo ? { title: DEMO.project, h1: DEMO.project, text: [d.leftOff, DEMO.leftOff, d.openTasksTitle] } : notFound),
    );

    test("/people and a person", async () => {
      const list = await expectPage(v, "/people", { title: d.peopleAndTopics, h1: d.peopleAndTopics, text: [demo ? DEMO.person : d.noPeople] });
      const links = [...new Set([...list.html.matchAll(/href="(\/people\/\d+)"/g)].map((m) => m[1]))];
      if (!demo) {
        assert.deepEqual(links, [], `[${v.name}] /people links to people in an empty cockpit`);
        await expectPage(v, "/people/1", notFound);
        return;
      }
      assert.ok(links.length, `[${v.name}] /people links to no person`);
      // The first person listed: the page is named after them and shows where they appear.
      const page = await get(v, links[0]);
      const name = page.title.replace(/ · Cockpit$/, "");
      await expectPage(v, links[0], { title: name, h1: name, text: [d.appearsIn] });
      assert.ok(list.text.includes(name), `[${v.name}] ${links[0]} is "${name}", who is not on /people`);
    });

    test("/people/<unknown>", page("/people/999999", notFound));

    test(
      "/graph",
      page("/graph", { title: d.graph, h1: d.graph, text: [d.graphHint, ...(demo ? [] : [d.noPeople])], raw: demo ? [DEMO.project, DEMO.person] : [] }),
    );

    test("/timeline, its search and paging", async () => {
      if (!demo) {
        await expectPage(v, "/timeline", { title: d.timeline, h1: d.timeline, text: [d.noContext], absent: [d.timelineOlder] });
        await expectPage(v, "/timeline?q=allowlist", { title: d.timeline, h1: d.timeline, text: [d.nothing] });
        return;
      }
      const first = await expectPage(v, "/timeline", { title: d.timeline, h1: d.timeline, text: [DEMO.newest, d.timelineOlder], absent: [d.timelineNewest] });
      await expectPage(v, "/timeline?q=allowlist", { title: d.timeline, h1: d.timeline, text: [DEMO.match], absent: [DEMO.newest] });
      await expectPage(v, "/timeline?q=zzqx-nothing-matches", { title: d.timeline, h1: d.timeline, text: [d.nothing] });
      const older = /href="(\/timeline\?before=[^"]+)"/.exec(first.html)?.[1];
      assert.ok(older, `[${v.name}] /timeline has no "${d.timelineOlder}" link`);
      await expectPage(v, decode(older), { title: d.timeline, h1: d.timeline, text: [d.timelineNewest], absent: [DEMO.newest] });
    });

    test("/review", page("/review", { title: new RegExp(`^${d.week} \\d{1,2} · Cockpit$`), h1: d.weekReview }));

    test("/time", async () => {
      // Last week is whole in the demo (this week may not have started yet when the test runs).
      const lastWeek = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
      if (!demo) {
        await expectPage(v, "/time", { title: d.timeTitle, h1: d.timeTitle, text: [d.timeEmpty, d.timeHowTo], absent: [d.timeShare] });
        return;
      }
      await expectPage(v, `/time?w=${lastWeek}`, { title: d.timeTitle, h1: d.timeTitle, text: [d.timeShare, d.timeDays, d.timeMeetingLabel, DEMO.project, d.timeHowTo] });
    });

    test(
      "/close",
      page("/close", { title: d.closeDay, h1: d.closeDay, text: demo ? [d.closeDone] : [d.closeDoneNone, d.closeLeftNone] }),
    );

    test("/settings", page("/settings", { title: d.settings, h1: d.settings, raw: ['name="language"', 'href="/settings/notifications"'] }));

    test(
      "/settings/notifications",
      page("/settings/notifications", { title: `${d.setNotifications} · ${d.settings}`, h1: d.settings, raw: ['id="set-notifications-enabled"', 'role="switch"'] }),
    );

    test("/settings/phone", page("/settings/phone", { title: `${d.setPhone} · ${d.settings}`, h1: d.settings, raw: ['id="set-phone-enabled"'] }));

    test("an unknown Settings category is a 404", page("/settings/no-such-section", notFound));

    test("an unknown page is a 404", page("/no-such-page", notFound));

    test("/api/changes", async () => {
      const r = await fetch(`http://127.0.0.1:${v.port}/api/changes`, { signal: AbortSignal.timeout(REQUEST_MS) });
      assert.equal(r.status, 200, `[${v.name}] /api/changes answered ${r.status}`);
      const body = (await r.json()) as { stamp?: unknown };
      assert.ok(typeof body.stamp === "string" && body.stamp.length > 0, `[${v.name}] /api/changes has no stamp: ${JSON.stringify(body)}`);
    });

    test("a foreign Host, another port or a cross-site change is refused", async () => {
      const ok = await raw(v, "/", { headers: { host: `localhost:${v.port}` } });
      assert.equal(ok.status, 200, `[${v.name}] Host localhost:${v.port} answered ${ok.status}`);
      const foreign = await raw(v, "/", { headers: { host: "cockpit.example.com" } });
      assert.equal(foreign.status, 403, `[${v.name}] Host cockpit.example.com answered ${foreign.status}, expected 403`);
      const port = await raw(v, "/api/changes", { headers: { host: `127.0.0.1:${v.port === 1 ? 2 : 1}` } });
      assert.equal(port.status, 403, `[${v.name}] a Host with another port answered ${port.status}, expected 403`);
      const cross = await raw(v, "/", { method: "POST", headers: { host: `127.0.0.1:${v.port}`, origin: "http://cockpit.example.com" } });
      assert.equal(cross.status, 403, `[${v.name}] a POST from another site answered ${cross.status}, expected 403`);
    });

    test("the server logged no errors", () => {
      const errors = v.log.filter((l) => /⨯|\bError\b|exception/i.test(l));
      assert.deepEqual(errors, [], `[${v.name}] the server logged errors\n${logTail(v)}`);
    });
  });
}
