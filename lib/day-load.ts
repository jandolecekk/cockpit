// Day load: how full a day is, as one quiet line on Today ("4 h 30 min in meetings · 3 h 30 min
// free · 6 tasks for today") and as `dayLoad` in the MCP get_today. Pure functions on plain data
// (no database, no config), so the page's client line, the MCP server and the tests share one
// reading. The callers pass the configured working day (workdayOf(config.workday)), the local
// date and minute of now, and the number of Today's tasks (isTodayTask in lib/today-view.ts).
import { timeSettingProblem } from "./day-close.ts";
import { eventWindow } from "./events.ts";
import { pluralForm } from "./sync-undo.ts";

/** The working day, HH:MM in the configured timezone (config: workday). */
export type Workday = { start: string; end: string };
export const WORKDAY_DEFAULT: Workday = { start: "09:00", end: "17:00" };

/** Below this many free minutes a day with tasks for today gets the one gentle hint. */
export const TIGHT_FREE_MIN = 60;

const DAY_MIN = 24 * 60;
const minutes = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const pad = (hm: string) => hm.padStart(5, "0");

/**
 * What is wrong with a configured working day, or null when it can be used. Missing (undefined or
 * null) is fine: the default applies, and so does a missing start or end on its own. Otherwise
 * start and end are HH:MM (00:00–23:59) and the end comes after the start (no night shifts).
 */
export function workdayProblem(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) return 'is not an object like { "start": "09:00", "end": "17:00" }';
  const { start, end } = value as Record<string, unknown>;
  const startProblem = start === null ? "is null" : timeSettingProblem(start);
  if (startProblem) return `start ${startProblem}`;
  const endProblem = end === null ? "is null" : timeSettingProblem(end);
  if (endProblem) return `end ${endProblem}`;
  const s = typeof start === "string" ? pad(start) : WORKDAY_DEFAULT.start;
  const e = typeof end === "string" ? pad(end) : WORKDAY_DEFAULT.end;
  return minutes(e) > minutes(s) ? null : `ends (${e}) before it starts (${s})`;
}

/** The working day to use: the configured one, or the default (09:00–17:00) when it is missing or unusable. */
export function workdayOf(value: unknown): Workday {
  if (!value || workdayProblem(value)) return { ...WORKDAY_DEFAULT };
  const { start, end } = value as Partial<Record<"start" | "end", string>>;
  return { start: start ? pad(start) : WORKDAY_DEFAULT.start, end: end ? pad(end) : WORKDAY_DEFAULT.end };
}

/**
 * Where the day stands against the working day: "before" it starts (or a day ahead), "during" it,
 * "after" it ends (or a past day), "weekend" on Saturday and Sunday (no working day at all).
 */
export type DayPhase = "before" | "during" | "after" | "weekend";

export type DayLoad = {
  /** Minutes in meetings that day, overlaps merged (a meeting over midnight counts up to midnight). */
  meetingMin: number;
  /** How many meetings counted: timed events; all-day events (no start time) do not. */
  meetings: number;
  /**
   * Working time not taken by meetings: the whole working day before it starts, the rest of it
   * from now once it has started. null when there is no working time left to count: after the
   * working day, on a past day and at the weekend.
   */
  freeMin: number | null;
  /** freeMin counts from now (the working day has started), not from its start. */
  freeFromNow: boolean;
  /** Tasks for today, as the Today card counts them. */
  tasks: number;
  /**
   * Less than an hour free in the whole working day (its length minus the meetings inside it,
   * whatever the time now) and something to do today: the one hint. Never after the working day,
   * on a past day or at the weekend.
   */
  tight: boolean;
  phase: DayPhase;
  workday: Workday;
};

export type DayLoadInput = {
  /** The day, YYYY-MM-DD. */
  date: string;
  /** That day's calendar events (the events table). */
  events: { start: string | null; end: string | null }[];
  /** Tasks for today (isTodayTask in lib/today-view.ts). */
  tasks: number;
  workday: Workday;
  /** The local date and minute of the day now, in the configured timezone. */
  now: { date: string; min: number };
};

/** Meeting windows on the day, clipped to it and merged where they overlap or touch. */
export function meetingBlocks(events: DayLoadInput["events"]): { start: number; end: number }[] {
  const windows = events
    .map((e) => eventWindow(e))
    .filter((w): w is { start: number; end: number } => !!w)
    .map((w) => ({ start: Math.max(0, w.start), end: Math.min(DAY_MIN, w.end) }))
    .filter((w) => w.end > w.start)
    .sort((a, b) => a.start - b.start);
  const merged: { start: number; end: number }[] = [];
  for (const w of windows) {
    const last = merged[merged.length - 1];
    if (last && w.start <= last.end) last.end = Math.max(last.end, w.end);
    else merged.push({ ...w });
  }
  return merged;
}

/** Minutes of the blocks that fall between from and to. */
function busyBetween(blocks: { start: number; end: number }[], from: number, to: number): number {
  return blocks.reduce((sum, b) => sum + Math.max(0, Math.min(b.end, to) - Math.max(b.start, from)), 0);
}

const isWeekend = (date: string) => {
  const dow = new Date(date + "T00:00:00Z").getUTCDay();
  return dow === 0 || dow === 6;
};

/** How full the day is. Never negative; see DayLoad for what each number means. */
export function dayLoad(input: DayLoadInput): DayLoad {
  const workday = workdayOf(input.workday);
  const blocks = meetingBlocks(input.events);
  const meetingMin = busyBetween(blocks, 0, DAY_MIN);
  const meetings = input.events.filter((e) => eventWindow(e)).length;
  const ws = minutes(workday.start);
  const we = minutes(workday.end);
  const tasks = Math.max(0, Math.floor(input.tasks) || 0);

  let phase: DayPhase;
  if (isWeekend(input.date)) phase = "weekend";
  else if (input.date < input.now.date) phase = "after";
  else if (input.date > input.now.date) phase = "before";
  else phase = input.now.min < ws ? "before" : input.now.min >= we ? "after" : "during";

  const from = phase === "during" ? input.now.min : ws;
  const freeMin = phase === "before" || phase === "during" ? Math.max(0, we - from - busyBetween(blocks, from, we)) : null;
  // The hint looks at the whole working day, so its last hour does not read as tight just because it is the last.
  const dayFree = Math.max(0, we - ws - busyBetween(blocks, ws, we));
  return {
    meetingMin,
    meetings,
    freeMin,
    freeFromNow: phase === "during",
    tasks,
    tight: freeMin !== null && dayFree < TIGHT_FREE_MIN && tasks > 0,
    phase,
    workday,
  };
}

/** The words of the line, in the configured language (lib/i18n.ts). {d} is a duration, {n} a count. */
export type DayLoadText = {
  /** "{d} in meetings" */
  meetings: string;
  /** "{d} free" */
  free: string;
  /** "{d} free from now" */
  freeNow: string;
  /** "no free time" */
  noFree: string;
  /** "no free time left" */
  noFreeNow: string;
  /** "{n} task for today|{n} tasks for today" (plural forms as pluralForm reads them) */
  tasks: string;
  /** "Tight day: consider moving something." */
  tight: string;
};

/**
 * The line: facts joined with " · " by the page, and the hint when the day is tight. Parts that
 * are zero are left out (no "0 min in meetings"); free time stays even when there is none left,
 * because that is the fact that matters. Null hides the line: no meetings and no tasks.
 */
export function dayLoadLine(load: DayLoad, text: DayLoadText, duration: (min: number) => string): { facts: string[]; hint: string | null } | null {
  if (load.meetingMin <= 0 && load.tasks <= 0) return null;
  const facts: string[] = [];
  if (load.meetingMin > 0) facts.push(text.meetings.replace("{d}", duration(load.meetingMin)));
  if (load.freeMin !== null) {
    if (load.freeMin > 0) facts.push((load.freeFromNow ? text.freeNow : text.free).replace("{d}", duration(load.freeMin)));
    else facts.push(load.freeFromNow ? text.noFreeNow : text.noFree);
  }
  if (load.tasks > 0) facts.push(pluralForm(text.tasks, load.tasks));
  return { facts, hint: load.tight ? text.tight : null };
}
