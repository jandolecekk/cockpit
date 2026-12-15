// Where the time went, on the stored data: the work blocks (lib/worktime-read.ts stores them from
// Claude Code transcripts) and the week they make with the calendar's meetings, for the page and
// the MCP server. The arithmetic lives in lib/worktime.ts.
import { getConfig, localDate, localHm } from "./config.ts";
import { addDays } from "./dates.ts";
import { listEvents, listWorkBlocks } from "./db.ts";
import { eventWindow, toMin } from "./events.ts";
import { hasOthers } from "./meeting-prep.ts";
import { buildDays, summarize, type MeetingIn, type ToLocal, type WeekTime } from "./worktime.ts";

/** Instants in the configured timezone. */
export const toLocal: ToLocal = (ms) => {
  const d = new Date(ms);
  return { date: localDate(d), min: toMin(localHm(d)) ?? 0 };
};

/** The meetings with others on `date` (calendar events with someone besides the user, with a start time), up to now. */
export function meetingsOn(date: string): MeetingIn[] {
  const cfg = getConfig();
  const self = { name: cfg.userName, emails: cfg.userEmails };
  const today = localDate();
  if (date > today) return []; // what has not happened yet is not time spent
  const nowMin = date === today ? (toMin(localHm()) ?? 0) : Infinity;
  const out: MeetingIn[] = [];
  for (const e of listEvents(date)) {
    if (!hasOthers(e.attendees, self)) continue;
    const w = eventWindow(e);
    if (w && w.start < nowMin) out.push({ date, start: w.start, end: Math.min(w.end, nowMin), title: e.title });
  }
  return out;
}

/** The days from `from` to `to` inclusive (YYYY-MM-DD), with work blocks and meetings, added up. */
export function timeBetween(from: string, to: string, o: { project?: string } = {}): WeekTime {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  // UTC bounds safely around the local days in any timezone; buildDays keeps only the asked days.
  const blocks = listWorkBlocks({ from: addDays(from, -1) + "T00:00:00.000Z", to: addDays(to, 2) + "T00:00:00.000Z", project: o.project });
  const meetings = o.project ? [] : days.flatMap(meetingsOn);
  return summarize(buildDays(days, blocks, meetings, toLocal));
}

/** The local week starting `monday`. */
export function weekTime(monday: string, o: { project?: string } = {}): WeekTime {
  return timeBetween(monday, addDays(monday, 6), o);
}
