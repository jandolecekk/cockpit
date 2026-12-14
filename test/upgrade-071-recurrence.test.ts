// Upgrading to 0.8.0 (recurring tasks): one open of a 0.7.1 database with this code adds
// tasks.recurrence and tasks.recurs_from and loses nothing; existing tasks repeat nothing; opening
// again changes nothing; and a task given a rule after the upgrade repeats.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { tempCockpit } from "./helpers.ts";

const { dir } = tempCockpit();

// The schema exactly as 0.7.1 created it (lib/db.ts at the v0.7.1 tag), at user_version 1.
const SCHEMA_071 = `
CREATE TABLE IF NOT EXISTS projects (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  summary TEXT,
  left_off TEXT,
  next_step TEXT,
  folder TEXT,
  updated_at TEXT NOT NULL,
  last_activity TEXT,
  color TEXT,
  former_names TEXT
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
  done_at TEXT,
  sync_id INTEGER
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
  created_at TEXT NOT NULL,
  url TEXT,
  sync_id INTEGER,
  hidden_at TEXT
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
CREATE TABLE IF NOT EXISTS entities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  aliases TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(kind, slug)
);
CREATE TABLE IF NOT EXISTS context_entities (
  context_id INTEGER NOT NULL,
  entity_id INTEGER NOT NULL,
  PRIMARY KEY (context_id, entity_id)
);
CREATE INDEX IF NOT EXISTS ce_entity ON context_entities(entity_id);
CREATE TABLE IF NOT EXISTS context_projects (
  context_id INTEGER NOT NULL,
  project TEXT NOT NULL,
  PRIMARY KEY (context_id, project)
);
CREATE TABLE IF NOT EXISTS sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  window_start TEXT,
  window_end TEXT NOT NULL,
  summary TEXT,
  begun_at TEXT,
  finished_at TEXT,
  undone_at TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  project TEXT,
  cwd TEXT NOT NULL,
  branch TEXT,
  dirty_files INTEGER,
  unpushed INTEGER,
  last_message TEXT,
  turns INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  task_id INTEGER
);
CREATE INDEX IF NOT EXISTS sessions_project ON sessions(project, updated_at);
CREATE TABLE IF NOT EXISTS task_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL,
  ts TEXT NOT NULL,
  actor TEXT NOT NULL,
  kind TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  sync_id INTEGER
);
CREATE INDEX IF NOT EXISTS task_events_task ON task_events(task_id, id);
CREATE INDEX IF NOT EXISTS task_events_ts ON task_events(ts);
CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tasks_sync ON tasks(sync_id);
CREATE INDEX IF NOT EXISTS ctx_sync ON context_items(sync_id);
CREATE INDEX IF NOT EXISTS task_events_sync ON task_events(sync_id);
CREATE INDEX IF NOT EXISTS sessions_task ON sessions(task_id, updated_at);
PRAGMA user_version = 1;`;

const T = (day: number, hour = 9) => `2026-12-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00.000Z`;

/** A 0.7.1 database with a few tasks and their history. */
function make071(name: string): string {
  const file = path.join(dir, name);
  const raw = new DatabaseSync(file);
  raw.exec(SCHEMA_071);
  raw.prepare("INSERT INTO projects (slug, name, status, updated_at, color) VALUES ('website', 'Website relaunch', 'active', ?, 'teal')").run(T(1));
  const task = raw.prepare(
    "INSERT INTO tasks (title, notes, project, status, priority, due, waiting_on, source, source_ref, created_by, reviewed, created_at, updated_at, done_at, sync_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  task.run("Ship the pricing page", "first line", "website", "doing", 1, "2026-12-14", null, "session website", "session-1", "claude", 1, T(3), T(9), null, null);
  task.run("Book the room", null, null, "done", 3, null, null, null, null, "me", 1, T(5), T(12), T(12), null);
  const event = raw.prepare("INSERT INTO task_events (task_id, ts, actor, kind, old_value, new_value, sync_id) VALUES (?, ?, ?, ?, ?, ?, NULL)");
  event.run(1, T(3), "claude", "created", null, "todo");
  event.run(1, T(9), "me", "status", "todo", "doing");
  event.run(2, T(5), "me", "created", null, "todo");
  event.run(2, T(12), "me", "status", "todo", "done");
  raw.close();
  return file;
}

const db = await import("../lib/db.ts");

/** Point this process at another database file, as a fresh start of the app would. */
function open(file: string) {
  const g = globalThis as unknown as { __cockpitDb?: DatabaseSync };
  g.__cockpitDb?.close();
  delete g.__cockpitDb;
  process.env.COCKPIT_DB = file;
  return db.getDb();
}

const columns = (raw: DatabaseSync, table: string) => (raw.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
const dump = (raw: DatabaseSync) =>
  JSON.stringify({
    schema: raw.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all(),
    tasks: raw.prepare("SELECT * FROM tasks ORDER BY id").all(),
    events: raw.prepare("SELECT * FROM task_events ORDER BY id").all(),
  });

test("one open adds the two columns and its index, and keeps every task and history line", () => {
  const file = make071("upgrade.db");
  const before = new DatabaseSync(file);
  assert.ok(!columns(before, "tasks").includes("recurrence"));
  const tasks = before.prepare("SELECT * FROM tasks ORDER BY id").all().map((r) => ({ ...(r as object) }));
  const events = before.prepare("SELECT * FROM task_events ORDER BY id").all().map((r) => ({ ...(r as object) }));
  before.close();

  const raw = open(file);
  assert.ok(columns(raw, "tasks").includes("recurrence"));
  assert.ok(columns(raw, "tasks").includes("recurs_from"));
  assert.ok(raw.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'tasks_recurs_from'").get());
  const after = raw.prepare("SELECT * FROM tasks ORDER BY id").all().map((r) => ({ ...(r as object) }) as Record<string, unknown>);
  assert.deepEqual(
    after.map(({ recurrence, recurs_from, ...rest }) => (assert.equal(recurrence, null), assert.equal(recurs_from, null), rest)),
    tasks,
  );
  assert.deepEqual(raw.prepare("SELECT * FROM task_events ORDER BY id").all().map((r) => ({ ...(r as object) })), events);

  // A second open changes nothing.
  const first = dump(raw);
  assert.equal(dump(open(file)), first);
});

test("old tasks repeat nothing; a rule given after the upgrade works", () => {
  open(make071("use.db"));
  db.updateTask(1, { status: "done" });
  assert.equal(db.getDb().prepare("SELECT COUNT(*) AS c FROM tasks").get()!.c, 2);
  db.updateTask(1, { status: "doing" });
  db.updateTask(1, { recurrence: "weekly" });
  db.updateTask(1, { status: "done" });
  const next = db.getDb().prepare("SELECT * FROM tasks WHERE recurs_from = 1").get() as { title: string; recurrence: string; status: string } | undefined;
  assert.equal(next?.title, "Ship the pricing page");
  assert.equal(next?.recurrence, "weekly");
  assert.equal(next?.status, "todo");
  // Reopening the old "done" task (no rule, nothing spawned) leaves everything else alone.
  db.updateTask(2, { status: "todo" });
  assert.equal(db.getDb().prepare("SELECT COUNT(*) AS c FROM tasks").get()!.c, 3);
});
