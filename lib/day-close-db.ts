// Closing the day against the database: what got done, what is left over, the carry-over
// actions, the note and the "day closed" mark (app_state). The rules are in lib/day-close.ts.
import { changeTask, getDb, getState, listTasks, pushContext, setState, type ContextItem, type Task } from "./db.ts";
import { localDate, localHm, notifyConfig } from "./config.ts";
import { addDays } from "./dates.ts";
import {
  DAY_CLOSED_KEY,
  carryPatch,
  cleanNote,
  closeDateOf,
  closeNoteRef,
  leftOver,
  nextDay,
  parseDayClosed,
  type CarryAction,
  type DayClosed,
} from "./day-close.ts";

export { DAY_CLOSED_KEY };

/** The day that is being closed at `now`: today, or yesterday before 04:00 (closeDateOf). */
export function closeDate(now: Date = new Date()): string {
  return closeDateOf(localDate(now), localHm(now));
}

/** Whether "Tomorrow" may land on a weekend: the notifications' `weekends` setting (off by default). */
export const carryOnWeekends = (): boolean => notifyConfig().weekends;

/** Where "Tomorrow" moves a left-over task from `day`. */
export function carryTarget(day: string = closeDate()): string {
  return nextDay(day, carryOnWeekends());
}

/** Tasks completed on the day `day` (a finish before 04:00 belongs to the evening before), in the order they were finished. */
export function doneToday(day: string = closeDate()): Task[] {
  return getDb()
    .prepare("SELECT * FROM tasks WHERE status = 'done' AND done_at >= ? AND done_at < ? ORDER BY done_at ASC, id ASC")
    .all(addDays(day, -1) + "T00:00:00.000Z", addDays(day, 3) + "T00:00:00.000Z")
    .map((r) => ({ ...(r as object) }) as Task)
    .filter((task) => !!task.done_at && closeDate(new Date(task.done_at)) === day);
}

/** Due on `day` or earlier and still open, oldest due date first, then the most important. */
export function leftToday(day: string = closeDate()): Task[] {
  return listTasks({ status: ["todo", "doing"], dueBy: day })
    .filter((task) => leftOver(task, day))
    .sort((a, b) => a.due!.localeCompare(b.due!) || a.priority - b.priority || a.id - b.id);
}

/** One carry-over button on one task, read and written in one transaction. True when it changed the task. */
export function carryOver(id: number, action: CarryAction, day: string = closeDate(), date?: string | null): boolean {
  const weekends = carryOnWeekends();
  let changed = false;
  changeTask(id, (task) => {
    const patch = carryPatch(task, action, day, date, weekends);
    changed = !!patch;
    return patch;
  });
  return changed;
}

/** "All to tomorrow" for whatever is still left. Returns how many moved. */
export function carryAllTomorrow(day: string = closeDate()): number {
  let n = 0;
  for (const task of leftToday(day)) if (carryOver(task.id, "tomorrow", day)) n++;
  return n;
}

export function dayClosed(day: string = closeDate()): DayClosed | null {
  return parseDayClosed(getState(DAY_CLOSED_KEY), day);
}

/** The note written when `day` was closed, if any. */
export function closeNote(day: string = closeDate()): ContextItem | null {
  const row = getDb().prepare("SELECT * FROM context_items WHERE kind = 'note' AND source_ref = ?").get(closeNoteRef(day));
  return row ? ({ ...(row as object) } as ContextItem) : null;
}

/** Remove the day's note with its tags (the user emptied the line). */
function removeNote(day: string) {
  const item = closeNote(day);
  if (!item) return;
  const db = getDb();
  db.prepare("DELETE FROM context_entities WHERE context_id = ?").run(item.id);
  db.prepare("DELETE FROM context_projects WHERE context_id = ?").run(item.id);
  db.prepare("DELETE FROM context_items WHERE id = ?").run(item.id);
}

/**
 * Close `day`: remember it, and keep the optional one-line note as a context item (kind note,
 * source "close of day"), so it shows on the timeline and in the weekly review. Nothing else is
 * required. Closing again the same day replaces the note; saving an empty line removes it;
 * no `note` at all (undefined or null) leaves it as it is.
 */
export function closeDay(day: string = closeDate(), note?: unknown, now: Date = new Date()): { closed: DayClosed; note: ContextItem | null } {
  const text = cleanNote(note);
  if (text) pushContext({ kind: "note", title: text, ts: now.toISOString(), source_ref: closeNoteRef(day) });
  else if (typeof note === "string") removeNote(day);
  const closed = { date: day, at: now.toISOString() };
  setState(DAY_CLOSED_KEY, JSON.stringify(closed));
  return { closed, note: closeNote(day) };
}
