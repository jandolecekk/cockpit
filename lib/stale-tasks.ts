// Old and undated tasks in the database: the query behind the weekly review's section and
// Today's hint, the two drops and their undo. Which tasks count is decided in lib/stale.ts (pure).
import type { DatabaseSync } from "node:sqlite";
import { changeTask, getDb, type Task } from "./db.ts";
import { localDate } from "./config.ts";
import { addDays } from "./dates.ts";
import { DROP_ALL_DAYS, STALE_DAYS, daysApart, idleSince, isStale, staleDropNote, undoStaleDropPatch, type StaleDrop } from "./stale.ts";

export type StaleTask = Task & {
  /** Whole days since the task was created or last changed, whichever is later (local dates). */
  age: number;
};

const since = (task: Task) => idleSince(localDate(new Date(task.created_at)), task.updated_at ? localDate(new Date(task.updated_at)) : null);

/** Open tasks without a due date, created and last changed more than `minDays` days ago; longest untouched first. `db`: another connection to read (the data audit's). */
export function staleTasks(today: string = localDate(), minDays: number = STALE_DAYS, db: DatabaseSync = getDb()): StaleTask[] {
  // A UTC bound safely after the last local day that can count; isStale then decides by local date.
  const bound = addDays(today, 2 - minDays) + "T00:00:00.000Z";
  const rows = db
    .prepare(
      `SELECT * FROM tasks WHERE status IN ('todo', 'doing') AND due IS NULL AND reviewed != 0
         AND created_at < ? AND updated_at < ?`,
    )
    .all(bound, bound)
    .map((r) => ({ ...(r as object) }) as Task);
  return rows
    .filter((task) => isStale(task, since(task), today, minDays))
    .map((task) => ({ ...task, age: daysApart(since(task), today) }))
    .sort((a, b) => b.age - a.age || a.created_at.localeCompare(b.created_at) || a.id - b.id);
}

/**
 * Drop one old undated task: status dropped with a dated note, never deleted. Read and written in
 * one transaction; a task that got a date, was edited or was closed meanwhile is left as it is
 * (null). Returns what it was before, for the undo.
 */
export function dropStaleTask(id: number, today: string = localDate(), minDays: number = STALE_DAYS): StaleDrop | null {
  let before: StaleDrop | null = null;
  changeTask(id, (task) => {
    const from = since(task);
    if (!isStale(task, from, today, minDays)) return null;
    before = { id: task.id, status: task.status as StaleDrop["status"], updated_at: task.updated_at };
    return { status: "dropped", notes: staleDropNote(task.notes, today, daysApart(from, today)), reviewed: 1 };
  });
  return before;
}

/**
 * "Drop all older than 30 days". With `ids` (the rows the page showed when the user confirmed)
 * only those are considered, and each must still be old and undated now: a task that appeared or
 * changed since the page was rendered is never dropped unseen.
 */
export function dropAllStaleTasks(today: string = localDate(), minDays: number = DROP_ALL_DAYS, ids?: number[]): StaleDrop[] {
  const shown = ids ? new Set(ids.filter((id) => Number.isInteger(id))) : null;
  const out: StaleDrop[] = [];
  for (const task of staleTasks(today, minDays)) {
    if (shown && !shown.has(task.id)) continue;
    const before = dropStaleTask(task.id, today, minDays);
    if (before) out.push(before);
  }
  return out;
}

/**
 * Undo drops from the weekly review: each task back to the status it had, the note line removed
 * and its last-change time put back, so it is again as old as it was. Returns how many came back.
 */
export function undoStaleDrops(drops: StaleDrop[]): number {
  const db = getDb();
  let n = 0;
  for (const d of Array.isArray(drops) ? drops.slice(0, 2000) : []) {
    if (!d || !Number.isInteger(d.id)) continue;
    let restored = false;
    changeTask(d.id, (task) => {
      const patch = undoStaleDropPatch(task, d);
      restored = !!patch;
      return patch;
    });
    if (!restored) continue;
    n++;
    // The task's history keeps both steps (dropped, back) at the time they happened; only the task's
    // own last-change time goes back, which no history line reads.
    // The time comes back from the browser: keep it only when it is a real time in the past.
    const at = typeof d.updated_at === "string" ? Date.parse(d.updated_at) : NaN;
    if (!Number.isNaN(at) && at < Date.now()) db.prepare("UPDATE tasks SET updated_at = ? WHERE id = ?").run(new Date(at).toISOString(), d.id);
  }
  return n;
}
