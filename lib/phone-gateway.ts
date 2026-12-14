// The phone gateway: a small HTTP server on the Mac's home-network address that lets a paired phone
// use the cockpit (lib/phone.ts). The app itself stays on 127.0.0.1. Off unless the user turns
// phone access on in Settings. The Next.js server starts the watcher (instrumentation.ts), which
// opens and closes the gateway as the setting and the network change.
//
// Every request is checked here before it reaches the app:
// - Host must be one of the Mac's own home-network addresses (or its .local name) on the gateway's
//   port. That stops DNS rebinding, as lib/host-check.ts does for the app.
// - A request that changes something must come from a page of the gateway itself (Origin).
// - Without the cookie of a paired device, the only thing on offer is the pairing page.
// - Settings and the export stay on the Mac. A paired phone can read and triage, but it cannot
//   change the config (where commands and folders are set), turn phone access off or on, pair
//   another device or download everything at once. The app refuses those as well
//   (lib/own-page.ts), whatever path the request comes in on.
// The app then gets the request as if it came from its own page on 127.0.0.1, plus PHONE_HEADER.
import http from "node:http";
import { splitHost } from "./host-check.ts";
import { t } from "./i18n.ts";
import {
  PAIR_MAX_FAILURES,
  PHONE_COOKIE,
  PHONE_COOKIE_MAX_AGE,
  PHONE_HEADER,
  cancelPairCodes,
  deviceForToken,
  deviceName,
  lanAddresses,
  localHostName,
  phoneConfig,
  redeemPairCode,
} from "./phone.ts";

export type GatewayOptions = {
  /** The port the app listens on, on 127.0.0.1. */
  upstreamPort: number;
  /** The port this gateway listens on: a Host with another port is refused. */
  port: number;
  /** Whether a Host name (no port, lower case) is this machine on the home network. */
  hostOk: (name: string) => boolean;
};

/** Paths a phone never gets: they stay on the Mac. */
const MAC_ONLY = [/^\/settings(\/|$)/, /^\/api\/export(\/|$|\?)/];
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
/** Request headers never passed on: connection plumbing, forwarding claims, and the gateway's own marker. */
const DROP_REQUEST = new Set([
  "connection",
  "keep-alive",
  "proxy-connection",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "forwarded",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-forwarded-port",
  "x-real-ip",
  PHONE_HEADER,
]);
const DROP_RESPONSE = new Set(["connection", "keep-alive", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"]);

/** Wrong pairing codes since the last right one, for this process. */
const failures = { count: 0 };

function cookieValue(header: string | undefined, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/** The Cookie header without the gateway's own cookie: the app never sees the device token. */
function withoutCookie(header: string | undefined, name: string): string | null {
  const kept = (header ?? "")
    .split(";")
    .map((p) => p.trim())
    .filter((p) => p && p.slice(0, p.indexOf("=")).trim() !== name);
  return kept.length ? kept.join("; ") : null;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A small page of the gateway's own, in the cockpit's language: no script, no outside resources. */
function page(res: http.ServerResponse, status: number, title: string, body: string) {
  const html = `<!DOCTYPE html>
<html lang="${t("phoneLang")}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light dark;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
body{margin:0;padding:48px 24px;max-width:420px;margin-inline:auto;line-height:1.45}
h1{font-size:22px;margin:0 0 8px}p{margin:0 0 16px;opacity:.8}
form{display:flex;flex-direction:column;gap:10px}label{font-weight:600;font-size:14px}
input{font:inherit;font-size:20px;letter-spacing:.12em;text-transform:uppercase;padding:10px 12px;border-radius:10px;border:1px solid #8886}
button,a.button{font:inherit;font-weight:600;padding:11px 14px;border-radius:10px;border:0;background:#0a84ff;color:#fff;text-align:center;text-decoration:none}
.error{color:#d70015;opacity:1}
</style></head><body>${body}</body></html>`;
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
    "Referrer-Policy": "no-referrer",
  });
  res.end(html);
}

function notPaired(res: http.ServerResponse, status: number, wrong = false) {
  page(
    res,
    status,
    t("phoneNotPairedTitle"),
    `<h1>${escapeHtml(t("phoneNotPairedTitle"))}</h1>
<p>${escapeHtml(t("phoneNotPairedText"))}</p>
${wrong ? `<p class="error" role="alert">${escapeHtml(t("phoneCodeWrong"))}</p>` : ""}
<form method="post" action="/pair">
<label for="code">${escapeHtml(t("phoneCodeLabel"))}</label>
<input id="code" name="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="12" required>
<button type="submit">${escapeHtml(t("phoneCodeSubmit"))}</button>
</form>`,
  );
}

function macOnly(res: http.ServerResponse) {
  page(
    res,
    403,
    t("phoneMacOnlyTitle"),
    `<h1>${escapeHtml(t("phoneMacOnlyTitle"))}</h1><p>${escapeHtml(t("phoneMacOnlyText"))}</p><a class="button" href="/">${escapeHtml(t("phoneBack"))}</a>`,
  );
}

function refuse(res: http.ServerResponse, status: number, why: string) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
  res.end(`Forbidden: ${why}.\n`);
}

/** The code from a pairing form (application/x-www-form-urlencoded, a few bytes). Null when too long or unreadable. */
function readForm(req: http.IncomingMessage): Promise<string | null> {
  return new Promise((resolve) => {
    let body = "";
    let done = false;
    const finish = (v: string | null) => {
      if (!done) {
        done = true;
        resolve(v);
      }
    };
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      body += chunk;
      if (body.length > 1024) {
        finish(null);
        req.destroy();
      }
    });
    req.on("end", () => finish(new URLSearchParams(body).get("code")));
    req.on("error", () => finish(null));
  });
}

/** Pair this phone with the code it brought: the cookie is set and the phone goes to Today. */
function pair(req: http.IncomingMessage, res: http.ServerResponse, code: string | null) {
  const paired = code ? redeemPairCode(code, deviceName(req.headers["user-agent"])) : null;
  if (!paired) {
    // Every open code stops working after too many wrong ones: a code cannot be guessed by trying.
    if (++failures.count >= PAIR_MAX_FAILURES) {
      cancelPairCodes();
      failures.count = 0;
    }
    return notPaired(res, 400, true);
  }
  failures.count = 0;
  res.writeHead(303, {
    Location: "/",
    "Set-Cookie": `${PHONE_COOKIE}=${paired.token}; Path=/; Max-Age=${PHONE_COOKIE_MAX_AGE}; HttpOnly; SameSite=Lax`,
    "Cache-Control": "no-store",
  });
  res.end();
}

/** Pass the request to the app as if from its own page on 127.0.0.1, and its answer back. */
function forward(req: http.IncomingMessage, res: http.ServerResponse, opts: GatewayOptions, publicOrigin: string, deviceId: number) {
  const appOrigin = `http://127.0.0.1:${opts.upstreamPort}`;
  const headers: http.OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || DROP_REQUEST.has(name)) continue;
    headers[name] = value;
  }
  headers.host = `127.0.0.1:${opts.upstreamPort}`;
  if (req.headers.origin) headers.origin = appOrigin;
  if (typeof req.headers.referer === "string" && req.headers.referer.startsWith(publicOrigin + "/"))
    headers.referer = appOrigin + req.headers.referer.slice(publicOrigin.length);
  const cookie = withoutCookie(req.headers.cookie, PHONE_COOKIE);
  if (cookie) headers.cookie = cookie;
  else delete headers.cookie;
  headers[PHONE_HEADER] = String(deviceId);

  const upstream = http.request({ host: "127.0.0.1", port: opts.upstreamPort, method: req.method, path: req.url, headers }, (up) => {
    const out: http.OutgoingHttpHeaders = {};
    for (const [name, value] of Object.entries(up.headers)) {
      if (value === undefined || DROP_RESPONSE.has(name)) continue;
      out[name] = value;
    }
    // A redirect the app spelled with its own address points at the gateway instead.
    const location = up.headers.location;
    if (typeof location === "string") {
      for (const own of [appOrigin, `http://localhost:${opts.upstreamPort}`]) {
        if (location === own || location.startsWith(own + "/")) out.location = publicOrigin + location.slice(own.length);
      }
    }
    out["referrer-policy"] ??= "no-referrer";
    out["x-frame-options"] ??= "DENY";
    res.writeHead(up.statusCode ?? 502, out);
    up.pipe(res);
  });
  upstream.on("error", () => {
    if (res.headersSent) return res.destroy();
    page(res, 502, t("phoneUnavailableTitle"), `<h1>${escapeHtml(t("phoneUnavailableTitle"))}</h1><p>${escapeHtml(t("phoneUnavailableText"))}</p>`);
  });
  res.on("close", () => {
    if (!res.writableFinished) upstream.destroy();
  });
  req.pipe(upstream);
}

/** The request handler, on its own for the tests. */
export function gatewayHandler(opts: GatewayOptions) {
  return (req: http.IncomingMessage, res: http.ServerResponse) => {
    const hostHeader = req.headers.host ?? "";
    const host = splitHost(hostHeader);
    if (!host || !opts.hostOk(host.name)) return refuse(res, 403, "unknown host");
    if (host.port !== String(opts.port)) return refuse(res, 403, "wrong port");
    const publicOrigin = `http://${host.name}:${host.port}`;
    const method = (req.method ?? "GET").toUpperCase();

    if (!SAFE_METHODS.has(method)) {
      const origin = req.headers.origin;
      if (origin !== undefined && origin.toLowerCase() !== publicOrigin) return refuse(res, 403, "another site");
    }

    const url = new URL(req.url ?? "/", publicOrigin);
    if (url.pathname === "/pair") {
      if (method === "GET") return pair(req, res, url.searchParams.get("code"));
      if (method === "POST") {
        void readForm(req).then((code) => pair(req, res, code));
        return;
      }
      return refuse(res, 405, "method not allowed");
    }

    const token = cookieValue(req.headers.cookie, PHONE_COOKIE);
    const device = token ? deviceForToken(token) : null;
    if (!device) return notPaired(res, 401);
    if (MAC_ONLY.some((re) => re.test(url.pathname))) return macOnly(res);
    forward(req, res, opts, publicOrigin, device.id);
  };
}

// ---------- the watcher: opens and closes the gateway as the setting and the network change ----------

export type GatewayStatus = {
  enabled: boolean;
  port: number;
  /** Addresses the gateway listens on now. */
  listening: string[];
  /** Why it does not listen although it should: the port is taken, or no home network was found. */
  problem: "portBusy" | "noNetwork" | "failed" | null;
};

type Running = { address: string; port: number; server: http.Server };
type Store = {
  upstreamPort: number;
  servers: Map<string, Running>;
  /** Addresses whose last listen failed, with the problem, so they are retried quietly. */
  failed: Map<string, GatewayStatus["problem"]>;
  timer: NodeJS.Timeout | null;
};

/** One watcher per process, whichever bundle of this module asks (the app, the server actions). */
const g = globalThis as typeof globalThis & { __cockpitPhoneGateway?: Store };

const RECHECK_MS = 3000;

function close(store: Store, key: string) {
  const r = store.servers.get(key);
  if (!r) return;
  store.servers.delete(key);
  r.server.close();
  // A phone keeps its connection open: cut it, so turning access off takes effect at once.
  r.server.closeAllConnections();
}

/** Listen where the setting and the network say, and nowhere else. */
export function reconcileGateway() {
  const store = g.__cockpitPhoneGateway;
  if (!store) return;
  const { enabled, port } = phoneConfig();
  const addresses = enabled ? lanAddresses() : [];
  const wanted = new Set(addresses.map((a) => `${a}:${port}`));
  for (const key of [...store.servers.keys()]) if (!wanted.has(key)) close(store, key);
  for (const key of [...store.failed.keys()]) if (!wanted.has(key)) store.failed.delete(key);
  const local = localHostName();
  const opts: GatewayOptions = {
    upstreamPort: store.upstreamPort,
    port,
    // Read the addresses again per request: a phone may use any of them, and they change.
    hostOk: (name) => (local !== null && name === local) || lanAddresses().includes(name),
  };
  for (const address of addresses) {
    const key = `${address}:${port}`;
    if (store.servers.has(key)) continue;
    const server = http.createServer(gatewayHandler(opts));
    server.headersTimeout = 20_000;
    server.requestTimeout = 60_000;
    store.servers.set(key, { address, port, server });
    server.once("error", (e: NodeJS.ErrnoException) => {
      store.servers.delete(key);
      const problem = e.code === "EADDRINUSE" ? "portBusy" : "failed";
      if (store.failed.get(key) !== problem) console.error(`cockpit: phone access cannot listen on ${key} (${e.code ?? e.message})`);
      store.failed.set(key, problem);
    });
    server.listen(port, address, () => {
      store.failed.delete(key);
      console.log(`cockpit: phone access on http://${key}`);
    });
  }
}

/** Start the watcher once per process (instrumentation.ts). It does nothing while phone access is off. */
export function startPhoneGateway(upstreamPort: number) {
  if (g.__cockpitPhoneGateway) return;
  const store: Store = { upstreamPort, servers: new Map(), failed: new Map(), timer: null };
  g.__cockpitPhoneGateway = store;
  reconcileGateway();
  store.timer = setInterval(() => {
    try {
      reconcileGateway();
    } catch (e) {
      console.error("cockpit: phone access check failed", e);
    }
  }, RECHECK_MS);
  store.timer.unref();
}

/** What Settings shows: on or off, where it listens, and why not when it should. */
export function gatewayStatus(): GatewayStatus {
  const { enabled, port } = phoneConfig();
  const store = g.__cockpitPhoneGateway;
  const listening = store ? [...store.servers.values()].filter((r) => r.server.listening && r.port === port).map((r) => r.address) : [];
  let problem: GatewayStatus["problem"] = null;
  if (enabled && !listening.length) {
    if (!lanAddresses().length) problem = "noNetwork";
    else if (store) problem = [...store.failed.values()].find((p) => p) ?? null;
    else problem = "failed";
  }
  return { enabled, port, listening, problem };
}
