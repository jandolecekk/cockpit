// Date arithmetic on plain YYYY-MM-DD strings (timezone-free). Safe in client components.
const DAY = 86400000;

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(date + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
}

/** The date n working days (Monday–Friday) after the given one. */
export function addWorkdays(date: string, n: number): string {
  let d = date;
  for (let left = n; left > 0; ) {
    d = addDays(d, 1);
    const dow = new Date(d + "T00:00:00Z").getUTCDay();
    if (dow !== 0 && dow !== 6) left--;
  }
  return d;
}

/** Friday of the week the date falls in, or null from Friday on (the week is over). */
export function fridayAhead(date: string): string | null {
  const friday = addDays(mondayOf(date), 4);
  return friday > date ? friday : null;
}

/** Monday of the week the date falls in. */
export function mondayOf(date: string): string {
  const dow = (new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7; // 0 = Monday
  return addDays(date, -dow);
}

/** ISO 8601 week number and its year. */
export function isoWeek(date: string): { year: number; week: number } {
  const thursday = addDays(mondayOf(date), 3);
  const year = Number(thursday.slice(0, 4));
  const jan1 = Date.parse(`${year}-01-01T00:00:00Z`);
  return { year, week: Math.floor((Date.parse(thursday + "T00:00:00Z") - jan1) / DAY / 7) + 1 };
}

export const isDate = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));

/** Format a YYYY-MM-DD date without the runtime timezone shifting it. */
export function fmtDate(date: string, locale: string, opts: Intl.DateTimeFormatOptions): string {
  return new Date(date + "T12:00:00Z").toLocaleDateString(locale, { ...opts, timeZone: "UTC" });
}

/** Working days strictly between two dates: the mornings a daily sync should have run but did not. */
export function missedWorkdays(lastSync: string, today: string): number {
  let n = 0;
  for (let d = addDays(lastSync, 1); d < today; d = addDays(d, 1)) {
    const dow = new Date(d + "T00:00:00Z").getUTCDay();
    if (dow !== 0 && dow !== 6) n++;
  }
  return n;
}

/**
 * Drop whole leading weeks before the first day with data, keeping at least `minWeeks` columns.
 * `days` is contiguous and starts on a Monday (see the heatmap); the result does too.
 */
export function trimLeadingWeeks<T>(days: T[], hasData: (d: T) => boolean, minWeeks = 8): T[] {
  const weeks = Math.ceil(days.length / 7);
  const first = days.findIndex(hasData);
  const firstWeek = first === -1 ? weeks : Math.floor(first / 7);
  const drop = Math.max(0, Math.min(firstWeek, weeks - minWeeks));
  return days.slice(drop * 7);
}

/**
 * Due-date shortcuts for a task: today, tomorrow and Friday. Friday is this week's; from Friday on
 * it is next week's. It is left out when it is the same day as tomorrow (on a Thursday), so no two
 * shortcuts ever stand for one date.
 */
export function dueShortcuts(today: string): { key: "today" | "tomorrow" | "friday"; date: string }[] {
  const tomorrow = addDays(today, 1);
  const friday = fridayAhead(today) ?? addDays(mondayOf(today), 11);
  return [
    { key: "today", date: today },
    { key: "tomorrow", date: tomorrow },
    ...(friday === tomorrow ? [] : [{ key: "friday" as const, date: friday }]),
  ];
}
