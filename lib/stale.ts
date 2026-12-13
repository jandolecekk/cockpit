// Open tasks that have no due date and have sat for a while: the weekly review lists them
// ("Old and undated") and Today hints at them. Pure functions on plain data (no database, no
// config), so the pages, the actions and the tests share them. The query is in lib/activity.ts.

/** A task without a date is old once it has been open for more than this many days. */
export const STALE_DAYS = 7;
/** "Drop all" in the weekly review takes the ones older than this many days. */
export const DROP_ALL_DAYS = 30;
/** Today mentions old undated tasks only from this many up; a couple is not worth a line. */
export const STALE_HINT_MIN = 5;

const DAY = 86400000;

/** Whole days from one YYYY-MM-DD date to another. */
export function daysApart(from: string, to: string): number {
  return Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / DAY);
}

type Candidate = { status: string; due: string | null; reviewed: number };

/**
 * Old and undated: to do or in progress, no due date, already triaged, and created more than
 * `minDays` days before `today` (`created` is the local date the task was created on).
 * Waiting tasks are left out (they carry a follow-up date and have their own actions), and so are
 * tasks still new from Claude (triage comes first).
 */
export function isStale(task: Candidate, created: string, today: string, minDays = STALE_DAYS): boolean {
  if (task.status !== "todo" && task.status !== "doing") return false;
  if (task.due || task.reviewed === 0) return false;
  return daysApart(created, today) > minDays;
}

/** The count Today's hint shows, or 0 when there are too few to mention. */
export function staleHintCount(count: number, min = STALE_HINT_MIN): number {
  return count >= min ? count : 0;
}

export type StaleGroup<T> = { slug: string | null; tasks: T[] };

/**
 * Group a list sorted oldest first by project. Tasks keep their order; projects come in the
 * order of their oldest task; tasks without a project come last.
 */
export function groupStale<T extends { project: string | null }>(tasks: T[]): StaleGroup<T>[] {
  const groups = new Map<string | null, T[]>();
  for (const task of tasks) {
    const slug = task.project || null;
    const list = groups.get(slug);
    if (list) list.push(task);
    else groups.set(slug, [task]);
  }
  const loose = groups.get(null);
  groups.delete(null);
  const out = [...groups.entries()].map(([slug, list]) => ({ slug, tasks: list }));
  if (loose) out.push({ slug: null, tasks: loose });
  return out;
}

/** The dated line a drop from the weekly review leaves in the notes (tasks are never deleted). */
export function staleDropNote(notes: string | null, today: string, days: number): string {
  const line = `[dropped ${today}] weekly review: no due date for ${days} days`;
  return notes ? `${notes}\n${line}` : line;
}
