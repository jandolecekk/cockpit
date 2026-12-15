// Export your data (lib/export.ts): JSON, CSV and Markdown on a small made-up cockpit, and the CLI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { REPO, tempCockpit } from "./helpers.ts";

// Values that live only in the config: none may reach an export.
const { dir, db: dbFile, cfg } = tempCockpit({ allowedHosts: ["config-only-host.lan"], guard: { block: ["ConfigOnlyTerm"], allow: [] }, userEmails: ["config-only@example.com"] });
const db = await import("../lib/db.ts");
const ex = await import("../lib/export.ts");
const { VERSION } = await import("../lib/version.ts");

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const sql = (q: string, ...args: (string | number | null)[]) => db.getDb().prepare(q).run(...args);

// ---------- fixture ----------
db.upsertProject({ slug: "website", name: "Website relaunch", left_off: "Pricing page built", next_step: "Ship it to staging" });
db.upsertProject({ slug: "onboarding", name: "Onboarding emails", status: "paused" });
db.upsertProject({ slug: "old-site", name: "Old site", status: "done" });
const open1 = db.createTask({ title: "Ship the pricing page", project: "website", due: "2026-12-20" }).task;
const doing = db.createTask({ title: "Write the FAQ", project: "website" }).task;
db.updateTask(doing.id, { status: "doing" });
const waiting = db.createTask({ title: "Logo files", project: "website" }).task;
db.updateTask(waiting.id, { status: "waiting", waiting_on: "Chloe Martin" });
const doneRecent = db.createTask({ title: "Pick the hosting", project: "website" }).task;
db.updateTask(doneRecent.id, { status: "done" });
const doneOld = db.createTask({ title: "Old audit", project: "website" }).task;
db.updateTask(doneOld.id, { status: "done" });
sql("UPDATE tasks SET done_at = ?, updated_at = ? WHERE id = ?", ago(60), ago(60), doneOld.id);
const dropped = db.createTask({ title: "Try a chatbot", project: "onboarding" }).task;
db.updateTask(dropped.id, { status: "dropped" });
const tricky = db.createTask({ title: 'Call Zoë, then "decide", maybe', notes: "line one\nline two, with a comma\r\nand \"quotes\"" }).task;
const formula = db.createTask({ title: "=HYPERLINK(\"http://example.com\")" }).task;
db.createTask({ title: "Žluťoučký kůň úpěl ďábelské ódy" });

const kickoff = db.pushContext({ kind: "meeting", title: "Kickoff", project: "website", people: ["Chloe Martin"], topics: ["pricing"], related_projects: ["onboarding"], ts: "2026-12-01T09:00:00Z" }).item;
const run = db.beginSync();
const undone = db.pushContext({ kind: "note", title: "Pushed by a sync that was undone", project: "website", people: ["Ben Carter"], sync_id: run.id }).item;
db.recordSync({ summary: "1 item", sync_id: run.id });
assert.ok(db.undoSync(run.id), "the run can be undone");
db.setEvents("2026-12-11", [{ start: "09:30", end: "09:45", title: "Team standup", attendees: ["Chloe Martin"] }]);
db.writeBrief("2026-12-11", "Today is about the website launch.");

// ---------- JSON ----------

test("JSON: version, time of export and every table, keys in a stable order", () => {
  const now = new Date("2026-12-13T08:00:00Z");
  const data = JSON.parse(ex.exportJson({ now }));
  assert.deepEqual(Object.keys(data), [
    "format",
    "format_version",
    "version",
    "exported_at",
    "projects",
    "tasks",
    "task_events",
    "context_items",
    "entities",
    "context_entities",
    "context_projects",
    "events",
    "briefs",
    "sync_runs",
    "work_blocks",
  ]);
  assert.equal(data.format, "cockpit-export");
  assert.equal(data.version, VERSION);
  assert.equal(data.exported_at, "2026-12-13T08:00:00.000Z");
  assert.deepEqual(
    data.projects.map((p: { slug: string }) => p.slug),
    ["old-site", "onboarding", "website"],
  );
  assert.deepEqual(Object.keys(data.tasks[0]).slice(0, 6), ["id", "title", "status", "project", "priority", "due"]);
  assert.deepEqual(Object.keys(data.task_events[0]), ["id", "task_id", "ts", "actor", "kind", "old_value", "new_value", "sync_id"]);
  // The same database gives the same text.
  assert.equal(ex.exportJson({ now }), ex.exportJson({ now }));
});

test("JSON: tasks of every status, their history, meetings, briefs and sync runs", () => {
  const data = ex.exportData();
  assert.deepEqual(
    [...new Set(data.tasks.map((t) => t.status))].sort(),
    ["doing", "done", "dropped", "todo", "waiting"],
  );
  assert.equal(data.tasks.length, 9);
  assert.ok(data.task_events.some((e) => e.task_id === dropped.id && e.kind === "status" && e.new_value === "dropped"));
  assert.deepEqual(
    data.events.map((e) => [e.date, e.start, e.end, e.title]),
    [["2026-12-11", "09:30", "09:45", "Team standup"]],
  );
  assert.equal(data.briefs[0].markdown, "Today is about the website launch.");
  assert.equal(data.sync_runs.length, 1);
  assert.ok(data.sync_runs[0].undone_at, "an undone run is still history");
});

test("JSON: context hidden by an undone sync is left out, with its links", () => {
  const data = ex.exportData();
  assert.deepEqual(
    data.context_items.map((c) => c.title),
    ["Kickoff"],
  );
  assert.ok(!JSON.stringify(data).includes("Pushed by a sync that was undone"));
  assert.ok(data.context_entities.every((l) => l.context_id === kickoff.id));
  assert.ok(!data.context_entities.some((l) => l.context_id === undone.id));
  assert.deepEqual(data.context_projects, [{ context_id: kickoff.id, project: "onboarding" }]);
  assert.ok(!("hidden_at" in data.context_items[0]));
  // People and topics are all there, even one seen only in hidden context.
  assert.deepEqual(data.entities.map((e) => e.name).sort(), ["Ben Carter", "Chloe Martin", "pricing"]);
});

test("JSON: timestamps are UTC ISO, dates stay dates", () => {
  sql("UPDATE context_items SET created_at = ? WHERE id = ?", "2026-12-01 09:00:00", kickoff.id);
  const data = ex.exportData();
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  for (const t of data.tasks) {
    assert.match(String(t.created_at), iso);
    assert.match(String(t.updated_at), iso);
  }
  assert.equal(data.context_items[0].created_at, "2026-12-01T09:00:00.000Z");
  assert.equal(data.tasks.find((t) => t.id === open1.id)!.due, "2026-12-20");
});

test("nothing from the config file is exported", () => {
  for (const text of [ex.exportJson(), ex.exportCsv({ includeDropped: true }), ex.exportMarkdown({ includeDropped: true })]) {
    for (const secret of ["config-only-host.lan", "ConfigOnlyTerm", "config-only@example.com", dir]) assert.ok(!text.includes(secret), secret);
  }
});

// ---------- CSV ----------

/** RFC 4180 reader, for checking what a spreadsheet app would see. */
function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") row.push(field), (field = "");
    else if (c === "\r" && text[i + 1] === "\n") {
      row.push(field), out.push(row), (row = []), (field = ""), i++;
    } else field += c;
  }
  assert.equal(field, "", "the file ends with CRLF");
  return out;
}

test("CSV: BOM, a header row, CRLF line ends", () => {
  const csv = ex.exportCsv();
  assert.ok(csv.startsWith("\uFEFFid,title,status,project,project_name,priority,due,waiting_on,created_by,created_at,updated_at,done_at,notes,source,source_ref\r\n"));
  assert.ok(csv.endsWith("\r\n"));
  const rows = parseCsv(csv.slice(1));
  assert.ok(rows.every((r) => r.length === ex.CSV_COLUMNS.length));
});

test("CSV: commas, quotes, line breaks and diacritics survive the round trip", () => {
  const rows = parseCsv(ex.exportCsv().slice(1));
  const header = rows[0];
  const col = (r: string[], name: string) => r[header.indexOf(name)];
  const row = rows.find((r) => col(r, "id") === String(tricky.id))!;
  assert.equal(col(row, "title"), 'Call Zoë, then "decide", maybe');
  assert.equal(col(row, "notes"), "line one\nline two, with a comma\r\nand \"quotes\"");
  assert.ok(rows.some((r) => col(r, "title") === "Žluťoučký kůň úpěl ďábelské ódy"));
  const site = rows.find((r) => col(r, "id") === String(open1.id))!;
  assert.deepEqual([col(site, "project"), col(site, "project_name"), col(site, "due"), col(site, "priority")], ["website", "Website relaunch", "2026-12-20", "2"]);
});

test("CSV: a text that a spreadsheet would run as a formula is kept as text", () => {
  assert.equal(ex.csvField("=SUM(A1:A3)"), "'=SUM(A1:A3)");
  assert.equal(ex.csvField("+1 for this"), "'+1 for this");
  assert.equal(ex.csvField("@everyone"), "'@everyone");
  assert.equal(ex.csvField("a, b"), '"a, b"');
  assert.equal(ex.csvField('say "hi"'), '"say ""hi"""');
  assert.equal(ex.csvField(null), "");
  assert.equal(ex.csvField(2), "2");
  const rows = parseCsv(ex.exportCsv().slice(1));
  assert.ok(rows.some((r) => r[0] === String(formula.id) && r[1] === "'=HYPERLINK(\"http://example.com\")"));
});

test("CSV: done tasks by default, dropped ones only when asked", () => {
  const ids = (o: Parameters<typeof ex.exportCsv>[0]) => parseCsv(ex.exportCsv(o).slice(1)).slice(1).map((r) => Number(r[0]));
  assert.ok(ids({}).includes(doneRecent.id) && ids({}).includes(doneOld.id));
  assert.ok(!ids({}).includes(dropped.id));
  assert.ok(!ids({ includeDone: false }).includes(doneRecent.id));
  assert.ok(ids({ includeDropped: true }).includes(dropped.id));
  assert.deepEqual(ids({}), [...ids({})].sort((a, b) => a - b), "rows by id");
});

// ---------- Markdown ----------

test("Markdown: per project its status, where I left off and next step, open tasks, then done of the last 30 days", () => {
  const md = ex.exportMarkdown({ language: "en" });
  const site = md.slice(md.indexOf("## Website relaunch"), md.indexOf("## Onboarding emails"));
  assert.match(site, /\*\*Status:\*\* Active/);
  assert.match(site, /\*\*Where I left off:\*\* Pricing page built/);
  assert.match(site, /\*\*Next step:\*\* Ship it to staging/);
  assert.ok(site.indexOf("### Open tasks") < site.indexOf("### Done in the last 30 days"));
  assert.ok(site.includes(`- [ ] Write the FAQ (in progress) #${doing.id}`));
  assert.ok(site.includes(`- [ ] Ship the pricing page (due 2026-12-20) #${open1.id}`));
  assert.match(site, new RegExp(`- \\[ \\] Logo files \\(waiting on Chloe Martin, due \\d{4}-\\d{2}-\\d{2}\\) #${waiting.id}`), "parking a task sets a follow-up date");
  assert.match(site, new RegExp(`- \\[x\\] Pick the hosting \\(done \\d{4}-\\d{2}-\\d{2}\\) #${doneRecent.id}`));
  assert.ok(!md.includes("Old audit"), "done more than 30 days ago");
  // In progress first, then to do, then waiting.
  assert.ok(site.indexOf("Write the FAQ") < site.indexOf("Ship the pricing page"));
  assert.ok(site.indexOf("Ship the pricing page") < site.indexOf("Logo files"));
});

test("Markdown: tasks without a project at the end; an archived project with nothing to list is left out", () => {
  const md = ex.exportMarkdown({ language: "en" });
  const loose = md.indexOf("## No project");
  assert.ok(loose > md.indexOf("## Website relaunch") && loose > md.indexOf("## Onboarding emails"));
  assert.ok(md.slice(loose).includes('- [ ] Call Zoë, then "decide", maybe'));
  assert.ok(!md.includes("## Old site"));
  assert.ok(md.startsWith(`# cockpit, `));
  assert.ok(md.includes(`from cockpit ${VERSION}.`));
});

test("Markdown: dropped tasks only when asked, done ones can be left out", () => {
  assert.ok(!ex.exportMarkdown().includes("Try a chatbot"));
  const md = ex.exportMarkdown({ includeDropped: true, includeDone: false, language: "en" });
  assert.ok(md.includes(`### Dropped\n\n- [ ] ~~Try a chatbot~~ #${dropped.id}`));
  assert.ok(!md.includes("Pick the hosting"));
});

test("Markdown: in Czech when asked", () => {
  const md = ex.exportMarkdown({ language: "cs" });
  for (const s of ["**Stav:** Aktivní", "**Kde jsem skončil:**", "### Otevřené tasky", "(termín 2026-12-20)", "(čekám na Chloe Martin, termín ", "## Bez projektu", "Hotové za posledních 30 dní"])
    assert.ok(md.includes(s), s);
});

// ---------- files and the CLI ----------

test("file names and content types", () => {
  const now = new Date("2026-12-13T08:00:00Z");
  assert.deepEqual(
    ex.EXPORT_FORMATS.map((f) => ex.exportFile(f, { now })).map((f) => [f.fileName, f.contentType]),
    [
      ["cockpit-2026-12-13.json", "application/json; charset=utf-8"],
      ["cockpit-2026-12-13.csv", "text/csv; charset=utf-8"],
      ["cockpit-2026-12-13.md", "text/markdown; charset=utf-8"],
    ],
  );
});

test("CLI arguments", () => {
  assert.deepEqual(ex.parseExportArgs([]), { format: "json", out: null, includeDone: true, includeDropped: false, help: false });
  assert.deepEqual(ex.parseExportArgs(["--format", "csv", "--out", "tasks.csv", "--no-done", "--dropped"]), {
    format: "csv",
    out: "tasks.csv",
    includeDone: false,
    includeDropped: true,
    help: false,
  });
  assert.deepEqual(ex.parseExportArgs(["--format=md", "-o", "snap.md"]), { format: "md", out: "snap.md", includeDone: true, includeDropped: false, help: false });
  assert.equal((ex.parseExportArgs(["--help"]) as { help: boolean }).help, true);
  for (const bad of [["--format", "xml"], ["--format"], ["--out"], ["--out", "--dropped"], ["-o", "-f", "csv"], ["--out="], ["--verbose"], ["extra"], ["--dropped=yes"]]) assert.ok("error" in ex.parseExportArgs(bad), bad.join(" "));
});

const cli = (...args: string[]) =>
  spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "export.ts"), ...args], {
    env: { ...process.env, COCKPIT_DB: dbFile, COCKPIT_CONFIG: cfg },
    encoding: "utf8",
  });

test("CLI: standard output by default, a file with --out", () => {
  const csv = cli("--format", "csv");
  assert.equal(csv.status, 0, csv.stderr);
  assert.ok(csv.stdout.startsWith("\uFEFFid,title,"));
  assert.ok(csv.stdout.includes("Žluťoučký kůň"));
  const json = cli();
  assert.equal(JSON.parse(json.stdout).format, "cockpit-export");
  const out = path.join(dir, "snapshot.md");
  const md = cli("--format", "md", "--out", out);
  assert.equal(md.status, 0, md.stderr);
  assert.equal(md.stdout, "");
  assert.ok(fs.readFileSync(out, "utf8").includes("## Website relaunch"));
});

test("CLI: a relative --out is the folder npm was run in, not the repository, and only the owner can read it", () => {
  const where = fs.mkdtempSync(path.join(dir, "run-from-"));
  const r = spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "export.ts"), "--format", "csv", "--out", "tasks.csv"], {
    // As under npm run: the script starts in the package folder, INIT_CWD is where npm was run.
    cwd: REPO,
    env: { ...process.env, COCKPIT_DB: dbFile, COCKPIT_CONFIG: cfg, INIT_CWD: where },
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  const file = path.join(where, "tasks.csv");
  assert.ok(fs.existsSync(file));
  assert.ok(!fs.existsSync(path.join(REPO, "tasks.csv")), "nothing in the repository");
  assert.ok(r.stderr.includes(file), "the real path is printed");
  if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  // A file that was already there is made private too.
  fs.chmodSync(file, 0o644);
  spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "export.ts"), "--out", file], { env: { ...process.env, COCKPIT_DB: dbFile, COCKPIT_CONFIG: cfg }, encoding: "utf8" });
  if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test("the download names are git-ignored", () => {
  const r = spawnSync("git", ["check-ignore", "--no-index", "cockpit-2026-12-13.json", "cockpit-2026-12-13.csv", "cockpit-2026-12-13.md"], { cwd: REPO, encoding: "utf8" });
  assert.equal(r.stdout.trim().split("\n").length, 3, r.stdout + r.stderr);
});

test("CLI: a wrong argument or a missing database is an error, and creates nothing", () => {
  const bad = cli("--format", "xml");
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--format must be one of/);
  const missing = path.join(dir, "nothing-here.db");
  const r = spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "export.ts")], {
    env: { ...process.env, COCKPIT_DB: missing, COCKPIT_CONFIG: cfg },
    encoding: "utf8",
  });
  assert.equal(r.status, 1);
  assert.equal(r.stdout, "");
  assert.ok(!fs.existsSync(missing));
});
