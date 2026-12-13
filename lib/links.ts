// Links to where something came from. Pure and dependency-free, so client components can use it.

/**
 * The value as a link that is safe to render: an absolute http(s) URL, or null for anything else
 * (ids, file paths, "javascript:" and other schemes, text with spaces or control characters, and
 * URLs with credentials before the host, which can read as one site and open another).
 */
export function httpUrl(v: string | null | undefined): string | null {
  const s = (v || "").trim();
  if (!/^https?:\/\//i.test(s) || /[\s\u0000-\u001f<>"]/.test(s)) return null;
  try {
    const u = new URL(s);
    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * Where a context item can be opened: its own `url` (the permalink the source tool gave), or its
 * `source_ref` when that is itself a link (items stored before `url` existed). Null when neither
 * is a safe http(s) link.
 */
export function sourceUrl(item: { url?: string | null; source_ref?: string | null } | null | undefined): string | null {
  return item ? (httpUrl(item.url) ?? httpUrl(item.source_ref)) : null;
}

/** The Claude Code session a source_ref points to ("<session uuid>" or "<session uuid>@<date>…"), or null. */
export function sessionIdOf(ref: string | null | undefined): string | null {
  const m = (ref || "").match(/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[@#]|$)/i);
  return m ? m[1] : null;
}

/** The site a link opens, to show next to it: the host without "www.", or null when it is not a safe link. */
export function linkHost(v: string | null | undefined): string | null {
  const href = httpUrl(v);
  return href ? new URL(href).hostname.replace(/^www\./, "") : null;
}
