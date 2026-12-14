import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tempCockpit } from "./helpers.ts";

const { cfg } = tempCockpit();
const { reloadConfig } = await import("../lib/config.ts");
const phone = await import("../lib/phone.ts");
const { savePhoneEnabled } = await import("../lib/settings.ts");
const { getDb } = await import("../lib/db.ts");
const { qrPath, pairingFor } = await import("../lib/phone-view.ts");

const writeConfig = (extra: Record<string, unknown>) => {
  fs.writeFileSync(cfg, JSON.stringify({ userName: "Test", language: "en", timezone: "UTC", ...extra }));
  reloadConfig();
};

test("only private IPv4 addresses count as the home network", () => {
  for (const a of ["10.0.0.5", "172.16.0.1", "172.31.255.254", "192.168.1.20"]) assert.equal(phone.isPrivateIPv4(a), true, a);
  for (const a of ["127.0.0.1", "100.101.102.103", "100.64.0.1", "172.15.0.1", "172.32.0.1", "8.8.8.8", "192.169.0.1", "10.0.0.256", "fe80::1", "", "10.0.0"])
    assert.equal(phone.isPrivateIPv4(a), false, a);
});

test("lanAddresses keeps the private IPv4 of real interfaces, once each, sorted", () => {
  const ni = (address: string, family: "IPv4" | "IPv6" = "IPv4", internal = false) =>
    ({ address, family, internal, netmask: "", mac: "", cidr: null }) as import("node:os").NetworkInterfaceInfo;
  const got = phone.lanAddresses({
    lo0: [ni("127.0.0.1", "IPv4", true)],
    en0: [ni("192.168.1.20"), ni("fe80::1", "IPv6")],
    en1: [ni("10.0.0.7"), ni("192.168.1.20")],
    utun4: [ni("100.96.0.3")],
  });
  assert.deepEqual(got, ["10.0.0.7", "192.168.1.20"]);
});

test("localHostName adds .local once and refuses odd names", () => {
  assert.equal(phone.localHostName("Studio-Mac.local"), "studio-mac.local");
  assert.equal(phone.localHostName("studio-mac"), "studio-mac.local");
  assert.equal(phone.localHostName("bad name"), null);
});

test("phone access is off unless enabled is exactly true; a bad port falls back", () => {
  writeConfig({});
  assert.deepEqual(phone.phoneConfig(), { enabled: false, port: phone.PHONE_PORT_DEFAULT });
  writeConfig({ phone: { enabled: "yes", port: 80 } });
  assert.deepEqual(phone.phoneConfig(), { enabled: false, port: phone.PHONE_PORT_DEFAULT });
  writeConfig({ phone: { enabled: true, port: 4444 } });
  assert.deepEqual(phone.phoneConfig(), { enabled: true, port: 4444 });
});

test("savePhoneEnabled writes only phone.enabled and keeps the port", () => {
  writeConfig({ phone: { port: 4444 }, exclude: ["secret"] });
  assert.deepEqual(savePhoneEnabled(false), { ok: true, changed: false }, "off and absent: nothing to write");
  assert.deepEqual(savePhoneEnabled(true), { ok: true, changed: true });
  const json = JSON.parse(fs.readFileSync(cfg, "utf8"));
  assert.deepEqual(json.phone, { port: 4444, enabled: true });
  assert.deepEqual(json.exclude, ["secret"]);
  assert.deepEqual(savePhoneEnabled(true), { ok: true, changed: false });
  assert.deepEqual(savePhoneEnabled(false), { ok: true, changed: true });
  assert.equal(JSON.parse(fs.readFileSync(cfg, "utf8")).phone.enabled, false);
});

test("a pairing code works once, in any spelling, and only the newest one", () => {
  const first = phone.createPairCode();
  assert.match(first.code, /^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{8}$/);
  const second = phone.createPairCode();
  assert.equal(phone.redeemPairCode(first.code, "iPhone"), null, "an older code stops working");
  assert.equal(phone.pairCodeOpen(), true);
  const typed = phone.formatCode(second.code).toLowerCase().replace("-", " - ");
  const paired = phone.redeemPairCode(typed, "iPhone");
  assert.ok(paired);
  assert.ok(paired.token.length >= 40);
  assert.equal(phone.redeemPairCode(second.code, "iPhone"), null, "used up");
  assert.equal(phone.pairCodeOpen(), false);
  const device = phone.deviceForToken(paired.token);
  // A server action hands the list to the page: plain objects only (node:sqlite rows have a null prototype).
  for (const d of [device, ...phone.listDevices()]) assert.equal(Object.getPrototypeOf(d), Object.prototype);
  assert.equal(device?.id, paired.deviceId);
  assert.equal(device?.name, "iPhone");
});

test("the database never holds a code or a token, only their hashes", () => {
  const { code } = phone.createPairCode();
  const paired = phone.redeemPairCode(code, "Android phone")!;
  const dump = JSON.stringify([getDb().prepare("SELECT * FROM phone_pairings").all(), getDb().prepare("SELECT * FROM phone_devices").all()]);
  assert.equal(dump.includes(code), false);
  assert.equal(dump.includes(paired.token), false);
});

test("an expired code does not pair", () => {
  const made = new Date("2026-01-01T10:00:00Z");
  const { code } = phone.createPairCode(made);
  assert.equal(phone.redeemPairCode(code, "iPhone", new Date("2026-01-01T10:10:01Z")), null);
});

test("cancelPairCodes closes the open code", () => {
  const { code } = phone.createPairCode();
  phone.cancelPairCodes();
  assert.equal(phone.redeemPairCode(code, "iPhone"), null);
});

test("an unpaired device loses access; the row stays", () => {
  const { code } = phone.createPairCode();
  const paired = phone.redeemPairCode(code, "iPad")!;
  assert.ok(phone.listDevices().some((d) => d.id === paired.deviceId));
  assert.equal(phone.revokeDevice(paired.deviceId), true);
  assert.equal(phone.revokeDevice(paired.deviceId), false, "already unpaired");
  assert.equal(phone.deviceForToken(paired.token), null);
  assert.equal(phone.listDevices().some((d) => d.id === paired.deviceId), false);
  assert.ok(getDb().prepare("SELECT 1 FROM phone_devices WHERE id = ?").get(paired.deviceId));
  assert.equal(phone.deviceForToken("not-a-token"), null);
  assert.equal(phone.deviceForToken(""), null);
});

test("device names say only what kind of device", () => {
  assert.equal(phone.deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"), "iPhone");
  assert.equal(phone.deviceName("Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile Safari"), "Android phone");
  assert.equal(phone.deviceName(undefined), "Device");
});

test("the QR code is a square grid and the pairing link carries the code", () => {
  const p = pairingFor("ABCD2345", "2026-01-01T10:10:00Z", "http://192.168.1.20:3336");
  assert.equal(p.code, "ABCD-2345");
  assert.equal(p.pairUrl, "http://192.168.1.20:3336/pair?code=ABCD2345");
  assert.ok(p.qr.size >= 21 && (p.qr.size - 17) % 4 === 0, `size ${p.qr.size}`);
  assert.match(qrPath("x").path, /^(M\d+ \d+h1v1h-1z)+$/);
});
