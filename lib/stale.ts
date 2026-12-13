// Open tasks that have no due date and have sat untouched for a while: the weekly review lists
// them ("Old and undated") and Today hints at them. Pure functions on plain data (no database, no
// config), so the pages, the actions and the tests share them. The query and the drops are in
// lib/stale-tasks.ts.

/** A task without a date is old once it was created and last changed more than this many days ago. */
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
 * The day a task has sat since: the later of the day it was created and the day it last changed
 * (local dates). Taking a due date off, or any other edit, counts as a change, so a task that was
 * un-dated today is not "old and undated", however long ago it was created.
 */
export function idleSince(created: string, updated: string | null | undefined): string {
  return updated && updated > created ? updated : created;
}

/**
 * Old and undated: to do or in progress, no due date, already triaged, and both created and last
 * changed more than `minDays` days before `today` (`since` is idleSince of the two local dates).
 * Waiting tasks are left out (they carry a follow-up date and have their own actions), and so are
 * tasks still new from Claude (triage comes first).
 */
export function isStale(task: Candidate, since: string, today: string, minDays = STALE_DAYS): boolean {
  if (task.status !== "todo" && task.status !== "doing") return false;
  if (task.due || task.reviewed === 0) return false;
  return daysApart(since, today) > minDays;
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

/** The dated line a drop from the weekly review leaves in the notes (tasks are never deleted). `days` counts from the last change. */
export function staleDropNote(notes: string | null, today: string, days: number): string {
  const line = `[dropped ${today}] weekly review: no due date, untouched for ${days} days`;
  return notes ? `${notes}\n${line}` : line;
}

const STALE_DROP = /\n?\[dropped \d{4}-\d{2}-\d{2}\] weekly review: no due date, untouched for \d+ days$/;

/** What a drop changed, so it can be undone: the status before and the time of the last change before. */
export type StaleDrop = { id: number; status: "todo" | "doing"; updated_at: string };

/**
 * Undo a drop from the weekly review: the status it had, and its note line removed. Null when the
 * task is no longer that drop (reopened or changed since), so an old undo never overwrites a newer change.
 */
export function undoStaleDropPatch(
  task: { status: string; notes: string | null },
  before: Pick<StaleDrop, "status">,
): { status: "todo" | "doing"; notes: string | null; reviewed: 1 } | null {
  if (task.status !== "dropped" || !task.notes || !STALE_DROP.test(task.notes)) return null;
  // `before` comes back from the browser: only the two statuses a stale task can have.
  const status = before.status === "doing" ? "doing" : "todo";
  return { status, notes: task.notes.replace(STALE_DROP, "") || null, reviewed: 1 };
}
