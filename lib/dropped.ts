// Dropped tasks: the list behind "Dropped" on the Tasks page and "Restore", which puts a task
// back to the open status it had before the drop. Nothing is ever deleted.
import { changeTask, getDb, OPEN_STATUSES, type Task, type TaskStatus } from "./db.ts";

export type DroppedTask = Task & {
  /** When it was dropped: the newest "moved to dropped" line of its history, else its last change. */
  dropped_at: string;
};

const LAST_DROP = `SELECT MAX(e.ts) FROM task_events e WHERE e.task_id = t.id AND e.kind = 'status' AND e.new_value = 'dropped'`;

/** Dropped tasks, most recently dropped first. */
export function listDropped(opts: { project?: string; limit?: number } = {}): DroppedTask[] {
  const where = ["t.status = 'dropped'"];
  const args: (string | number)[] = [];
  if (opts.project) {
    where.push("t.project = ?");
    args.push(opts.project);
  }
  const rows = getDb()
    .prepare(
      `SELECT t.*, COALESCE((${LAST_DROP}), t.updated_at) AS dropped_at FROM tasks t
       WHERE ${where.join(" AND ")} ORDER BY dropped_at DESC, t.id DESC LIMIT ?`,
    )
    .all(...args, Math.max(1, Math.min(opts.limit ?? 200, 1000)));
  return rows.map((r) => ({ ...(r as object) }) as DroppedTask);
}

export function countDropped(project?: string): number {
  const db = getDb();
  const row = project
    ? db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE status = 'dropped' AND project = ?").get(project)
    : db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE status = 'dropped'").get();
  return Number((row as { n: number }).n);
}

/**
 * What a dropped task was before: the status the newest drop in its history came from (to do
 * when the history does not say, or names a status that is not open), and who it waited on, which
 * leaving "waiting" cleared in the same change.
 */
export function beforeDrop(taskId: number): { status: TaskStatus; waiting_on: string | null } {
  const db = getDb();
  const drop = db
    .prepare("SELECT ts, old_value FROM task_events WHERE task_id = ? AND kind = 'status' AND new_value = 'dropped' ORDER BY ts DESC, id DESC LIMIT 1")
    .get(taskId) as { ts: string; old_value: string | null } | undefined;
  const status = OPEN_STATUSES.find((s) => s === drop?.old_value) ?? "todo";
  if (!drop || status !== "waiting") return { status, waiting_on: null };
  const who = db
    .prepare("SELECT old_value FROM task_events WHERE task_id = ? AND kind = 'waiting_on' AND ts = ? AND new_value IS NULL ORDER BY id DESC LIMIT 1")
    .get(taskId, drop.ts) as { old_value: string | null } | undefined;
  // Waiting on nobody is no state to come back to.
  return who?.old_value ? { status, waiting_on: who.old_value } : { status: "todo", waiting_on: null };
}

/** Ids per query in `beforeDropMany`: the most `listDropped` returns, well under any bind limit. */
const BATCH = 1000;

/**
 * `beforeDrop` for many tasks at once (the "Restore to …" labels of the Dropped list): two queries
 * per 1,000 ids instead of two per row. Every id asked for is in the answer; one without a usable
 * history says to do, as `beforeDrop` does.
 */
export function beforeDropMany(taskIds: number[]): Map<number, { status: TaskStatus; waiting_on: string | null }> {
  const db = getDb();
  const out = new Map<number, { status: TaskStatus; waiting_on: string | null }>();
  const ids = [...new Set(taskIds)];
  for (let i = 0; i < ids.length; i += BATCH) {
    const chunk = ids.slice(i, i + BATCH);
    const marks = chunk.map(() => "?").join(",");
    // The newest drop of each task; of two in the same instant, the later row.
    const drops = db
      .prepare(
        `SELECT task_id, ts, old_value FROM (
           SELECT task_id, ts, old_value, ROW_NUMBER() OVER (PARTITION BY task_id ORDER BY ts DESC, id DESC) AS rn
           FROM task_events WHERE kind = 'status' AND new_value = 'dropped' AND task_id IN (${marks})
         ) d WHERE rn = 1`,
      )
      .all(...chunk) as { task_id: number; ts: string; old_value: string | null }[];
    const dropOf = new Map(drops.map((d) => [d.task_id, d]));
    const waiting = drops.filter((d) => d.old_value === "waiting").map((d) => d.task_id);
    // Who each waiting one waited on: the name that the drop itself cleared (same timestamp).
    const who = new Map<number, string | null>();
    if (waiting.length) {
      const cleared = db
        .prepare(
          `SELECT task_id, ts, old_value FROM task_events
           WHERE kind = 'waiting_on' AND new_value IS NULL AND task_id IN (${waiting.map(() => "?").join(",")}) ORDER BY id DESC`,
        )
        .all(...waiting) as { task_id: number; ts: string; old_value: string | null }[];
      for (const e of cleared) if (!who.has(e.task_id) && e.ts === dropOf.get(e.task_id)!.ts) who.set(e.task_id, e.old_value);
    }
    for (const id of chunk) {
      const status = OPEN_STATUSES.find((s) => s === dropOf.get(id)?.old_value) ?? "todo";
      const name = status === "waiting" ? who.get(id) : null;
      // Waiting on nobody is no state to come back to.
      out.set(id, status !== "waiting" ? { status, waiting_on: null } : name ? { status, waiting_on: name } : { status: "todo", waiting_on: null });
    }
  }
  return out;
}

/**
 * Restore a dropped task: back to its previous open status, in one transaction with the read. A
 * task that is not dropped (restored in another window meanwhile) is left as it is. Returns the
 * task as it is afterwards, or null when there is no such task.
 */
export function restoreDropped(id: number): Task | null {
  if (!Number.isInteger(id) || id <= 0) return null;
  return changeTask(id, (task) => {
    if (task.status !== "dropped") return null;
    const before = beforeDrop(id);
    return { status: before.status, reviewed: 1, ...(before.waiting_on ? { waiting_on: before.waiting_on } : {}) };
  });
}
