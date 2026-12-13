// Upgrading from 0.4.0: one open of a 0.4.0 database with this code applies every migration
// added since (projects.former_names, task history, sessions.task_id, context_items.url) and
// loses nothing; opening again changes nothing; and it does not matter which of the new columns
// a database already has (a copy that another build has opened before).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { tempCockpit } from "./helpers.ts";

const { dir } = tempCockpit();

// The schema exactly as 0.4.0 created it (lib/db.ts at the v0.4.0 tag), at user_version 1.
const SCHEMA_040 = `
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
  color TEXT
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
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_project ON sessions(project, updated_at);
CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
PRAGMA user_version = 1;`;

const T = (day: number, hour = 9) => `2026-12-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00.000Z`;

/** A 0.4.0 database with rows in every table. `pre` runs on it before this code opens it. */
function make040(name: string, pre: string[] = []): string {
  const file = path.join(dir, name);
  const raw = new DatabaseSync(file);
  raw.exec(SCHEMA_040);
  const project = raw.prepare("INSERT INTO projects (slug, name, status, summary, left_off, next_step, folder, updated_at, last_activity, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  project.run("website", "Website relaunch", "active", "The new site", "Hero copy is in review", "Ship the pricing page", "~/projects/website", T(1), T(10), "teal");
  project.run("hiring", "Hiring", "paused", null, null, null, null, T(2), null, "amber");
  const task = raw.prepare("INSERT INTO tasks (title, notes, project, status, priority, due, waiting_on, source, source_ref, created_by, reviewed, created_at, updated_at, done_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  task.run("Ship the pricing page", "first line\nsecond line", "website", "doing", 1, "2026-12-14", null, "session website", "session-1", "claude", 1, T(3), T(9), null);
  task.run("Final hero copy", null, "website", "waiting", 2, "2026-12-15", "Chloe Martin", "meeting Hero copy review", "meeting-7", "claude", 0, T(4), T(4), null);
  task.run("Book the room", null, null, "done", 3, null, null, null, null, "me", 1, T(5), T(6), T(6));
  task.run("Old idea", "[dropped 2026-12-07]", "hiring", "dropped", 2, null, null, null, null, "claude", 1, T(2), T(7), null);
  const item = raw.prepare("INSERT INTO context_items (ts, project, kind, title, body, people, source_ref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  item.run(T(8), "website", "meeting", "Hero copy review", "- Two options on the table", "Chloe Martin", "meeting-7", T(8));
  item.run(T(9), "website", "session", "Pricing page layout", null, null, "session-1", T(9));
  item.run(T(9, 15), null, "slack", "Question about the launch date", "Is it still the 20th?", "Ben Carter", "https://chat.example.com/archives/C1/p1", T(9, 15));
  raw.prepare("INSERT INTO entities (kind, slug, name, aliases, notes, created_at, updated_at) VALUES ('person', 'chloe-martin', 'Chloe Martin', 'Chloe', 'Design', ?, ?)").run(T(1), T(8));
  raw.prepare("INSERT INTO entities (kind, slug, name, aliases, notes, created_at, updated_at) VALUES ('topic', 'launch', 'Launch', NULL, NULL, ?, ?)").run(T(1), T(1));
  raw.exec("INSERT INTO context_entities (context_id, entity_id) VALUES (1, 1), (3, 2); INSERT INTO context_projects (context_id, project) VALUES (3, 'website')");
  raw.prepare(`INSERT INTO events (date, start, "end", title, attendees, location, source_ref) VALUES ('2026-12-13', '11:00', '11:30', 'Hero copy review', 'Chloe, Ben', NULL, 'cal-1')`).run();
  raw.prepare("INSERT INTO briefs (date, markdown, created_at) VALUES ('2026-12-13', '**Today** is about the launch.', ?)").run(T(13, 7));
  raw.prepare("INSERT INTO sync_runs (started_at, window_start, window_end, summary) VALUES (?, ?, ?, '3 context items, 2 tasks')").run(T(13, 7), T(12, 7), T(13, 7));
  raw.prepare("INSERT INTO sessions (id, project, cwd, branch, dirty_files, unpushed, last_message, turns, started_at, updated_at) VALUES ('session-1', 'website', '~/projects/website', 'feat/pricing', 2, 1, 'Layout done, copy next.', 12, ?, ?)").run(T(9), T(9, 10));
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

const OLD_TABLES = ["projects", "tasks", "context_items", "events", "briefs", "entities", "context_entities", "context_projects", "sync_runs", "sessions", "app_state"];
const NEW_COLUMNS: Record<string, string> = { projects: "former_names", sessions: "task_id", context_items: "url" };
// Columns added after 0.5.0 (they have their own upgrade test, test/upgrade-051.test.ts): not part of the 0.4.0 rows.
const LATER_COLUMNS: Record<string, string[]> = { tasks: ["sync_id", "recurrence", "recurs_from"], context_items: ["sync_id", "hidden_at"], sync_runs: ["begun_at", "finished_at", "undone_at"] };

/** Every row of every 0.4.0 table, limited to the columns 0.4.0 had. */
function rows040(raw: DatabaseSync) {
  const out: Record<string, unknown[]> = {};
  for (const table of OLD_TABLES) {
    const cols = (raw.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name).filter((c) => c !== NEW_COLUMNS[table] && !LATER_COLUMNS[table]?.includes(c));
    out[table] = raw.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(", ")} FROM ${table} ORDER BY 1, 2`).all().map((r) => ({ ...(r as object) }));
  }
  return out;
}
const columns = (raw: DatabaseSync, table: string) => (raw.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
/** The whole database as text: schema and every row, to compare two opens. */
function dump(raw: DatabaseSync) {
  const schema = raw.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const data = [...OLD_TABLES, "task_events"].map((table) => [table, raw.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all()]);
  return JSON.stringify({ schema, data });
}

const before = (() => {
  const raw = new DatabaseSync(make040("reference.db"));
  const out = rows040(raw);
  raw.close();
  return out;
})();

test("one open of a 0.4.0 database applies every migration and loses nothing", () => {
  const raw = open(make040("upgrade.db"));
  // Every row of every table is as it was.
  assert.deepEqual(rows040(raw), before);
  for (const table of OLD_TABLES) assert.ok(before[table].length > 0, `${table} has rows in the fixture`);
  // The new columns are there once, empty.
  for (const [table, column] of Object.entries(NEW_COLUMNS)) {
    assert.equal(columns(raw, table).filter((c) => c === column).length, 1, `${table}.${column}`);
    assert.equal(Number((raw.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE ${column} IS NOT NULL`).get() as { c: number }).c), 0);
  }
  assert.ok(raw.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'sessions_task'").get());
  // Task history: one "created" line per task, from the task's own created_at and created_by.
  const events = raw.prepare("SELECT task_id, ts, actor, kind, old_value, new_value FROM task_events ORDER BY task_id").all().map((r) => ({ ...(r as object) }));
  assert.deepEqual(
    events,
    (before.tasks as { id: number; created_at: string; created_by: string }[]).map((t) => ({ task_id: t.id, ts: t.created_at, actor: t.created_by === "me" ? "me" : "claude", kind: "created", old_value: null, new_value: null })),
  );
  // Colours given by 0.4.0 are kept, not dealt again.
  assert.deepEqual(db.listProjects({ includeDone: true }).map((p) => [p.slug, p.color]).sort(), [["hiring", "amber"], ["website", "teal"]]);
});

test("the upgraded database works with what the migrations added", () => {
  open(path.join(dir, "upgrade.db"));
  // Task history on an old task, next to its "created" line.
  db.updateTask(1, { status: "done" });
  assert.deepEqual(db.listTaskEvents(1).map((e) => e.kind), ["status", "created"]);
  // A source link on an old item, a session linked to an old task, a rename that keeps the former name.
  const { item, updated } = db.pushContext({ kind: "meeting", title: "Hero copy review", source_ref: "meeting-7", url: "https://notes.example.com/m/7" });
  assert.equal(updated, true);
  assert.equal(item.url, "https://notes.example.com/m/7");
  assert.equal(item.body, "- Two options on the table");
  db.recordSessionTurn({ id: "session-2", project: "website", cwd: "~/projects/website", task_id: 2 });
  assert.deepEqual(db.listSessions({ task: 2 }).map((s) => s.id), ["session-2"]);
  assert.equal(db.listSessions({ project: "website" }).length, 2);
  db.updateProject("website", { name: "New site" });
  assert.deepEqual(db.formerProjectNames(db.getProject("website")!), ["Website relaunch"]);
  // The stamp the open app polls reads every table it covers.
  assert.match(db.changeStamp(), /\|/);
});

test("opening again changes nothing", () => {
  const file = make040("twice.db");
  const first = dump(open(file));
  const second = dump(open(file));
  assert.equal(second, first);
  // Also on a connection that is reused (dev hot reload runs the schema and the migrations again).
  db.getDb();
  assert.equal(dump(db.getDb()), first);
});

test("whichever of the new columns a database already has, the open ends in the same place", () => {
  const steps: Record<string, string> = {
    former_names: "ALTER TABLE projects ADD COLUMN former_names TEXT",
    task_id: "ALTER TABLE sessions ADD COLUMN task_id INTEGER",
    url: "ALTER TABLE context_items ADD COLUMN url TEXT",
    history: "CREATE TABLE task_events (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL, ts TEXT NOT NULL, actor TEXT NOT NULL, kind TEXT NOT NULL, old_value TEXT, new_value TEXT)",
  };
  const names = Object.keys(steps);
  /** What must not differ: every table's columns (in any order) and all the data. */
  const shape = (raw: DatabaseSync) =>
    JSON.stringify([...OLD_TABLES, "task_events"].map((table) => [table, [...columns(raw, table)].sort(), raw.prepare(`SELECT ${[...columns(raw, table)].sort().map((c) => `"${c}"`).join(", ")} FROM ${table} ORDER BY 1, 2`).all()]));
  const expected = shape(open(make040("none.db")));
  let n = 0;
  // Every subset of the four, applied in both directions, before this code opens the file.
  for (let mask = 1; mask < 1 << names.length; mask++) {
    const picked = names.filter((_, i) => mask & (1 << i));
    for (const order of [picked, [...picked].reverse()]) {
      const raw = open(make040(`pre-${n++}.db`, order.map((k) => steps[k])));
      assert.equal(shape(raw), expected, `already there: ${order.join(", ")}`);
      assert.deepEqual(rows040(raw), before, `rows after: ${order.join(", ")}`);
    }
  }
  assert.equal(n, 30);
});

test.after(() => {
  const g = globalThis as unknown as { __cockpitDb?: DatabaseSync };
  g.__cockpitDb?.close();
  delete g.__cockpitDb;
  fs.rmSync(dir, { recursive: true, force: true });
});
