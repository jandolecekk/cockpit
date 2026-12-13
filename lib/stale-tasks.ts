// Old and undated tasks in the database: the query behind the weekly review's section and
// Today's hint, and the two drops. Which tasks count is decided in lib/stale.ts (pure).
import { changeTask, getDb, type Task } from "./db.ts";
import { localDate } from "./config.ts";
import { addDays } from "./dates.ts";
import { DROP_ALL_DAYS, STALE_DAYS, daysApart, isStale, staleDropNote } from "./stale.ts";

export type StaleTask = Task & {
  /** Whole days since the task was created (local dates). */
  age: number;
};

const createdOn = (task: Task) => localDate(new Date(task.created_at));

/** Open tasks without a due date that are older than `minDays` days, oldest first. */
export function staleTasks(today: string = localDate(), minDays: number = STALE_DAYS): StaleTask[] {
  // A UTC bound safely after the last local day that can count; isStale then decides by local date.
  const bound = addDays(today, 2 - minDays) + "T00:00:00.000Z";
  const rows = getDb()
    .prepare(
      `SELECT * FROM tasks WHERE status IN ('todo', 'doing') AND due IS NULL AND reviewed != 0 AND created_at < ?
       ORDER BY created_at ASC, id ASC`,
    )
    .all(bound)
    .map((r) => ({ ...(r as object) }) as Task);
  return rows
    .filter((task) => isStale(task, createdOn(task), today, minDays))
    .map((task) => ({ ...task, age: daysApart(createdOn(task), today) }));
}

/**
 * Drop one old undated task: status dropped with a dated note, never deleted. Read and written in
 * one transaction; a task that got a date or was closed meanwhile is left as it is (returns false).
 */
export function dropStaleTask(id: number, today: string = localDate(), minDays: number = STALE_DAYS): boolean {
  let dropped = false;
  changeTask(id, (task) => {
    const created = createdOn(task);
    if (!isStale(task, created, today, minDays)) return null;
    dropped = true;
    return { status: "dropped", notes: staleDropNote(task.notes, today, daysApart(created, today)), reviewed: 1 };
  });
  return dropped;
}

/** Drop every old undated task older than `minDays` days (30 by default). Returns how many. */
export function dropAllStaleTasks(today: string = localDate(), minDays: number = DROP_ALL_DAYS): number {
  let n = 0;
  for (const task of staleTasks(today, minDays)) if (dropStaleTask(task.id, today, minDays)) n++;
  return n;
}
