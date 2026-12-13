// Closing the day: what the evening flow (/close) shows and what its buttons change.
// Pure functions on plain data (no database, no config); lib/day-close-db.ts applies them.
import { addDays, addWorkdays, isDate } from "./dates.ts";

/** From this time on Today offers "Close the day" (config: closeDayFrom; null never offers it). */
export const CLOSE_DAY_FROM = "16:00";
/** A close before this time still belongs to the day before: the evening runs past midnight. */
export const CLOSE_DAY_ROLLOVER = "04:00";
/** app_state key of the last close: {"date": "YYYY-MM-DD", "at": ISO time}. Part of the change stamp (lib/db.ts). */
export const DAY_CLOSED_KEY = "day_closed";
/** The context item a note about the day becomes: kind note, source "close of day". */
export const CLOSE_NOTE_SOURCE = "close of day";
export const CLOSE_NOTE_MAX = 280;

export type CarryAction = "tomorrow" | "date" | "undated" | "drop";
export const CARRY_ACTIONS: CarryAction[] = ["tomorrow", "date", "undated", "drop"];

type DueTask = { status: string; due: string | null; notes: string | null };

export type CarryPatch = { due?: string | null; status?: "dropped"; notes?: string | null; reviewed: 1 };

const toMin = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + (m || 0);
};

/** What is wrong with a time setting, or null: unset and null (off) are fine, otherwise HH:MM, 00:00–23:59. */
export function timeSettingProblem(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return "is not a time in quotes";
  const m = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!m) return "is not HH:MM";
  return Number(m[1]) > 23 || Number(m[2]) > 59 ? "is not a time of day" : null;
}

/**
 * Whether Today offers to close the day at `hm` (HH:MM): from `from` through the night until the
 * rollover (04:00), when the next day begins.
 */
export function closePromptDue(hm: string, from: string | null | undefined): boolean {
  if (from === null) return false;
  const start = typeof from === "string" && !timeSettingProblem(from) ? from : CLOSE_DAY_FROM;
  return toMin(hm) >= toMin(start) || toMin(hm) < toMin(CLOSE_DAY_ROLLOVER);
}

/**
 * The day a moment belongs to when closing the day: the local date, or the day before when it is
 * not yet 04:00. So a close at 00:30 closes yesterday, its left-overs are yesterday's, and its
 * "tomorrow" is the day that has just begun.
 */
export function closeDateOf(date: string, hm: string): string {
  return toMin(hm) < toMin(CLOSE_DAY_ROLLOVER) ? addDays(date, -1) : date;
}

/**
 * Where "Tomorrow" moves a task from the day being closed: the next calendar day, or, when
 * weekends are off (the setting the notifications use), the next working day.
 */
export function nextDay(day: string, weekends: boolean): string {
  return weekends ? addDays(day, 1) : addWorkdays(day, 1);
}

/** Left over at the end of the day: due today or earlier and still to do or in progress (waiting tasks have their follow-ups). */
export function leftOver(task: Pick<DueTask, "status" | "due">, today: string): boolean {
  return (task.status === "todo" || task.status === "doing") && !!task.due && task.due <= today;
}

/**
 * The change one carry-over button makes to a left-over task, or null when there is nothing to do
 * (the task is no longer left over, or the picked date is not a day after today):
 * - tomorrow: due on nextDay (the next calendar day, or the next working day when `weekends` is false).
 * - date: due on the picked day.  - undated: no due date (back to Up next).
 * - drop: dropped with a dated line in the notes; tasks are never deleted.
 */
export function carryPatch(task: DueTask, action: CarryAction, today: string, date?: string | null, weekends = true): CarryPatch | null {
  if (!leftOver(task, today)) return null;
  if (action === "tomorrow") return { due: nextDay(today, weekends), reviewed: 1 };
  if (action === "date") return isDate(date) && date > today ? { due: date, reviewed: 1 } : null;
  if (action === "undated") return { due: null, reviewed: 1 };
  if (action === "drop") {
    const line = `[dropped ${today}] ${CLOSE_NOTE_SOURCE}`;
    return { status: "dropped", notes: task.notes ? `${task.notes}\n${line}` : line, reviewed: 1 };
  }
  return null;
}

/** One line about the day: whitespace collapsed, cut to CLOSE_NOTE_MAX; null when empty. */
export function cleanNote(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.replace(/\s+/g, " ").trim().slice(0, CLOSE_NOTE_MAX).trim();
  return text || null;
}

/** The source_ref of a day's note: one note per day, so saving again replaces it. */
export const closeNoteRef = (date: string) => `${CLOSE_NOTE_SOURCE}:${date}`;

export type DayClosed = { date: string; at: string };

/** Read the stored "day closed" state; only today's counts. */
export function parseDayClosed(value: string | null, today: string): DayClosed | null {
  if (!value) return null;
  try {
    const v = JSON.parse(value) as Partial<DayClosed> | null;
    return v && v.date === today && typeof v.at === "string" ? { date: v.date, at: v.at } : null;
  } catch {
    return null;
  }
}
