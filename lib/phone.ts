// Phone access over the home network. Off unless the user turns it on in Settings. This module
// holds the paired phones, the one-time pairing codes, and the addresses the gateway may listen
// on. The gateway itself, which checks every request and passes it to the app, is
// lib/phone-gateway.ts.
//
// The app listens on 127.0.0.1 only and has no login. Once phone access is on, the gateway listens
// on the Mac's home-network address and lets in only a phone that was paired: the user scans a
// QR code, or types its code, shown in Settings on the Mac. The phone then keeps a long random
// token in a cookie. The database stores only the token's SHA-256 hash, never the token or the
// code itself.
import crypto from "node:crypto";
import os from "node:os";
import { getConfig } from "./config.ts";
import { getDb } from "./db.ts";

export const PHONE_PORT_DEFAULT = 3336;
/** How long a pairing code works, once. */
export const PAIR_CODE_MINUTES = 10;
/** Wrong codes tried in a row before every open code stops working (lib/phone-gateway.ts). */
export const PAIR_MAX_FAILURES = 10;
export const PHONE_COOKIE = "cockpit_phone";
/** About 400 days: the longest a browser keeps a cookie. */
export const PHONE_COOKIE_MAX_AGE = 400 * 24 * 60 * 60;
/**
 * The gateway sets this header on every request it passes on, with the device's id. It drops any
 * copy the phone sent, so the app can refuse what the phone must not do (lib/own-page.ts).
 */
export const PHONE_HEADER = "x-cockpit-phone";

/** Easy to read and type: no 0/O, 1/I/L or U. */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 8;

export type PhoneConfig = { enabled: boolean; port: number };

/** The phone settings with their defaults filled in. Only an explicit `true` turns access on. */
export function phoneConfig(): PhoneConfig {
  const p = getConfig().phone;
  const raw = p && typeof p === "object" ? p : {};
  const port = raw.port;
  return {
    enabled: raw.enabled === true,
    port: typeof port === "number" && Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : PHONE_PORT_DEFAULT,
  };
}

/**
 * True for an address on a home or office network: 10/8, 172.16/12 and 192.168/16. Loopback is
 * excluded, and so is the 100.64/10 range that VPNs use (Tailscale, Twingate): the gateway never
 * listens on a VPN's interface or on a public address.
 */
export function isPrivateIPv4(address: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** This machine's private IPv4 addresses, sorted, each once. */
export function lanAddresses(interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()): string[] {
  const out = new Set<string>();
  for (const list of Object.values(interfaces)) {
    for (const i of list ?? []) {
      if (i.family === "IPv4" && !i.internal && isPrivateIPv4(i.address)) out.add(i.address);
    }
  }
  return [...out].sort();
}

/** The machine's name on the local network ("name.local"), lower-cased, or null when it has none. */
export function localHostName(name = os.hostname()): string | null {
  const host = name.trim().toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(host)) return null;
  return host.endsWith(".local") ? host : `${host}.local`;
}

const sha256 = (text: string) => crypto.createHash("sha256").update(text).digest("hex");
const iso = (d: Date) => d.toISOString();

/** What the user typed or the link held, made comparable: upper case, without spaces or dashes. */
export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[^0-9A-Z]/g, "");
}

/** "ABCD2345" → "ABCD-2345", easier to read off a screen. */
export function formatCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/**
 * A new one-time pairing code, valid for PAIR_CODE_MINUTES. Any code made before and not used yet
 * stops working: only the code on the screen now can pair a phone.
 */
export function createPairCode(now = new Date()): { code: string; expiresAt: string } {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  const expiresAt = iso(new Date(now.getTime() + PAIR_CODE_MINUTES * 60_000));
  const db = getDb();
  db.prepare("DELETE FROM phone_pairings WHERE used_at IS NULL OR expires_at <= ?").run(iso(now));
  db.prepare("INSERT INTO phone_pairings (code_hash, created_at, expires_at) VALUES (?, ?, ?)").run(sha256(code), iso(now), expiresAt);
  return { code, expiresAt };
}

/** Every code not used yet stops working (the pairing was closed, or too many wrong codes were tried). */
export function cancelPairCodes() {
  getDb().prepare("DELETE FROM phone_pairings WHERE used_at IS NULL").run();
}

/** True while a code is waiting to be used. */
export function pairCodeOpen(now = new Date()): boolean {
  return !!getDb().prepare("SELECT 1 FROM phone_pairings WHERE used_at IS NULL AND expires_at > ?").get(iso(now));
}

/**
 * Use a pairing code: when it is open and not expired, it is used up, a device is added and its
 * token is returned (the only time the token exists outside the phone). Null for a wrong, used or
 * expired code.
 */
export function redeemPairCode(input: string, deviceName: string, now = new Date()): { token: string; deviceId: number } | null {
  const code = normalizeCode(input);
  if (code.length !== CODE_LENGTH) return null;
  const db = getDb();
  const used = db
    .prepare("UPDATE phone_pairings SET used_at = ? WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?")
    .run(iso(now), sha256(code), iso(now));
  if (Number(used.changes) !== 1) return null;
  const token = crypto.randomBytes(32).toString("base64url");
  const r = db
    .prepare("INSERT INTO phone_devices (name, token_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?)")
    .run(deviceName.slice(0, 40), sha256(token), iso(now), iso(now));
  return { token, deviceId: Number(r.lastInsertRowid) };
}

export type PhoneDevice = { id: number; name: string; created_at: string; last_seen_at: string | null };

/** How often a device's "last seen" is written at most. */
const SEEN_EVERY_MS = 60_000;

/** The paired device a cookie's token belongs to, or null (unknown, or unpaired since). */
export function deviceForToken(token: string, now = new Date()): PhoneDevice | null {
  if (!token || token.length > 200) return null;
  const db = getDb();
  const row = db
    .prepare("SELECT id, name, created_at, last_seen_at FROM phone_devices WHERE token_hash = ? AND revoked_at IS NULL")
    .get(sha256(token)) as PhoneDevice | undefined;
  if (!row) return null;
  const device = { ...row };
  if (!device.last_seen_at || now.getTime() - Date.parse(device.last_seen_at) >= SEEN_EVERY_MS) {
    db.prepare("UPDATE phone_devices SET last_seen_at = ? WHERE id = ?").run(iso(now), device.id);
    device.last_seen_at = iso(now);
  }
  return device;
}

/** The paired devices, the newest first. */
export function listDevices(): PhoneDevice[] {
  const rows = getDb()
    .prepare("SELECT id, name, created_at, last_seen_at FROM phone_devices WHERE revoked_at IS NULL ORDER BY created_at DESC, id DESC")
    .all();
  // Rows come back with a null prototype, which a server action cannot hand to the page: plain copies.
  return rows.map((r) => ({ ...(r as PhoneDevice) }));
}

/** Unpair a device: its token stops working with its next request. The row stays, marked revoked. */
export function revokeDevice(id: number, now = new Date()): boolean {
  if (!Number.isSafeInteger(id) || id < 1) return false;
  const r = getDb().prepare("UPDATE phone_devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(iso(now), id);
  return Number(r.changes) === 1;
}

/** A short name for a device from its browser's User-Agent: what kind of device, never a version or a model. */
export function deviceName(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? "Android phone" : "Android tablet";
  if (/Macintosh/i.test(ua)) return "Mac";
  if (/Windows/i.test(ua)) return "Windows";
  return "Device";
}
