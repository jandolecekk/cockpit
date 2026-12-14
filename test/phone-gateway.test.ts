import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tempCockpit } from "./helpers.ts";

tempCockpit();
const { gatewayHandler, gatewayStatus } = await import("../lib/phone-gateway.ts");
const phone = await import("../lib/phone.ts");

const HOME = "192.168.1.20";
type Seen = { method: string; url: string; headers: http.IncomingHttpHeaders; body: string };
const seen: Seen[] = [];

// The app: records what reached it; /redirect answers with its own absolute address.
const upstream = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    seen.push({ method: req.method!, url: req.url!, headers: req.headers, body });
    if (req.url === "/redirect") {
      res.writeHead(303, { Location: `http://127.0.0.1:${upPort}/tasks` });
      return res.end();
    }
    res.writeHead(200, { "Content-Type": "text/plain", "Set-Cookie": "theme=dark; Path=/" });
    res.end("app");
  });
});
const opts = { upstreamPort: 0, port: 0, hostOk: (name: string) => name === HOME || name === "studio.local" };
const gateway = http.createServer(gatewayHandler(opts));
let upPort = 0;
let gwPort = 0;

before(async () => {
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
  await new Promise<void>((r) => gateway.listen(0, "127.0.0.1", r));
  upPort = (upstream.address() as AddressInfo).port;
  gwPort = (gateway.address() as AddressInfo).port;
  opts.upstreamPort = upPort;
  opts.port = gwPort;
});
after(() => {
  gateway.close();
  upstream.close();
});

type Res = { status: number; headers: http.IncomingHttpHeaders; body: string };
function send(method: string, path: string, headers: Record<string, string> = {}, body?: string): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: gwPort, method, path, headers: { host: `${HOME}:${gwPort}`, ...headers } }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: text }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

/** Pair a device through the gateway and return its cookie. */
async function pairedCookie(): Promise<{ cookie: string; id: number }> {
  const { code } = phone.createPairCode();
  const r = await send("GET", `/pair?code=${code}`, { "user-agent": "Mozilla/5.0 (iPhone)" });
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, "/");
  const set = String(r.headers["set-cookie"]);
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Lax/);
  assert.match(set, /Max-Age=\d+/);
  const cookie = set.split(";")[0];
  const id = phone.listDevices()[0].id;
  return { cookie, id };
}

test("a Host that is not this machine on the home network, or another port, is refused", async () => {
  assert.equal((await send("GET", "/", { host: `attacker.example:${gwPort}` })).status, 403);
  assert.equal((await send("GET", "/", { host: `127.0.0.1:${gwPort}` })).status, 403);
  assert.equal((await send("GET", "/", { host: `${HOME}:1` })).status, 403);
  assert.equal((await send("GET", "/", { host: HOME })).status, 403);
  assert.equal(seen.length, 0);
});

test("without a paired cookie only the pairing page is on offer, and nothing reaches the app", async () => {
  const r = await send("GET", "/tasks");
  assert.equal(r.status, 401);
  assert.match(r.body, /<form method="post" action="\/pair">/);
  assert.match(String(r.headers["content-security-policy"]), /default-src 'none'/);
  const forged = await send("GET", "/", { cookie: `${phone.PHONE_COOKIE}=made-up` });
  assert.equal(forged.status, 401);
  assert.equal(seen.length, 0);
});

test("a wrong code does not pair", async () => {
  phone.createPairCode();
  const r = await send("GET", "/pair?code=ZZZZZZZZ");
  assert.equal(r.status, 400);
  assert.match(r.body, /does not work/);
  assert.equal(r.headers["set-cookie"], undefined);
});

test("a paired phone reaches the app as the app's own page, with the device marked and its token kept back", async () => {
  const { cookie, id } = await pairedCookie();
  seen.length = 0;
  const r = await send("GET", "/tasks?x=1", {
    cookie: `theme=light; ${cookie}`,
    "x-cockpit-phone": "999",
    "x-forwarded-host": "evil.example",
    referer: `http://${HOME}:${gwPort}/projects`,
  });
  assert.equal(r.status, 200);
  assert.equal(r.body, "app");
  assert.equal(r.headers["set-cookie"]?.[0], "theme=dark; Path=/", "the app's own cookies pass back");
  const got = seen[0];
  assert.equal(got.url, "/tasks?x=1");
  assert.equal(got.headers.host, `127.0.0.1:${upPort}`);
  assert.equal(got.headers[phone.PHONE_HEADER], String(id), "the gateway's marker, never the phone's");
  assert.equal(got.headers.cookie, "theme=light");
  assert.equal(got.headers["x-forwarded-host"], undefined);
  assert.equal(got.headers.referer, `http://127.0.0.1:${upPort}/projects`);
});

test("the .local name works too", async () => {
  const { cookie } = await pairedCookie();
  const r = await send("GET", "/", { host: `studio.local:${gwPort}`, cookie });
  assert.equal(r.status, 200);
});

test("a change must come from the gateway's own page; the app sees its own origin", async () => {
  const { cookie } = await pairedCookie();
  seen.length = 0;
  const foreign = await send("POST", "/tasks", { cookie, origin: "http://attacker.example" }, "x");
  assert.equal(foreign.status, 403);
  const other = await send("POST", "/tasks", { cookie, origin: `http://${HOME}:1` }, "x");
  assert.equal(other.status, 403);
  assert.equal(seen.length, 0);
  const own = await send("POST", "/tasks", { cookie, origin: `http://${HOME}:${gwPort}`, "content-type": "text/plain" }, "hello");
  assert.equal(own.status, 200);
  assert.equal(seen[0].headers.origin, `http://127.0.0.1:${upPort}`);
  assert.equal(seen[0].body, "hello");
});

test("Settings and the export stay on the Mac", async () => {
  const { cookie } = await pairedCookie();
  seen.length = 0;
  for (const path of ["/settings", "/settings/", "/api/export?format=json", "/api/export"]) {
    const r = await send("GET", path, { cookie });
    assert.equal(r.status, 403, path);
    assert.match(r.body, /Only on the Mac/, path);
  }
  assert.equal((await send("POST", "/settings", { cookie, origin: `http://${HOME}:${gwPort}` }, "x")).status, 403);
  assert.equal(seen.length, 0);
  assert.equal((await send("GET", "/settings-like", { cookie })).status, 200, "only the exact paths");
});

test("a redirect to the app's own address points at the gateway", async () => {
  const { cookie } = await pairedCookie();
  const r = await send("GET", "/redirect", { cookie });
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, `http://${HOME}:${gwPort}/tasks`);
});

test("an unpaired phone is out with its next request", async () => {
  const { cookie, id } = await pairedCookie();
  assert.equal((await send("GET", "/", { cookie })).status, 200);
  phone.revokeDevice(id);
  assert.equal((await send("GET", "/", { cookie })).status, 401);
});

test("the pairing form pairs too; a form from another site does not", async () => {
  const { code } = phone.createPairCode();
  const foreign = await send("POST", "/pair", { origin: "http://attacker.example", "content-type": "application/x-www-form-urlencoded" }, `code=${code}`);
  assert.equal(foreign.status, 403);
  const r = await send(
    "POST",
    "/pair",
    { origin: `http://${HOME}:${gwPort}`, "content-type": "application/x-www-form-urlencoded" },
    `code=${phone.formatCode(code).toLowerCase()}`,
  );
  assert.equal(r.status, 303);
  assert.match(String(r.headers["set-cookie"]), new RegExp(`^${phone.PHONE_COOKIE}=`));
});

test("too many wrong codes close the open code", async () => {
  const { code } = phone.createPairCode();
  for (let i = 0; i < phone.PAIR_MAX_FAILURES; i++) await send("GET", "/pair?code=WRONG234");
  const r = await send("GET", `/pair?code=${code}`);
  assert.equal(r.status, 400, "the right code no longer works either");
});

test("when the app is down the phone gets a page that says so", async () => {
  const { cookie } = await pairedCookie();
  const saved = opts.upstreamPort;
  opts.upstreamPort = 1;
  try {
    const r = await send("GET", "/", { cookie });
    assert.equal(r.status, 502);
    assert.match(r.body, /not answering/);
  } finally {
    opts.upstreamPort = saved;
  }
});

test("with phone access off the status says off and nothing listens", () => {
  const s = gatewayStatus();
  assert.equal(s.enabled, false);
  assert.deepEqual(s.listening, []);
  assert.equal(s.problem, null);
});
