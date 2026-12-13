// Upgrading from 0.5.1: drop reasons need no schema change. They are one more kind of line in
// task_events, a table 0.5.1 already has. A 0.5.1 database opens unchanged, its old drops read
// as "no reason given", and a reason can be added to them.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { tempCockpit } from "./helpers.ts";

const { dir } = tempCockpit();

// The tables this feature reads and writes, exactly as 0.5.1 created them (lib/db.ts at the
// v0.5.1 tag), at user_version 1. The other tables are created on open, as on any database.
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
`;

const T0 = Date.now();
/** The same moment for the same number of days: lines written by one change share a timestamp. */
const ago = (days: number) => new Date(T0 - days * 86_400_000).toISOString();

/** A 0.5.1 database: one task Claude created and the user dropped at triage, one the user dropped later, one still open. */
function make051(name: string) {
  const file = path.join(dir, name);
  const raw = new DatabaseSync(file);
  raw.exec(SCHEMA_051);
  raw.exec("PRAGMA user_version = 1");
  raw.prepare("INSERT INTO projects (slug, name, status, updated_at, color) VALUES ('website', 'Website relaunch', 'active', ?, 'teal')").run(ago(9));
  const task = raw.prepare("INSERT INTO tasks (title, project, status, source, created_by, reviewed, created_at, updated_at) VALUES (?, 'website', ?, ?, ?, 1, ?, ?)");
  const ev = raw.prepare("INSERT INTO task_events (task_id, ts, actor, kind, old_value, new_value) VALUES (?, ?, ?, ?, ?, ?)");
  task.run("Send the hero copy to legal", "dropped", "meeting Website sync", "claude", ago(5), ago(4));
  ev.run(1, ago(5), "claude", "created", null, "todo");
  ev.run(1, ago(4), "me", "triage", null, "dropped");
  ev.run(1, ago(4), "me", "status", "todo", "dropped");
  task.run("Book the launch room", "dropped", null, "me", ago(6), ago(3));
  ev.run(2, ago(6), "me", "created", null, "todo");
  ev.run(2, ago(3), "me", "status", "todo", "dropped");
  task.run("Review the pricing table", "todo", "chat #website", "claude", ago(2), ago(2));
  ev.run(3, ago(2), "claude", "created", null, "todo");
  raw.close();
  return file;
}

const db = await import("../lib/db.ts");
const { historyRows } = await import("../lib/history.ts");

function open(file: string) {
  const g = globalThis as unknown as { __cockpitDb?: DatabaseSync };
  g.__cockpitDb?.close();
  delete g.__cockpitDb;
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
const dump = (raw: DatabaseSync) => JSON.stringify(["projects", "tasks", "task_events"].map((table) => raw.prepare(`SELECT * FROM ${table} ORDER BY 1`).all().map(as051)));

test("a 0.5.1 database opens as it is: no rewritten row, no column for the reasons", () => {
  const file = make051("upgrade.db");
  const raw = new DatabaseSync(file);
  const before = dump(raw);
  raw.close();
  assert.equal(dump(open(file)), before);
  assert.equal(dump(open(file)), before);
});

test("drops made in 0.5.1 read as dropped without a reason", () => {
  open(path.join(dir, "upgrade.db"));
  assert.deepEqual(
    db.droppedFeedback().map((r) => [r.id, r.title, r.source_kind, r.reason, r.dropped_by]),
    [[1, "Send the hero copy to legal", "meeting", null, "me"]],
  );
  assert.deepEqual(historyRows(db.listTaskEvents(1)).map((r) => [r.what, r.value, r.reason]), [["triage", "dropped", null], ["created", "todo", null]]);
});

test("a reason can be added to an old drop, and new drops take one", () => {
  open(path.join(dir, "upgrade.db"));
  assert.equal(db.recordDropReason([1, 2], "duplicate"), 2);
  assert.equal(db.droppedFeedback()[0].reason, "duplicate");
  assert.deepEqual(historyRows(db.listTaskEvents(2)).map((r) => [r.what, r.value, r.reason]), [["status", "dropped", "duplicate"], ["created", "todo", null]]);
  db.updateTask(3, { status: "dropped", reviewed: 1 }, { dropReason: "not_mine" });
  assert.deepEqual(db.droppedFeedback().map((r) => [r.id, r.reason]), [[3, "not_mine"], [1, "duplicate"]]);
  // Still the 0.5.1 columns: the reason lives in rows, not in the schema.
  const cols = (db.getDb().prepare("PRAGMA table_info(task_events)").all() as { name: string }[]).map((c) => c.name);
  assert.deepEqual(cols.filter((c) => !LATER.includes(c)), ["id", "task_id", "ts", "actor", "kind", "old_value", "new_value"]);
});

test.after(() => {
  const g = globalThis as unknown as { __cockpitDb?: DatabaseSync };
  g.__cockpitDb?.close();
  delete g.__cockpitDb;
  fs.rmSync(dir, { recursive: true, force: true });
});
