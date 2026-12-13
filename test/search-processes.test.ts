// The search index when several processes share the database and not all of them use FTS5:
// a process that searches with LIKE (COCKPIT_NO_FTS=1) leaves the index alone; a process whose
// SQLite has no FTS5 at all removes the triggers, and a process with FTS5 notices before it
// trusts the index; an index that cannot be read or rebuilt means LIKE for that call, not an error.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { REPO, tempCockpit } from "./helpers.ts";

const { dir } = tempCockpit({ userName: "Alex" });
const db = await import("../lib/db.ts");
const search = await import("../lib/search.ts");

function close() {
  const g = globalThis as unknown as { __cockpitDb?: DatabaseSync };
  g.__cockpitDb?.close();
  delete g.__cockpitDb;
}
function open(name: string) {
  close();
  process.env.COCKPIT_DB = path.join(dir, name);
  return db.getDb();
}
/** Another process on the same file: opens it, pushes one note and searches for it. */
function other(env: Record<string, string>, title: string) {
  const script = `const db = await import("./lib/db.ts"); db.pushContext({ kind: "note", title: ${JSON.stringify(title)}, source_ref: ${JSON.stringify(title)} }); console.log(db.listContext({ q: ${JSON.stringify(title.split(" ")[0])} }).length);`;
  const r = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", script], { cwd: REPO, env: { ...process.env, ...env }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "1");
}
const triggers = (raw: DatabaseSync) => raw.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE '%_fts_%'").all().length;
const timeline = (q: string) => db.listContext({ q, limit: 1000 }).map((c) => c.title).sort();
function assertInStep(raw: DatabaseSync) {
  for (const t of ["tasks_fts", "context_fts", "entities_fts"]) raw.exec(`INSERT INTO ${t}(${t}, rank) VALUES ('integrity-check', 1)`);
  for (const s of search.searchIndexStatus(raw)!) assert.ok(s.inStep, `${s.table}: ${s.indexed} indexed of ${s.rows}`);
}

test("a process that searches with LIKE leaves the index and its triggers alone", () => {
  const raw = open("like.db");
  db.pushContext({ kind: "note", title: "Žirafa first", source_ref: "a-1" });
  assert.equal(triggers(raw), 12);
  other({ COCKPIT_NO_FTS: "1" }, "Ibis from the other process");
  assert.equal(triggers(raw), 12);
  db.pushContext({ kind: "note", title: "Wombat after", source_ref: "a-2" });
  assert.deepEqual(timeline("wombat"), ["Wombat after"]);
  assert.deepEqual(timeline("ibis"), ["Ibis from the other process"], "its write was indexed by the triggers");
  assert.deepEqual(timeline("zirafa"), ["Žirafa first"]);
  assertInStep(raw);
});

test("a process without the FTS5 module removes the triggers; the one with FTS5 notices and indexes again", () => {
  const raw = open("module.db");
  db.pushContext({ kind: "note", title: "Žirafa first", source_ref: "a-1" });
  const task = db.createTask({ title: "Feed the žirafa", created_by: "me" }).task;
  other({ COCKPIT_TEST_NO_FTS_MODULE: "1" }, "Ibis from the other process");
  assert.equal(triggers(raw), 0);
  // This process kept its connection open the whole time, as the app or the MCP server does.
  db.pushContext({ kind: "note", title: "Wombat after", source_ref: "a-2" });
  db.updateTask(task.id, { title: "Feed the okapi" });
  assert.deepEqual(timeline("wombat"), ["Wombat after"]);
  assert.deepEqual(timeline("ibis"), ["Ibis from the other process"]);
  assert.deepEqual(db.searchAll("okapi").map((h) => h.title), ["Feed the okapi"]);
  assert.deepEqual(db.searchAll("zirafa").map((h) => h.title), ["Žirafa first"]);
  assert.equal(triggers(raw), 12);
  assertInStep(raw);
  // And it is maintained from here on.
  db.pushContext({ kind: "note", title: "Quokka last", source_ref: "a-3" });
  assert.deepEqual(timeline("quokka"), ["Quokka last"]);
  assertInStep(raw);
});

test("a process without the module keeps writing when another one has put the triggers back", () => {
  const raw = open("back.db");
  db.pushContext({ kind: "note", title: "Žirafa first", source_ref: "a-1" });
  process.env.COCKPIT_TEST_NO_FTS_MODULE = "1";
  try {
    const mine = open("back.db");
    assert.equal(triggers(mine), 0);
    // The process with FTS5 restores them behind this one's back.
    const fts = new DatabaseSync(path.join(dir, "back.db"));
    delete process.env.COCKPIT_TEST_NO_FTS_MODULE;
    assert.equal(search.ensureSearchIndex(fts), true);
    fts.close();
    process.env.COCKPIT_TEST_NO_FTS_MODULE = "1";
    assert.equal(triggers(mine), 12);
    db.pushContext({ kind: "note", title: "Written without the module", source_ref: "b-1" });
    assert.equal(triggers(mine), 0);
    assert.deepEqual(timeline("without the mod"), ["Written without the module"]);
  } finally {
    delete process.env.COCKPIT_TEST_NO_FTS_MODULE;
  }
  void raw;
  open("back.db");
  assert.deepEqual(timeline("zirafa"), ["Žirafa first"]);
  assert.deepEqual(timeline("written"), ["Written without the module"]);
  assertInStep(db.getDb());
});

test("when the index cannot be rebuilt right now, that search uses LIKE", () => {
  const raw = open("busy.db");
  db.pushContext({ kind: "note", title: "Schůzka o cenách", source_ref: "a-1" });
  db.createTask({ title: "Připravit schůzku", created_by: "me" });
  raw.exec("PRAGMA busy_timeout = 50");
  const holder = new DatabaseSync(path.join(dir, "busy.db"));
  holder.exec("DROP TRIGGER context_fts_ai; DROP TRIGGER tasks_fts_au;");
  holder.exec("BEGIN IMMEDIATE");
  // Substring and exact diacritics: the LIKE search answered.
  assert.deepEqual(timeline("chůzka"), ["Schůzka o cenách"]);
  assert.deepEqual(timeline("schuzka"), []);
  assert.deepEqual(db.searchAll("chůzku").map((h) => h.title), ["Připravit schůzku"]);
  assert.equal(db.listContextPage({ q: "cenách" }, 5).items.length, 1);
  holder.exec("ROLLBACK");
  holder.close();
  assert.deepEqual(timeline("schuzka"), ["Schůzka o cenách"]);
  assert.equal(triggers(raw), 12);
  assertInStep(raw);
});

test("an index that fails when it is queried means LIKE for that call, not an error", () => {
  const raw = open("broken.db");
  db.pushContext({ kind: "note", title: "Schůzka o cenách", source_ref: "a-1" });
  db.createTask({ title: "Připravit schůzku", created_by: "me" });
  // Everything is there by name, but these are not full-text indexes: every MATCH on them fails.
  raw.exec("DROP TABLE context_fts; CREATE TABLE context_fts (title, body, people)");
  raw.exec("DROP TABLE tasks_fts; CREATE TABLE tasks_fts (title, notes, waiting_on)");
  assert.throws(() => raw.prepare("SELECT rowid FROM context_fts WHERE context_fts MATCH ?").all('"schuzka"*'));
  assert.deepEqual(timeline("chůzka"), ["Schůzka o cenách"]);
  assert.equal(db.listContextPage({ q: "chůzka" }, 5).items.length, 1);
  assert.deepEqual(db.searchAll("chůzku").map((h) => h.title), ["Připravit schůzku"]);
});

test.after(() => {
  close();
  fs.rmSync(dir, { recursive: true, force: true });
});
