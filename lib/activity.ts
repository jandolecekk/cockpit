// Read-only activity queries for the contribution heatmap and the weekly review.
// Days are local dates (YYYY-MM-DD in the configured timezone); weeks start on Monday.
import { getDb, type ContextItem, type Task } from "./db.ts";
import { localDate } from "./config.ts";
import { addDays } from "./dates.ts";

const plainAll = <T>(rows: unknown[]): T[] => rows.map((r) => ({ ...(r as object) }) as T);

/** UTC ISO lower bound safely before local midnight of `date` in any timezone. */
const before = (date: string) => addDays(date, -1) + "T00:00:00.000Z";
/** UTC ISO upper bound safely after the end of local `date` in any timezone. */
const after = (date: string) => addDays(date, 2) + "T00:00:00.000Z";

export type DayActivity = { date: string; context: number; done: number };

/**
 * Context items and completed tasks per local day, from `from` to `to` inclusive.
 * A project filter counts items whose primary project is that project (as its timeline does).
 */
export function activityByDay(opts: { from: string; to: string; project?: string }): DayActivity[] {
  const db = getDb();
  const proj = opts.project ? " AND project = ?" : "";
  const args = (lo: string, hi: string) => (opts.project ? [lo, hi, opts.project] : [lo, hi]);
  const ctx = plainAll<{ ts: string }>(
    db.prepare(`SELECT ts FROM context_items WHERE ts >= ? AND ts < ?${proj}`).all(...args(before(opts.from), after(opts.to))),
  );
  const done = plainAll<{ done_at: string }>(
    db
      .prepare(`SELECT done_at FROM tasks WHERE status = 'done' AND done_at IS NOT NULL AND done_at >= ? AND done_at < ?${proj}`)
      .all(...args(before(opts.from), after(opts.to))),
  );
  const days = new Map<string, DayActivity>();
  for (let d = opts.from; d <= opts.to; d = addDays(d, 1)) days.set(d, { date: d, context: 0, done: 0 });
  for (const r of ctx) {
    const day = days.get(localDate(new Date(r.ts)));
    if (day) day.context++;
  }
  for (const r of done) {
    const day = days.get(localDate(new Date(r.done_at)));
    if (day) day.done++;
  }
  return [...days.values()];
}

export type WeekData = {
  monday: string;
  sunday: string;
  context: ContextItem[];
  done: Task[];
  added: Task[];
};

/** Everything recorded in the local week starting `monday`: context items, tasks completed, tasks added. */
export function weekActivity(monday: string): WeekData {
  const db = getDb();
  const sunday = addDays(monday, 6);
  const lo = before(monday);
  const hi = after(sunday);
  const inWeek = (iso: string | null) => {
    if (!iso) return false;
    const d = localDate(new Date(iso));
    return d >= monday && d <= sunday;
  };
  const context = plainAll<ContextItem>(
    db.prepare("SELECT * FROM context_items WHERE ts >= ? AND ts < ? ORDER BY ts ASC").all(lo, hi),
  ).filter((c) => inWeek(c.ts));
  const done = plainAll<Task>(
    db
      .prepare("SELECT * FROM tasks WHERE status = 'done' AND done_at >= ? AND done_at < ? ORDER BY done_at ASC")
      .all(lo, hi),
  ).filter((t) => inWeek(t.done_at));
  const added = plainAll<Task>(
    db.prepare("SELECT * FROM tasks WHERE created_at >= ? AND created_at < ? ORDER BY created_at ASC").all(lo, hi),
  ).filter((t) => inWeek(t.created_at));
  return { monday, sunday, context, done, added };
}

/** Local date of the oldest context item or task, to stop week navigation where the data starts. */
export function firstActivityDate(): string | null {
  const row = getDb()
    .prepare("SELECT MIN(x) AS first FROM (SELECT MIN(ts) AS x FROM context_items UNION ALL SELECT MIN(created_at) FROM tasks)")
    .get() as { first: string | null } | undefined;
  return row?.first ? localDate(new Date(row.first)) : null;
}
