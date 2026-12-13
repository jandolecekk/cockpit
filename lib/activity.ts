// Read-only activity queries for the contribution heatmap and the weekly review.
// Days are local dates (YYYY-MM-DD in the configured timezone); weeks start on Monday.
import { droppedFeedback, getDb, visibleContext, type ContextItem, type Task, type TaskEvent } from "./db.ts";
import type { DropReason } from "./drop-reasons.ts";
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
    db.prepare(`SELECT ts FROM context_items WHERE ${visibleContext()} AND ts >= ? AND ts < ?${proj}`).all(...args(before(opts.from), after(opts.to))),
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
    db.prepare(`SELECT * FROM context_items WHERE ${visibleContext()} AND ts >= ? AND ts < ? ORDER BY ts ASC`).all(lo, hi),
  ).filter((c) => inWeek(c.ts));
  const done = plainAll<Task>(
    db
      .prepare("SELECT * FROM tasks WHERE status = 'done' AND done_at >= ? AND done_at < ? ORDER BY done_at ASC")
      .all(lo, hi),
  ).filter((t) => inWeek(t.done_at));
  const added = plainAll<Task>(
    // Next occurrences of recurring tasks are not new work (recurs_from).
    db.prepare("SELECT * FROM tasks WHERE recurs_from IS NULL AND created_at >= ? AND created_at < ? ORDER BY created_at ASC").all(lo, hi),
  ).filter((t) => inWeek(t.created_at));
  return { monday, sunday, context, done, added };
}

/** Local date of the oldest context item or task, to stop week navigation where the data starts. */
export function firstActivityDate(): string | null {
  const row = getDb()
    .prepare(`SELECT MIN(x) AS first FROM (SELECT MIN(ts) AS x FROM context_items WHERE ${visibleContext()} UNION ALL SELECT MIN(created_at) FROM tasks)`)
    .get() as { first: string | null } | undefined;
  return row?.first ? localDate(new Date(row.first)) : null;
}

/** How many of the week's dropped tasks carry each reason; `none` = dropped without one. */
export type DropReasonStats = Record<DropReason | "none", number> & { total: number };

/**
 * The tasks Claude created that the user dropped in the local week starting `monday` (and that
 * are still dropped), counted by the reason given: what /sync gets wrong, in the user's own
 * words. Drops Claude made itself are not counted, as in triageStats.
 */
export function dropReasonStats(monday: string): DropReasonStats {
  const sunday = addDays(monday, 6);
  const out: DropReasonStats = { done: 0, not_mine: 0, duplicate: 0, irrelevant: 0, none: 0, total: 0 };
  for (const d of droppedFeedback({ since: before(monday), until: after(sunday), limit: 500 })) {
    const day = localDate(new Date(d.dropped_at));
    if (day < monday || day > sunday) continue;
    out[d.reason ?? "none"]++;
    out.total++;
  }
  return out;
}

export type TriageOutcome = "kept" | "dropped" | "done" | "planned";
export type TriageStats = Record<TriageOutcome, number> & {
  /** Tasks triaged in the week. */
  total: number;
  /** Of those, the ones Claude created, and how many of them the user dropped. */
  claudeTotal: number;
  claudeDropped: number;
  /** claudeDropped / claudeTotal (0–1); null when Claude created none of them. */
  dropShare: number | null;
};

/**
 * How the user triaged new tasks in the local week starting `monday`, from the task history:
 * kept, dropped, already done or planned (given a date). A task that was only opened in the
 * drawer counts by what the user did with it next in the same week (dropped, done, dated),
 * else as kept. A task marked seen with all the others ("Keep all") counts only by what the
 * user did with it next, else not at all: clearing the inbox is no decision about each task.
 * The share of Claude-created tasks that were dropped says how well /sync picks tasks.
 * Drops made by undoing a whole sync (history lines with a sync_id) are no triage and stay out.
 */
export function triageStats(monday: string): TriageStats {
  const db = getDb();
  const sunday = addDays(monday, 6);
  const inWeek = (iso: string) => {
    const d = localDate(new Date(iso));
    return d >= monday && d <= sunday;
  };
  const events = plainAll<TaskEvent & { created_by: string }>(
    db
      .prepare(
        `SELECT e.*, t.created_by FROM task_events e JOIN tasks t ON t.id = e.task_id
         WHERE e.ts >= ? AND e.ts < ? AND e.actor = 'me' AND e.sync_id IS NULL AND e.kind IN ('triage', 'status', 'due') ORDER BY e.ts ASC, e.id ASC`,
      )
      .all(before(monday), after(sunday)),
  ).filter((e) => inWeek(e.ts));
  const out: TriageStats = { kept: 0, dropped: 0, done: 0, planned: 0, total: 0, claudeTotal: 0, claudeDropped: 0, dropShare: null };
  const seen = new Set<number>();
  for (const [i, e] of events.entries()) {
    if (e.kind !== "triage" || seen.has(e.task_id)) continue;
    seen.add(e.task_id);
    let how = e.new_value as TriageOutcome | "opened" | "seen" | null;
    if (how === "opened" || how === "seen") {
      how = how === "opened" ? "kept" : null;
      for (const x of events.slice(i + 1)) {
        if (x.task_id !== e.task_id) continue;
        if (x.kind === "status" && (x.new_value === "dropped" || x.new_value === "done")) how = x.new_value;
        else if (x.kind === "due" && x.new_value) how = "planned";
        else continue;
        break;
      }
    }
    if (how !== "kept" && how !== "dropped" && how !== "done" && how !== "planned") continue;
    out[how]++;
    out.total++;
    if (e.created_by === "claude") {
      out.claudeTotal++;
      if (how === "dropped") out.claudeDropped++;
    }
  }
  out.dropShare = out.claudeTotal ? out.claudeDropped / out.claudeTotal : null;
  return out;
}
