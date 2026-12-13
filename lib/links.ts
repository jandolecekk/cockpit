// Links to where something came from. Pure and dependency-free, so client components can use it.

/**
 * The value as a link that is safe to render: an absolute http(s) URL, or null for anything else
 * (ids, file paths, "javascript:" and other schemes, text with spaces or control characters).
 */
export function httpUrl(v: string | null | undefined): string | null {
  const s = (v || "").trim();
  if (!/^https?:\/\//i.test(s) || /[\s\u0000-\u001f<>"]/.test(s)) return null;
  try {
    const u = new URL(s);
    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname ? u.href : null;
  } catch {
    return null;
  }
}
