// Which requests the app answers (proxy.ts). The app binds to 127.0.0.1, but a web page can still
// reach it through DNS rebinding: its own name starts resolving to 127.0.0.1, and the browser
// then sends the page's requests here with the page's name in the Host header. So the Host must
// be a loopback name (or one the config allows) on the app's port, and a request that changes
// something must come from a page of the app itself (Origin), not from another site or port.

/** Loopback names, always allowed. */
export const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export type HostCheck = { ok: true } | { ok: false; reason: string };

/** "name:port" → { name, port }; IPv6 in brackets; names lower-cased. Null when malformed. */
export function splitHost(host: string): { name: string; port: string | null } | null {
  const m = /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::(\d{1,5}))?$/i.exec(host.trim());
  return m ? { name: m[1].toLowerCase(), port: m[2] ?? null } : null;
}

export function checkRequest(r: {
  host: string | null;
  origin: string | null;
  method: string;
  /** The port the app listens on, when known. A Host with another port is refused. */
  port?: string | null;
  /** Extra host names from the config ("allowedHosts"), e.g. a name on your own network. */
  allowedHosts?: string[];
}): HostCheck {
  const host = r.host ? splitHost(r.host) : null;
  if (!host) return { ok: false, reason: "missing or malformed Host" };
  const allowed = new Set([...LOOPBACK_HOSTS, ...(r.allowedHosts ?? []).map((h) => h.trim().toLowerCase())]);
  if (!allowed.has(host.name)) return { ok: false, reason: `host ${host.name} is not allowed` };
  if (r.port && host.port && host.port !== r.port) return { ok: false, reason: `port ${host.port} is not the app's` };

  if (SAFE_METHODS.has(r.method.toUpperCase())) return { ok: true };
  // Changes: an Origin, when the browser sends one, must be this very host and port.
  if (r.origin === null) return { ok: true }; // not from a browser page (curl, scripts)
  let origin: URL;
  try {
    origin = new URL(r.origin);
  } catch {
    return { ok: false, reason: "opaque or malformed Origin" }; // "null" from a sandboxed page or a file
  }
  if (origin.host.toLowerCase() !== r.host!.trim().toLowerCase()) return { ok: false, reason: `origin ${origin.host} is another site` };
  return { ok: true };
}
