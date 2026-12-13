// Closing the day against the database: what got done, what is left over, the carry-over
// actions, the note and the "day closed" mark (app_state). The rules are in lib/day-close.ts.
import { changeTask, getDb, getState, listTasks, pushContext, setState, type ContextItem, type Task } from "./db.ts";
import { localDate } from "./config.ts";
import { addDays } from "./dates.ts";
import { carryPatch, cleanNote, closeNoteRef, leftOver, parseDayClosed, type CarryAction, type DayClosed } from "./day-close.ts";

/** app_state key: {"date": "YYYY-MM-DD", "at": ISO time} of the last close. */
export const DAY_CLOSED_KEY = "day_closed";

/** Tasks completed on the local day `today`, in the order they were finished. */
export function doneToday(today: string = localDate()): Task[] {
  return getDb()
    .prepare("SELECT * FROM tasks WHERE status = 'done' AND done_at >= ? AND done_at < ? ORDER BY done_at ASC, id ASC")
    .all(addDays(today, -1) + "T00:00:00.000Z", addDays(today, 2) + "T00:00:00.000Z")
    .map((r) => ({ ...(r as object) }) as Task)
    .filter((task) => !!task.done_at && localDate(new Date(task.done_at)) === today);
}

/** Due today or earlier and still open, oldest due date first, then the most important. */
export function leftToday(today: string = localDate()): Task[] {
  return listTasks({ status: ["todo", "doing"], dueBy: today })
    .filter((task) => leftOver(task, today))
    .sort((a, b) => a.due!.localeCompare(b.due!) || a.priority - b.priority || a.id - b.id);
}

/** One carry-over button on one task, read and written in one transaction. True when it changed the task. */
export function carryOver(id: number, action: CarryAction, today: string = localDate(), date?: string | null): boolean {
  let changed = false;
  changeTask(id, (task) => {
    const patch = carryPatch(task, action, today, date);
    changed = !!patch;
    return patch;
  });
  return changed;
}

/** "All to tomorrow" for whatever is still left. Returns how many moved. */
export function carryAllTomorrow(today: string = localDate()): number {
  let n = 0;
  for (const task of leftToday(today)) if (carryOver(task.id, "tomorrow", today)) n++;
  return n;
}

export function dayClosed(today: string = localDate()): DayClosed | null {
  return parseDayClosed(getState(DAY_CLOSED_KEY), today);
}

/** The note written when `date` was closed, if any. */
export function closeNote(date: string = localDate()): ContextItem | null {
  const row = getDb().prepare("SELECT * FROM context_items WHERE kind = 'note' AND source_ref = ?").get(closeNoteRef(date));
  return row ? ({ ...(row as object) } as ContextItem) : null;
}

/**
 * Close the day: remember it, and keep the optional one-line note as a context item (kind note,
 * source "close of day"), so it shows on the timeline and in the weekly review. Nothing else is
 * required; closing again the same day replaces the note when a new one is given.
 */
export function closeDay(today: string = localDate(), note?: unknown, now: Date = new Date()): { closed: DayClosed; note: ContextItem | null } {
  const text = cleanNote(note);
  const item = text ? pushContext({ kind: "note", title: text, ts: now.toISOString(), source_ref: closeNoteRef(today) }).item : closeNote(today);
  const closed = { date: today, at: now.toISOString() };
  setState(DAY_CLOSED_KEY, JSON.stringify(closed));
  return { closed, note: item };
}
