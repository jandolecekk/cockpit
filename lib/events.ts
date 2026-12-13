// Calendar events: attendee lists and time windows. Pure and dependency-free, so the app's client
// components, the database layer and the MCP server share one reading of them.

/**
 * Attendees as stored in events.attendees: one per line. A name may hold a comma ("Novak, Anna"),
 * so new rows never use it as the separator; a single attendee with a comma gets a closing line
 * break so it is not taken for an old row.
 */
export function joinAttendees(list: string[]): string | null {
  const clean = list.map((a) => a.replace(/[\r\n;]+/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  if (!clean.length) return null;
  return clean.length === 1 && clean[0].includes(",") ? clean[0] + "\n" : clean.join("\n");
}

/**
 * The separate attendees of a stored value. Rows written since 0.5.0 are split on line breaks
 * (and semicolons); older rows were joined with commas and are still read that way.
 */
export function splitAttendees(attendees: string | null | undefined): string[] {
  const s = attendees || "";
  return s
    .split(/[;\n]/.test(s) ? /[;\n]/ : ",")
    .map((a) => a.trim())
    .filter(Boolean);
}

/** Attendees on one line for display. */
export function attendeeLine(attendees: string | null | undefined): string {
  const list = splitAttendees(attendees);
  return list.join(list.some((a) => a.includes(",")) ? "; " : ", ");
}

/** "HH:MM" as minutes from midnight; null when there is no valid time. */
export function toMin(hhmm: string | null | undefined): number | null {
  const m = (hhmm || "").match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const min = Number(m[1]) * 60 + Number(m[2]);
  return Number(m[1]) < 24 && Number(m[2]) < 60 ? min : null;
}

/** An event without an end is taken to last this long, in the app and over MCP alike. */
export const DEFAULT_EVENT_MIN = 30;

/**
 * When an event runs, in minutes from its day's midnight: no end → 30 minutes; an end earlier than
 * the start is the next day (end > 1440). Null for an event without a start time.
 */
export function eventWindow(e: { start: string | null; end: string | null }): { start: number; end: number } | null {
  const start = toMin(e.start);
  if (start === null) return null;
  const end = toMin(e.end);
  if (end === null || end === start) return { start, end: start + DEFAULT_EVENT_MIN };
  return { start, end: end < start ? end + 24 * 60 : end };
}
