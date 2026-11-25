// Data layer shared by the Next.js app, the MCP server and the scripts.
// Plain erasable TypeScript only (runs under Node's type stripping too).
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { cockpitHome, localDate } from "./config.ts";

export type TaskStatus = "todo" | "doing" | "waiting" | "done" | "dropped";
export const TASK_STATUSES: TaskStatus[] = ["todo", "doing", "waiting", "done", "dropped"];
export const OPEN_STATUSES: TaskStatus[] = ["todo", "doing", "waiting"];

export type Project = {
  slug: string;
  name: string;
  status: string; // active | paused | done | personal
  summary: string | null;
  left_off: string | null;
  next_step: string | null;
  folder: string | null;
  updated_at: string;
  last_activity: string | null;
};

export type Task = {
  id: number;
  title: string;
  notes: string | null;
  project: string | null;
  status: TaskStatus;
  priority: number; // 1 high, 2 normal, 3 low
  due: string | null; // YYYY-MM-DD
  waiting_on: string | null;
  source: string | null;
  source_ref: string | null;
  created_by: string; // claude | me
  reviewed: number; // 0 = new from Claude, not looked at yet
  created_at: string;
  updated_at: string;
  done_at: string | null;
};

export type ContextItem = {
  id: number;
  ts: string;
  project: string | null;
  kind: string; // session | meeting | slack | email | decision | note | commit
  title: string;
  body: string | null;
  people: string | null; // comma separated
  source_ref: string | null;
  created_at: string;
};

export type CalEvent = {
  id: number;
  date: string;
  start: string | null;
  end: string | null;
  title: string;
  attendees: string | null;
  location: string | null;
  source_ref: string | null;
};

export type Brief = { date: string; markdown: string; created_at: string };
export type SyncRun = { id: number; started_at: string; window_start: string | null; window_end: string; summary: string | null };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  summary TEXT,
  left_off TEXT,
  next_step TEXT,
  folder TEXT,
  updated_at TEXT NOT NULL,
  last_activity TEXT
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  notes TEXT,
  project TEXT,
  status TEXT NOT NULL DEFAULT 'todo',
  priority INTEGER NOT NULL DEFAULT 2,
  due TEXT,
  waiting_on TEXT,
  source TEXT,
  source_ref TEXT,
  created_by TEXT NOT NULL DEFAULT 'claude',
  reviewed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  done_at TEXT
);
CREATE INDEX IF NOT EXISTS tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS tasks_project ON tasks(project);
CREATE TABLE IF NOT EXISTS context_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  project TEXT,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  people TEXT,
  source_ref TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ctx_ts ON context_items(ts);
CREATE INDEX IF NOT EXISTS ctx_project ON context_items(project);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  start TEXT,
  "end" TEXT,
  title TEXT NOT NULL,
  attendees TEXT,
  location TEXT,
  source_ref TEXT
);
CREATE INDEX IF NOT EXISTS events_date ON events(date);
CREATE TABLE IF NOT EXISTS briefs (
  date TEXT PRIMARY KEY,
  markdown TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  window_start TEXT,
  window_end TEXT NOT NULL,
  summary TEXT
);
`;

const g = globalThis as unknown as { __cockpitDb?: DatabaseSync };

export function dbPath(): string {
  return process.env.COCKPIT_DB || path.join(cockpitHome(), "data", "cockpit.db");
}

export function getDb(): DatabaseSync {
  if (g.__cockpitDb) return g.__cockpitDb;
  const file = dbPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  g.__cockpitDb = db;
  return db;
}

const now = () => new Date().toISOString();
// node:sqlite rejects undefined; rows come back with a null prototype.
const n = <T>(v: T | undefined): T | null => (v === undefined ? null : v);
const plain = <T>(row: unknown): T => ({ ...(row as object) }) as T;
const plainAll = <T>(rows: unknown[]): T[] => rows.map((r) => plain<T>(r));

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// ---------- projects ----------

export function listProjects(opts: { includeDone?: boolean } = {}): (Project & { open_tasks: number })[] {
  const where = opts.includeDone ? "" : "WHERE p.status != 'done'";
  const rows = getDb()
    .prepare(
      `SELECT p.*, (SELECT COUNT(*) FROM tasks t WHERE t.project = p.slug AND t.status IN ('todo','doing','waiting')) AS open_tasks
       FROM projects p ${where}
       ORDER BY COALESCE(p.last_activity, p.updated_at) DESC`,
    )
    .all();
  return plainAll(rows);
}

export function getProject(slug: string): Project | null {
  const row = getDb().prepare("SELECT * FROM projects WHERE slug = ?").get(slug);
  return row ? plain<Project>(row) : null;
}

export function upsertProject(p: {
  slug: string;
  name?: string;
  status?: string;
  summary?: string;
  left_off?: string;
  next_step?: string;
  folder?: string;
  last_activity?: string;
}): Project {
  const db = getDb();
  const existing = getProject(p.slug);
  if (!existing) {
    db.prepare(
      `INSERT INTO projects (slug, name, status, summary, left_off, next_step, folder, updated_at, last_activity)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      p.slug,
      p.name || p.slug,
      p.status || "active",
      n(p.summary),
      n(p.left_off),
      n(p.next_step),
      n(p.folder),
      now(),
      n(p.last_activity),
    );
  } else {
    db.prepare(
      `UPDATE projects SET
         name = COALESCE(?, name), status = COALESCE(?, status), summary = COALESCE(?, summary),
         left_off = COALESCE(?, left_off), next_step = COALESCE(?, next_step), folder = COALESCE(?, folder),
         last_activity = CASE WHEN ? IS NOT NULL AND (last_activity IS NULL OR ? > last_activity) THEN ? ELSE last_activity END,
         updated_at = ?
       WHERE slug = ?`,
    ).run(
      n(p.name),
      n(p.status),
      n(p.summary),
      n(p.left_off),
      n(p.next_step),
      n(p.folder),
      n(p.last_activity),
      n(p.last_activity),
      n(p.last_activity),
      now(),
      p.slug,
    );
  }
  return getProject(p.slug)!;
}

function ensureProject(slug: string | null | undefined) {
  if (slug && !getProject(slug)) upsertProject({ slug, name: slug });
}

// ---------- tasks ----------

export function listTasks(
  opts: {
    status?: TaskStatus[];
    project?: string;
    newOnly?: boolean;
    dueBy?: string;
    doneSince?: string;
    limit?: number;
  } = {},
): Task[] {
  const where: string[] = [];
  const params: (string | number)[] = [];
  const statuses = opts.status && opts.status.length ? opts.status : OPEN_STATUSES;
  where.push(`status IN (${statuses.map(() => "?").join(",")})`);
  params.push(...statuses);
  if (opts.project) {
    where.push("project = ?");
    params.push(opts.project);
  }
  if (opts.newOnly) where.push("reviewed = 0");
  if (opts.dueBy) {
    where.push("due IS NOT NULL AND due <= ?");
    params.push(opts.dueBy);
  }
  if (opts.doneSince) {
    where.push("(status != 'done' OR done_at >= ?)");
    params.push(opts.doneSince);
  }
  const sql = `SELECT * FROM tasks WHERE ${where.join(" AND ")}
    ORDER BY CASE status WHEN 'doing' THEN 0 WHEN 'todo' THEN 1 WHEN 'waiting' THEN 2 ELSE 3 END,
             priority ASC, COALESCE(due, '9999') ASC, created_at DESC
    LIMIT ${Math.max(1, Math.min(opts.limit ?? 500, 2000))}`;
  return plainAll(getDb().prepare(sql).all(...params));
}

export function getTask(id: number): Task | null {
  const row = getDb().prepare("SELECT * FROM tasks WHERE id = ?").get(id);
  return row ? plain<Task>(row) : null;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Creates a task, or returns the existing open task with the same title in the same project. */
export function createTask(t: {
  title: string;
  notes?: string;
  project?: string;
  status?: TaskStatus;
  priority?: number;
  due?: string;
  waiting_on?: string;
  source?: string;
  source_ref?: string;
  created_by?: string;
}): { task: Task; duplicate: boolean } {
  const db = getDb();
  ensureProject(t.project);
  const open = db
    .prepare(
      `SELECT * FROM tasks WHERE status IN ('todo','doing','waiting') AND COALESCE(project,'') = COALESCE(?, '')`,
    )
    .all(n(t.project));
  const dup = open.find((r) => norm(String((r as { title: string }).title)) === norm(t.title));
  if (dup) return { task: plain<Task>(dup), duplicate: true };
  const createdBy = t.created_by || "claude";
  const ts = now();
  const res = db
    .prepare(
      `INSERT INTO tasks (title, notes, project, status, priority, due, waiting_on, source, source_ref, created_by, reviewed, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      t.title.trim(),
      n(t.notes),
      n(t.project),
      t.status || (t.waiting_on ? "waiting" : "todo"),
      t.priority ?? 2,
      n(t.due),
      n(t.waiting_on),
      n(t.source),
      n(t.source_ref),
      createdBy,
      createdBy === "claude" ? 0 : 1,
      ts,
      ts,
    );
  return { task: getTask(Number(res.lastInsertRowid))!, duplicate: false };
}

export function updateTask(
  id: number,
  patch: Partial<Pick<Task, "title" | "notes" | "project" | "status" | "priority" | "due" | "waiting_on" | "reviewed">>,
): Task | null {
  const current = getTask(id);
  if (!current) return null;
  if (patch.project) ensureProject(patch.project);
  const next = { ...current, ...patch };
  let doneAt = current.done_at;
  if (patch.status === "done" && current.status !== "done") doneAt = now();
  if (patch.status && patch.status !== "done") doneAt = null;
  getDb()
    .prepare(
      `UPDATE tasks SET title = ?, notes = ?, project = ?, status = ?, priority = ?, due = ?, waiting_on = ?,
         reviewed = ?, done_at = ?, updated_at = ? WHERE id = ?`,
    )
    .run(
      next.title,
      n(next.notes),
      n(next.project),
      next.status,
      next.priority,
      n(next.due),
      n(next.waiting_on),
      next.reviewed,
      n(doneAt),
      now(),
      id,
    );
  return getTask(id);
}

// ---------- context ----------

export function pushContext(c: {
  ts?: string;
  project?: string;
  kind: string;
  title: string;
  body?: string;
  people?: string[] | string;
  source_ref?: string;
}): { item: ContextItem; updated: boolean } {
  const db = getDb();
  ensureProject(c.project);
  const people = Array.isArray(c.people) ? c.people.join(", ") : n(c.people);
  const ts = c.ts || now();
  if (c.source_ref) {
    const existing = db
      .prepare("SELECT id FROM context_items WHERE kind = ? AND source_ref = ?")
      .get(c.kind, c.source_ref) as { id: number } | undefined;
    if (existing) {
      db.prepare(
        "UPDATE context_items SET ts = ?, project = ?, title = ?, body = ?, people = ? WHERE id = ?",
      ).run(ts, n(c.project), c.title, n(c.body), people, existing.id);
      if (c.project) upsertProject({ slug: c.project, last_activity: ts });
      return { item: plain<ContextItem>(db.prepare("SELECT * FROM context_items WHERE id = ?").get(existing.id)), updated: true };
    }
  }
  const res = db
    .prepare(
      `INSERT INTO context_items (ts, project, kind, title, body, people, source_ref, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(ts, n(c.project), c.kind, c.title, n(c.body), people, n(c.source_ref), now());
  if (c.project) upsertProject({ slug: c.project, last_activity: ts });
  const item = plain<ContextItem>(db.prepare("SELECT * FROM context_items WHERE id = ?").get(Number(res.lastInsertRowid)));
  return { item, updated: false };
}

export function listContext(opts: { project?: string; kind?: string; since?: string; q?: string; limit?: number } = {}): ContextItem[] {
  const where: string[] = ["1 = 1"];
  const params: string[] = [];
  if (opts.project) {
    where.push("project = ?");
    params.push(opts.project);
  }
  if (opts.kind) {
    where.push("kind = ?");
    params.push(opts.kind);
  }
  if (opts.since) {
    where.push("ts >= ?");
    params.push(opts.since);
  }
  if (opts.q) {
    for (const word of opts.q.split(/\s+/).filter(Boolean)) {
      where.push("(title LIKE ? OR body LIKE ? OR people LIKE ?)");
      const like = `%${word}%`;
      params.push(like, like, like);
    }
  }
  const limit = Math.max(1, Math.min(opts.limit ?? 100, 1000));
  return plainAll(
    getDb()
      .prepare(`SELECT * FROM context_items WHERE ${where.join(" AND ")} ORDER BY ts DESC LIMIT ${limit}`)
      .all(...params),
  );
}

// ---------- calendar ----------

export function setEvents(
  date: string,
  events: { start?: string; end?: string; title: string; attendees?: string[] | string; location?: string; source_ref?: string }[],
): CalEvent[] {
  const db = getDb();
  db.prepare("DELETE FROM events WHERE date = ?").run(date);
  const ins = db.prepare(
    `INSERT INTO events (date, start, "end", title, attendees, location, source_ref) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const e of events) {
    ins.run(
      date,
      n(e.start),
      n(e.end),
      e.title,
      Array.isArray(e.attendees) ? e.attendees.join(", ") : n(e.attendees),
      n(e.location),
      n(e.source_ref),
    );
  }
  return listEvents(date);
}

export function listEvents(date: string): CalEvent[] {
  return plainAll(getDb().prepare(`SELECT * FROM events WHERE date = ? ORDER BY COALESCE(start, '') ASC`).all(date));
}

// ---------- briefs & sync ----------

export function writeBrief(date: string, markdown: string): Brief {
  getDb()
    .prepare(
      `INSERT INTO briefs (date, markdown, created_at) VALUES (?, ?, ?)
       ON CONFLICT(date) DO UPDATE SET markdown = excluded.markdown, created_at = excluded.created_at`,
    )
    .run(date, markdown, now());
  return getBrief(date)!;
}

export function getBrief(date?: string): Brief | null {
  const row = date
    ? getDb().prepare("SELECT * FROM briefs WHERE date = ?").get(date)
    : getDb().prepare("SELECT * FROM briefs ORDER BY date DESC LIMIT 1").get();
  return row ? plain<Brief>(row) : null;
}

export function recordSync(r: { window_start?: string; window_end?: string; summary?: string }): SyncRun {
  const res = getDb()
    .prepare("INSERT INTO sync_runs (started_at, window_start, window_end, summary) VALUES (?, ?, ?, ?)")
    .run(now(), n(r.window_start), r.window_end || now(), n(r.summary));
  return plain<SyncRun>(getDb().prepare("SELECT * FROM sync_runs WHERE id = ?").get(Number(res.lastInsertRowid)));
}

export function getLastSync(): SyncRun | null {
  const row = getDb().prepare("SELECT * FROM sync_runs ORDER BY window_end DESC LIMIT 1").get();
  return row ? plain<SyncRun>(row) : null;
}

// ---------- today ----------

export function getToday(date: string = localDate()) {
  const open = listTasks();
  const dueToday = open.filter((t) => t.due && t.due <= date && t.status !== "waiting");
  const doing = open.filter((t) => t.status === "doing" && !(t.due && t.due <= date));
  const fresh = open.filter((t) => t.reviewed === 0);
  const waiting = open.filter((t) => t.status === "waiting");
  const upNext = open.filter((t) => t.status === "todo" && !(t.due && t.due <= date)).slice(0, 8);
  const since = new Date(Date.now() - 36 * 3600 * 1000).toISOString();
  return {
    date,
    brief: getBrief(date) || getBrief(),
    events: listEvents(date),
    dueToday,
    doing,
    fresh,
    waiting,
    upNext,
    todoCount: open.filter((t) => t.status === "todo").length,
    projects: listProjects().slice(0, 12),
    recent: listContext({ since, limit: 30 }),
    lastSync: getLastSync(),
  };
}
