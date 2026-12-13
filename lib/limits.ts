// Length limits for text that comes from outside (meetings, chat, sessions) and ends up in a
// prompt or a row. Pure and dependency-free.

/** The longest task title that is stored; a longer one is cut when written (existing tasks are left alone). */
export const TASK_TITLE_MAX = 200;

/** Cut to at most `max` characters, the last one an ellipsis when something was cut. */
export function cutText(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}

/** A task title as it is stored: trimmed and cut to TASK_TITLE_MAX. */
export const clipTitle = (title: string): string => cutText(String(title ?? "").trim(), TASK_TITLE_MAX);

/**
 * Collected text as one short line for a prompt: control characters and line breaks become
 * spaces, whitespace is collapsed, and the rest is cut to `max` with an ellipsis. Null when empty.
 */
export function oneLine(s: string | null | undefined, max: number): string | null {
  const clean = (s ?? "").replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").replace(/\s+/g, " ").trim();
  return clean ? cutText(clean, max) : null;
}
