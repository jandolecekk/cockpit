import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRequest, splitHost } from "../lib/host-check.ts";

const get = (host: string | null, extra: Partial<Parameters<typeof checkRequest>[0]> = {}) =>
  checkRequest({ host, origin: null, method: "GET", port: "3333", ...extra });
const post = (host: string, origin: string | null, extra: Partial<Parameters<typeof checkRequest>[0]> = {}) =>
  checkRequest({ host, origin, method: "POST", port: "3333", ...extra });

test("loopback names on the app's port are answered", () => {
  for (const host of ["localhost:3333", "127.0.0.1:3333", "[::1]:3333", "LOCALHOST:3333", "localhost"]) assert.equal(get(host).ok, true, host);
});

test("DNS rebinding: another name in Host is refused, even on the right port", () => {
  for (const host of ["attacker.example:3333", "attacker.example", "127.0.0.1.attacker.example:3333", "localhost.attacker.example:3333", "0.0.0.0:3333", "192.168.1.20:3333"])
    assert.equal(get(host).ok, false, host);
});

test("a missing or malformed Host is refused", () => {
  for (const host of [null, "", "localhost:3333/evil", "local host", "user@localhost:3333", "localhost:99999999"]) assert.equal(get(host).ok, false, String(host));
});

test("another port is refused when the app's port is known", () => {
  assert.equal(get("localhost:5173").ok, false);
  assert.equal(get("localhost:5173", { port: null }).ok, true);
});

test("hosts from the config are answered too", () => {
  assert.equal(get("cockpit.lan:3333").ok, false);
  assert.equal(get("cockpit.lan:3333", { allowedHosts: ["Cockpit.LAN"] }).ok, true);
});

test("changes must come from the app's own page when the browser says where from", () => {
  assert.equal(post("localhost:3333", "http://localhost:3333").ok, true);
  assert.equal(post("127.0.0.1:3333", "http://127.0.0.1:3333").ok, true);
  assert.equal(post("localhost:3333", null).ok, true, "no Origin: not a browser page (curl, a script)");
  assert.equal(post("localhost:3333", "https://attacker.example").ok, false);
  assert.equal(post("localhost:3333", "http://localhost:5173").ok, false, "another local app");
  assert.equal(post("localhost:3333", "http://127.0.0.1:3333").ok, false, "the same app under its other name is another origin");
  assert.equal(post("localhost:3333", "null").ok, false, "sandboxed page or file");
  for (const method of ["PUT", "PATCH", "DELETE"]) assert.equal(checkRequest({ host: "localhost:3333", origin: "https://attacker.example", method, port: "3333" }).ok, false);
});

test("reading is never blocked by Origin (the Host check covers it)", () => {
  assert.equal(checkRequest({ host: "localhost:3333", origin: "https://attacker.example", method: "GET", port: "3333" }).ok, true);
});

test("Host is split into name and port, IPv6 in brackets", () => {
  assert.deepEqual(splitHost("[::1]:3333"), { name: "[::1]", port: "3333" });
  assert.deepEqual(splitHost("LocalHost"), { name: "localhost", port: null });
  assert.equal(splitHost("::1"), null);
});
