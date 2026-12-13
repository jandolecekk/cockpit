// Upgrading from 0.5.1: the first open with this code adds the full-text index (lib/search.ts)
// and indexes every row already there, loses nothing, and changes nothing when opened again.
// A build that could not finish leaves nothing behind, and several processes may open at once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { REPO, tempCockpit } from "./helpers.ts";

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
`;

const T = (day: number, hour = 9) => `2026-12-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00.000Z`;

/** A 0.5.1 database with rows in every table the index reads; `bulk` adds that many more context items. */
function make051(name: string, bulk = 0): string {
  const file = path.join(dir, name);
  const raw = new DatabaseSync(file);
  raw.exec("PRAGMA journal_mode = WAL;");
  raw.exec(SCHEMA_051);
  raw.exec("PRAGMA user_version = 1;");
  raw.prepare("INSERT INTO projects (slug, name, status, summary, left_off, next_step, folder, updated_at, last_activity, color, former_names) VALUES ('website', 'Website relaunch', 'active', 'New marketing site', 'Čeká se na fotografie', 'Book the studio', NULL, ?, ?, 'teal', NULL)").run(T(1), T(9));
  raw.prepare("INSERT INTO projects (slug, name, status, updated_at, color) VALUES ('hiring', 'Hiring', 'done', ?, 'amber')").run(T(2));
  const task = raw.prepare("INSERT INTO tasks (title, notes, project, status, priority, due, waiting_on, source, source_ref, created_by, reviewed, created_at, updated_at, done_at) VALUES (?, ?, ?, ?, 2, NULL, ?, NULL, NULL, ?, 1, ?, ?, ?)");
  task.run("Připravit schůzku s agenturou", "Rozpočet, termíny", "website", "todo", null, "me", T(3), T(3), null);
  task.run("Send hero copy", null, "website", "waiting", "Mira Lindqvist", "claude", T(4), T(5), null);
  task.run("Old idea about a schůzka", null, null, "dropped", null, "claude", T(4), T(6), null);
  task.run("Book the venue", "done long ago", null, "done", null, "me", T(1), T(2), T(2));
  raw.exec("INSERT INTO task_events (task_id, ts, actor, kind) SELECT id, created_at, CASE WHEN created_by = 'me' THEN 'me' ELSE 'claude' END, 'created' FROM tasks");
  const ctx = raw.prepare("INSERT INTO context_items (ts, project, kind, title, body, people, source_ref, created_at, url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  ctx.run(T(5), "website", "meeting", "Schůzka o cenách", "Dohodli jsme nový ceník.", "Mira Lindqvist, Tomas Berg", "meeting-1", T(5), "https://notes.example.com/m/1");
  ctx.run(T(6), null, "note", "Weekly notes", null, null, null, T(6), null);
  ctx.run(T(7), "website", "session", "Hero layout", "Layout done, copy next.", null, "session-1", T(7), null);
  for (let i = 0; i < bulk; i++) ctx.run(T((i % 9) + 1, i % 24), null, "note", `Bulk ${i}`, `filler text number ${i} with a žirafa`, null, `bulk-${i}`, T(1), null);
  const ent = raw.prepare("INSERT INTO entities (kind, slug, name, aliases, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
  ent.run("person", "mira-lindqvist", "Mira Lindqvist", "Mirka", "Agency lead", T(5), T(5));
  ent.run("person", "tomas-berg", "Tomáš Berg", null, null, T(5), T(5));
  ent.run("topic", "pricing", "Pricing", null, null, T(5), T(5));
  raw.exec("INSERT INTO context_entities (context_id, entity_id) VALUES (1, 1), (1, 2), (1, 3)");
  raw.exec("INSERT INTO context_projects (context_id, project) VALUES (2, 'website')");
  raw.prepare("INSERT INTO events (date, start, \"end\", title, attendees) VALUES ('2026-12-10', '10:00', '11:00', 'Agency call', 'Mira Lindqvist')").run();
  raw.prepare("INSERT INTO briefs (date, markdown, created_at) VALUES ('2026-12-09', 'Start with the hero copy.', ?)").run(T(9, 7));
  raw.prepare("INSERT INTO sync_runs (started_at, window_start, window_end, summary) VALUES (?, ?, ?, 'ok')").run(T(9, 7), T(8, 7), T(9, 7));
  raw.prepare("INSERT INTO sessions (id, project, cwd, turns, started_at, updated_at, task_id) VALUES ('session-1', 'website', '~/projects/website', 3, ?, ?, 2)").run(T(7), T(7, 10));
  raw.prepare("INSERT INTO app_state (key, value, updated_at) VALUES ('context_rev', '4', ?)").run(T(9));
  raw.close();
  return file;
}

const db = await import("../lib/db.ts");
const search = await import("../lib/search.ts");

function close() {
  const g = globalThis as unknown as { __cockpitDb?: DatabaseSync };
  g.__cockpitDb?.close();
  delete g.__cockpitDb;
}
/** Point this process at another database file, as a fresh start of the app would. */
function open(file: string) {
  close();
  process.env.COCKPIT_DB = file;
  return db.getDb();
}

/** Columns added after 0.5.1 by other features (undo the last sync, recurring tasks): plain nullable, null on every old row. */
const LATER = ["sync_id", "hidden_at", "begun_at", "finished_at", "undone_at", "recurrence", "recurs_from"];
const as051 = (row: unknown) => {
  const r = { ...(row as Record<string, unknown>) };
  for (const k of LATER) {
    if (k in r) assert.equal(r[k], null, `${k} is null on a row from 0.5.1`);
    delete r[k];
  }
  return r;
};
const TABLES = ["projects", "tasks", "task_events", "context_items", "events", "briefs", "entities", "context_entities", "context_projects", "sync_runs", "sessions", "app_state"];
/** Every row of every 0.5.1 table, as text. */
const rows = (raw: DatabaseSync) => JSON.stringify(TABLES.map((t) => [t, raw.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all().map(as051)]));
const objects = (raw: DatabaseSync) => JSON.stringify(raw.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all());
const ftsObjects = (raw: DatabaseSync) => raw.prepare("SELECT name FROM sqlite_master WHERE name LIKE '%_fts%' AND type IN ('table', 'trigger')").all().length;
function assertIndexed(raw: DatabaseSync) {
  for (const t of ["tasks_fts", "context_fts", "entities_fts"]) raw.exec(`INSERT INTO ${t}(${t}, rank) VALUES ('integrity-check', 1)`);
  for (const s of search.searchIndexStatus(raw)!) assert.ok(s.inStep, `${s.table}: ${s.indexed} indexed of ${s.rows}`);
  assert.equal(Number((raw.prepare("SELECT COUNT(*) AS n FROM projects_fts").get() as { n: number }).n), 2);
}

const reference = (() => {
  const raw = new DatabaseSync(make051("reference.db"));
  const out = { rows: rows(raw), objects: objects(raw) };
  raw.close();
  return out;
})();

test("one open of a 0.5.1 database indexes every row and loses none", () => {
  const raw = open(make051("upgrade.db"));
  assert.equal(rows(raw), reference.rows);
  assert.notEqual(objects(raw), reference.objects);
  assertIndexed(raw);
  // Rows written by 0.5.1 are found, with or without diacritics.
  assert.deepEqual(db.listContext({ q: "schuzka cenik" }).map((c) => c.title), ["Schůzka o cenách"]);
  assert.deepEqual(db.listContext({ q: "lindqvist" }).map((c) => c.title), ["Schůzka o cenách"]);
  const hits = db.searchAll("schuzku").map((h) => [h.type, h.title]);
  assert.deepEqual(hits, [["task", "Připravit schůzku s agenturou"]]);
  assert.deepEqual(db.searchAll("schuzka").filter((h) => h.type === "task"), [], "the dropped task stays out");
  assert.deepEqual(db.searchAll("tomas").map((h) => h.title), ["Tomáš Berg", "Schůzka o cenách"]);
  assert.deepEqual(db.searchAll("fotografie").map((h) => h.title), ["Website relaunch"]);
  assert.deepEqual(db.searchAll("mirka").map((h) => h.title), ["Mira Lindqvist"]);
});

test("the upgraded database keeps its index in step with new writes", () => {
  const raw = open(path.join(dir, "upgrade.db"));
  db.updateTask(1, { title: "Připravit workshop s agenturou" });
  db.pushContext({ kind: "meeting", title: "Porada o cenách", source_ref: "meeting-1" });
  db.mergeEntities(2, 1);
  assert.deepEqual(db.searchAll("schuzku"), []);
  assert.equal(db.searchAll("workshop").length, 1);
  assert.deepEqual(db.listContext({ q: "porada cenik" }).map((c) => c.id), [1]);
  assert.deepEqual(db.searchAll("tomas").filter((h) => h.type === "person").map((h) => h.title), ["Mira Lindqvist"]);
  assertIndexed(raw);
});

test("opening again changes nothing", () => {
  const file = make051("twice.db");
  const dump = (raw: DatabaseSync) => JSON.stringify([objects(raw), rows(raw), raw.prepare("SELECT COUNT(*) AS n FROM context_fts_data").get(), raw.prepare("SELECT * FROM projects_fts ORDER BY slug").all()]);
  const first = dump(open(file));
  assert.equal(dump(open(file)), first);
  // Also on a connection that is reused (dev hot reload runs the schema and the migrations again).
  db.getDb();
  assert.equal(dump(db.getDb()), first);
  assert.equal(rows(db.getDb()), reference.rows);
});

test("a build that cannot finish leaves nothing behind, and the next open does it", () => {
  const file = make051("interrupted.db", 500);
  // Another connection holds the write lock: the index cannot be built now.
  const holder = new DatabaseSync(file);
  holder.exec("BEGIN IMMEDIATE");
  const raw = new DatabaseSync(file);
  raw.exec("PRAGMA busy_timeout = 50");
  assert.throws(() => search.ensureSearchIndex(raw), /locked|busy/i);
  assert.equal(ftsObjects(raw), 0);
  holder.exec("ROLLBACK");
  // Cut off in the middle (the process dies before COMMIT): the half-built index is rolled back whole.
  raw.exec("BEGIN IMMEDIATE");
  raw.exec("CREATE VIRTUAL TABLE context_fts USING fts5(title, body, people, content='context_items', content_rowid='id')");
  raw.exec("INSERT INTO context_fts(context_fts) VALUES ('rebuild')");
  raw.close(); // closes without COMMIT, as a killed process would
  holder.close();
  const check = new DatabaseSync(file);
  assert.equal(ftsObjects(check), 0);
  check.close();
  const opened = open(file);
  assertIndexed(opened);
  assert.equal(db.listContext({ q: "zirafa", limit: 1000 }).length, 500);
  assert.equal(Number((opened.prepare("SELECT COUNT(*) AS n FROM context_items").get() as { n: number }).n), 503);
});

test("a database with only part of the index (a table without its triggers) is completed and indexed again", () => {
  const file = make051("partial.db");
  const pre = new DatabaseSync(file);
  // As after a build without FTS5 removed the triggers: the index table is there, stale and without triggers.
  pre.exec("CREATE VIRTUAL TABLE tasks_fts USING fts5(title, notes, waiting_on, content='tasks', content_rowid='id', tokenize='unicode61 remove_diacritics 2', prefix='2 3')");
  pre.exec("INSERT INTO tasks (title, status, created_by, reviewed, created_at, updated_at) VALUES ('Unindexed okapi', 'todo', 'me', 1, '2026-12-08T09:00:00.000Z', '2026-12-08T09:00:00.000Z')");
  pre.close();
  const raw = open(file);
  assertIndexed(raw);
  assert.deepEqual(db.searchAll("okapi").map((h) => h.title), ["Unindexed okapi"]);
  assert.equal(db.searchAll("schuzku").length, 1);
});

/** Run a script in its own process on `file`; resolves with its output. */
function run(file: string, script: string): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--no-warnings", "--input-type=module", "-e", script], { cwd: REPO, env: { ...process.env, COCKPIT_DB: file } });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}

test("processes opening a 0.5.1 database at the same moment all succeed, and each writes and finds its own row", async () => {
  const file = make051("race.db", 800);
  const script = (i: number) =>
    `const db = await import("./lib/db.ts"); db.pushContext({ kind: "note", title: "Racer ${i} quokka", source_ref: "race-${i}" }); console.log(db.listContext({ q: "zirafa", limit: 1000 }).length + "/" + db.listContext({ q: "racer ${i}" }).length);`;
  const results = await Promise.all(Array.from({ length: 6 }, (_, i) => run(file, script(i))));
  for (const r of results) assert.equal(r.code, 0, r.out);
  assert.deepEqual([...new Set(results.map((r) => r.out.trim()))], ["800/1"]);
  const raw = open(file);
  assertIndexed(raw);
  assert.equal(db.listContext({ q: "quokka", limit: 100 }).length, 6);
  assert.equal(raw.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE '%_fts_%'").all().length, 12);
});

test.after(() => {
  close();
  fs.rmSync(dir, { recursive: true, force: true });
});
