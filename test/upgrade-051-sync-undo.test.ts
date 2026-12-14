// Upgrading from 0.5.1: one open of a 0.5.1 database with this code adds what "undo the last sync"
// needs (tasks.sync_id, context_items.sync_id and hidden_at, task_events.sync_id, and
// sync_runs.begun_at / finished_at / undone_at) and loses nothing; opening again changes nothing;
// it does not matter which of the new columns a database already has; and the sync runs recorded
// before the upgrade have no link, so nothing is offered for them.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { tempCockpit } from "./helpers.ts";

const { dir } = tempCockpit();

// The schema exactly as 0.5.1 created it (lib/db.ts at the v0.5.1 tag), at user_version 1.
const SCHEMA_051 = `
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
  created_at TEXT NOT NULL,
  url TEXT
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
  summary TEXT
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
  new_value TEXT
);
CREATE INDEX IF NOT EXISTS task_events_task ON task_events(task_id, id);
CREATE INDEX IF NOT EXISTS task_events_ts ON task_events(ts);
CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_task ON sessions(task_id, updated_at);
PRAGMA user_version = 1;`;

const T = (day: number, hour = 9) => `2026-12-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00.000Z`;

/** A 0.5.1 database with rows in every table. `pre` runs on it before this code opens it. */
function make051(name: string, pre: string[] = []): string {
  const file = path.join(dir, name);
  const raw = new DatabaseSync(file);
  raw.exec(SCHEMA_051);
  const project = raw.prepare("INSERT INTO projects (slug, name, status, summary, left_off, next_step, folder, updated_at, last_activity, color, former_names) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  project.run("website", "Website relaunch", "active", "The new site", "Hero copy is in review", "Ship the pricing page", "~/projects/website", T(1), T(10), "teal", '["Web"]');
  project.run("hiring", "Hiring", "paused", null, null, null, null, T(2), null, "amber", null);
  const task = raw.prepare("INSERT INTO tasks (title, notes, project, status, priority, due, waiting_on, source, source_ref, created_by, reviewed, created_at, updated_at, done_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  task.run("Ship the pricing page", "first line\nsecond line", "website", "doing", 1, "2026-12-14", null, "session website", "session-1", "claude", 1, T(3), T(9), null);
  task.run("Final hero copy", null, "website", "waiting", 2, "2026-12-15", "Chloe Martin", "meeting Hero copy review", "meeting-7", "claude", 0, T(12, 7), T(12, 7), null);
  task.run("Book the room", "[done 2026-12-12 by Claude] calendar invite sent", null, "done", 3, null, null, null, null, "me", 1, T(5), T(12, 7), T(12, 7));
  task.run("Old idea", "[dropped 2026-12-07]", "hiring", "dropped", 2, null, null, null, null, "claude", 1, T(2), T(7), null);
  const event = raw.prepare("INSERT INTO task_events (task_id, ts, actor, kind, old_value, new_value) VALUES (?, ?, ?, ?, ?, ?)");
  event.run(1, T(3), "claude", "created", null, "todo");
  event.run(1, T(9), "me", "status", "todo", "doing");
  event.run(2, T(12, 7), "sync", "created", null, "waiting");
  event.run(3, T(5), "me", "created", null, "todo");
  event.run(3, T(12, 7), "sync", "status", "todo", "done");
  event.run(4, T(2), "claude", "created", null, "todo");
  event.run(4, T(7), "me", "triage", null, "dropped");
  const item = raw.prepare("INSERT INTO context_items (ts, project, kind, title, body, people, source_ref, created_at, url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  item.run(T(8), "website", "meeting", "Hero copy review", "- Two options on the table", "Chloe Martin", "meeting-7", T(12, 7), "https://notes.example.com/m/7");
  item.run(T(9), "website", "session", "Pricing page layout", null, null, "session-1", T(12, 7), null);
  item.run(T(9, 15), null, "slack", "Question about the launch date", "Is it still the 20th?", "Ben Carter", "https://chat.example.com/archives/C1/p1", T(9, 15), null);
  raw.prepare("INSERT INTO entities (kind, slug, name, aliases, notes, created_at, updated_at) VALUES ('person', 'chloe-martin', 'Chloe Martin', 'Chloe', 'Design', ?, ?)").run(T(1), T(8));
  raw.prepare("INSERT INTO entities (kind, slug, name, aliases, notes, created_at, updated_at) VALUES ('topic', 'launch', 'Launch', NULL, NULL, ?, ?)").run(T(1), T(1));
  raw.exec("INSERT INTO context_entities (context_id, entity_id) VALUES (1, 1), (3, 2); INSERT INTO context_projects (context_id, project) VALUES (3, 'website')");
  raw.prepare(`INSERT INTO events (date, start, "end", title, attendees, location, source_ref) VALUES ('2026-12-13', '11:00', '11:30', 'Hero copy review', 'Chloe Martin, Ben Carter', NULL, 'cal-1')`).run();
  raw.prepare("INSERT INTO briefs (date, markdown, created_at) VALUES ('2026-12-13', '**Today** is about the launch.', ?)").run(T(12, 7));
  const run = raw.prepare("INSERT INTO sync_runs (started_at, window_start, window_end, summary) VALUES (?, ?, ?, ?)");
  run.run(T(11, 7), T(10, 7), T(11, 7), "1 context item");
  run.run(T(12, 7), T(11, 7), T(12, 7), "2 context items, 1 task created, 1 closed");
  raw.prepare("INSERT INTO sessions (id, project, cwd, branch, dirty_files, unpushed, last_message, turns, started_at, updated_at, task_id) VALUES ('session-1', 'website', '~/projects/website', 'feat/pricing', 2, 1, 'Layout done, copy next.', 12, ?, ?, 1)").run(T(9), T(9, 10));
  raw.prepare("INSERT INTO app_state (key, value, updated_at) VALUES ('context_rev', '4', ?)").run(T(9));
  for (const sql of pre) raw.exec(sql);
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

const TABLES = ["projects", "tasks", "task_events", "context_items", "events", "briefs", "entities", "context_entities", "context_projects", "sync_runs", "sessions", "app_state"];
const NEW_COLUMNS: Record<string, string[]> = {
  tasks: ["sync_id"],
  task_events: ["sync_id"],
  context_items: ["sync_id", "hidden_at"],
  sync_runs: ["begun_at", "finished_at", "undone_at"],
};
const NEW_INDEXES = ["tasks_sync", "ctx_sync", "task_events_sync"];
/** Columns added later still by other features (recurring tasks): left out of the comparison. */
const LATER_COLUMNS: Record<string, string[]> = { tasks: ["recurrence", "recurs_from"] };

const columns = (raw: DatabaseSync, table: string) => (raw.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
/** Every row of every table, limited to the columns 0.5.1 had. */
function rows051(raw: DatabaseSync) {
  const out: Record<string, unknown[]> = {};
  for (const table of TABLES) {
    const cols = columns(raw, table).filter((c) => !NEW_COLUMNS[table]?.includes(c) && !LATER_COLUMNS[table]?.includes(c));
    out[table] = raw.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(", ")} FROM ${table} ORDER BY 1, 2`).all().map((r) => ({ ...(r as object) }));
  }
  return out;
}
/** The whole database as text: schema and every row, to compare two opens. */
function dump(raw: DatabaseSync) {
  const schema = raw.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
  return JSON.stringify({ schema, data: TABLES.map((table) => [table, raw.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all()]) });
}

const before = (() => {
  const raw = new DatabaseSync(make051("reference.db"));
  const out = rows051(raw);
  raw.close();
  return out;
})();

test("one open of a 0.5.1 database adds the link columns and loses nothing", () => {
  const raw = open(make051("upgrade.db"));
  assert.deepEqual(rows051(raw), before);
  for (const table of TABLES) assert.ok(before[table].length > 0, `${table} has rows in the fixture`);
  // The new columns are there once, empty: nothing from before the upgrade is linked or hidden.
  for (const [table, added] of Object.entries(NEW_COLUMNS))
    for (const column of added) {
      assert.equal(columns(raw, table).filter((c) => c === column).length, 1, `${table}.${column}`);
      assert.equal(Number((raw.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE ${column} IS NOT NULL`).get() as { c: number }).c), 0, `${table}.${column} is empty`);
    }
  for (const index of NEW_INDEXES) assert.ok(raw.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = ?").get(index), index);
});

test("sync runs from before the upgrade stay the last sync, and cannot be undone", () => {
  open(path.join(dir, "upgrade.db"));
  const last = db.getLastSync()!;
  assert.equal(last.summary, "2 context items, 1 task created, 1 closed");
  assert.equal(db.getLastSyncRun()!.id, last.id);
  assert.equal(last.begun_at, null);
  // Nothing is offered, and asking anyway changes nothing.
  assert.equal(db.syncUndoPreview(), null);
  assert.equal(db.undoSync(last.id), null);
  assert.equal(db.redoSync(last.id), null);
  assert.deepEqual(rows051(db.getDb()), before);
  // Its card still shows what it did, found by time as in 0.5.1.
  const activity = db.getSyncActivity(last)!;
  assert.deepEqual(activity.created.map((t) => t.title), ["Final hero copy"]);
  assert.deepEqual(activity.closed.map((t) => [t.title, t.evidence]), [["Book the room", "calendar invite sent"]]);
  assert.equal(activity.contextCount, 2);
  // Every old context item is visible.
  assert.equal(db.listContext().length, 3);
});

test("the upgraded database takes a linked run, its undo and its redo", () => {
  open(path.join(dir, "upgrade.db"));
  const run = db.beginSync();
  const created = db.createTask({ title: "Send the launch note", project: "website", actor: "sync", sync_id: run.id }).task;
  db.updateTask(1, { status: "done" }, { actor: "sync", syncId: run.id });
  db.pushContext({ kind: "session", title: "Launch note drafted", project: "website", source_ref: "session-9", sync_id: run.id });
  // An old item the run updates in place stays an old item.
  db.pushContext({ kind: "meeting", title: "Hero copy review", source_ref: "meeting-7", body: "- Option B chosen", sync_id: run.id });
  db.recordSync({ summary: "after the upgrade", sync_id: run.id });
  assert.deepEqual(db.syncUndoPreview(), { id: run.id, drops: 1, reopens: 1, hides: 1, kept: 0, others: 0 });
  assert.deepEqual(db.undoSync(run.id), { drops: 1, reopens: 1, hides: 1, kept: 0, others: 0 });
  assert.equal(db.getTask(created.id)!.status, "dropped");
  assert.equal(db.getTask(1)!.status, "doing");
  assert.equal(db.listContext().length, 3);
  assert.equal(db.getLastSync()!.summary, "2 context items, 1 task created, 1 closed");
  assert.deepEqual(db.redoSync(run.id), { tasks: 2, context: 1, stayed: 0 });
  assert.equal(db.getTask(1)!.status, "done");
  assert.equal(db.listContext().length, 4);
  assert.match(db.changeStamp(), /\|/);
});

test("opening again changes nothing", () => {
  const file = make051("twice.db");
  const first = dump(open(file));
  const second = dump(open(file));
  assert.equal(second, first);
  // Also on a connection that is reused (dev hot reload runs the schema and the migrations again).
  db.getDb();
  assert.equal(dump(db.getDb()), first);
});

test("whichever of the new columns a database already has, the open ends in the same place", () => {
  const steps = Object.entries(NEW_COLUMNS).flatMap(([table, added]) =>
    added.map((column) => `ALTER TABLE ${table} ADD COLUMN ${column} ${column === "sync_id" ? "INTEGER" : "TEXT"}`),
  );
  /** What must not differ: every table's columns (in any order), the indexes and all the data. */
  const shape = (raw: DatabaseSync) =>
    JSON.stringify([
      TABLES.map((table) => [table, [...columns(raw, table)].sort(), raw.prepare(`SELECT ${[...columns(raw, table)].sort().map((c) => `"${c}"`).join(", ")} FROM ${table} ORDER BY 1, 2`).all()]),
      raw.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' ORDER BY name").all(),
    ]);
  const expected = shape(open(make051("none.db")));
  let n = 0;
  // Each column alone, all but one, and all of them in both directions (a copy another build has opened before).
  const cases = [...steps.map((s) => [s]), ...steps.map((s) => steps.filter((x) => x !== s)), steps, [...steps].reverse()];
  for (const pre of cases) {
    const raw = open(make051(`pre-${n++}.db`, pre));
    assert.equal(shape(raw), expected, `already there: ${pre.join("; ")}`);
    assert.deepEqual(rows051(raw), before, `rows after: ${pre.join("; ")}`);
  }
  assert.equal(n, 16);
});

test.after(() => {
  const g = globalThis as unknown as { __cockpitDb?: DatabaseSync };
  g.__cockpitDb?.close();
  delete g.__cockpitDb;
  fs.rmSync(dir, { recursive: true, force: true });
});
