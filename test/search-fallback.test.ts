// Search with COCKPIT_NO_FTS=1: this process searches with LIKE, as before full-text search, and
// neither creates nor removes the index. (A SQLite without the fts5 module: test/search-processes.test.ts.)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { tempCockpit } from "./helpers.ts";

const { dir } = tempCockpit({ userName: "Alex" });
process.env.COCKPIT_NO_FTS = "1";
const db = await import("../lib/db.ts");
const search = await import("../lib/search.ts");

function close() {
  const g = globalThis as unknown as { __cockpitDb?: DatabaseSync };
  g.__cockpitDb?.close();
  delete g.__cockpitDb;
}
function open(file: string, fts: boolean) {
  close();
  process.env.COCKPIT_DB = file;
  if (fts) delete process.env.COCKPIT_NO_FTS;
  else process.env.COCKPIT_NO_FTS = "1";
  return db.getDb();
}
const ftsObjects = (raw: DatabaseSync, type: string) => raw.prepare("SELECT name FROM sqlite_master WHERE name LIKE '%_fts%' AND type = ?").all(type).length;
const titles = (q: string) => db.searchAll(q, 50).map((h) => h.title);
const timeline = (q: string) => db.listContext({ q, limit: 1000 }).map((c) => c.title);

function fill() {
  db.upsertProject({ slug: "website", name: "Website relaunch", left_off: "Hero copy" });
  db.createTask({ title: "Připravit schůzku", notes: "Rozpočet", waiting_on: "Dana Novakova", created_by: "me" });
  const dropped = db.createTask({ title: "Dropped schůzka", created_by: "me", allow_similar: true }).task;
  db.updateTask(dropped.id, { status: "dropped" });
  db.upsertEntity({ kind: "person", name: "Dana Nováková", aliases: ["Danka"] });
  db.pushContext({ ts: "2026-11-02T10:00:00.000Z", kind: "meeting", title: "Schůzka o cenách", body: "Nový ceník do pátku", people: ["Dana Nováková"], source_ref: "m-1" });
  db.pushContext({ ts: "2026-11-03T10:00:00.000Z", kind: "note", title: "Weekly notes", body: "The supplier call moved", source_ref: "n-1" });
}

test("without FTS5 nothing is indexed and nothing fails", () => {
  const raw = open(path.join(dir, "plain.db"), false);
  fill();
  assert.equal(search.fts5Available(raw), true, "the module is there; this process just does not use it");
  assert.equal(search.searchIndexed(raw), false);
  assert.equal(ftsObjects(raw, "table") + ftsObjects(raw, "trigger"), 0);
  assert.equal(search.searchIndexStatus(raw), null);
  assert.equal(search.rebuildSearchIndex(raw), false);
  assert.equal(search.searchRanked(raw, "schůzka", { taskStatuses: ["todo"] }), null);
});

test("the LIKE search answers as it always did", () => {
  open(path.join(dir, "plain.db"), false);
  // Substrings, every word, exact diacritics.
  assert.deepEqual(timeline("chůzka"), ["Schůzka o cenách"]);
  assert.deepEqual(timeline("ceník chůzka"), ["Schůzka o cenách"]);
  assert.deepEqual(timeline("schuzka"), []);
  assert.deepEqual(timeline("supplier nowhere"), []);
  assert.equal(db.listContext({ q: "" }).length, 2);
  assert.deepEqual(db.listContextPage({ q: "e" }, 1).items.map((c) => c.title), ["Weekly notes"]);
  assert.ok(db.listContextPage({ q: "e" }, 1).older);
  // The palette: open tasks, projects, people; no timeline items; a title that starts with the query first.
  assert.deepEqual(titles("chůz"), ["Připravit schůzku"]);
  assert.deepEqual(titles("novakova"), ["Připravit schůzku"]);
  assert.deepEqual(titles("dan"), ["Dana Nováková", "Připravit schůzku"]);
  assert.deepEqual(titles("web"), ["Website relaunch"]);
  assert.deepEqual(titles("ceník"), []);
  for (const q of ['"', "*", "a AND", "NEAR(", "%", "_", "x".repeat(20_000), "🙂", "schu\uD800", "\uDC00schu"]) {
    assert.doesNotThrow(() => db.searchAll(q));
    assert.doesNotThrow(() => db.listContext({ q }));
  }
});

test("COCKPIT_NO_FTS=1 on an indexed database only changes how this process searches", () => {
  const file = path.join(dir, "mixed.db");
  let raw = open(file, true);
  fill();
  assert.equal(ftsObjects(raw, "trigger"), 12);
  assert.deepEqual(timeline("schuzka"), ["Schůzka o cenách"]);

  raw = open(file, false);
  assert.equal(ftsObjects(raw, "trigger"), 12, "the triggers stay");
  db.pushContext({ ts: "2026-11-05T10:00:00.000Z", kind: "note", title: "Written meanwhile: žirafa", source_ref: "n-2" });
  db.updateTask(1, { title: "Připravit poradu" });
  // LIKE here: substrings, exact diacritics.
  assert.deepEqual(timeline("irafa"), ["Written meanwhile: žirafa"]);
  assert.deepEqual(timeline("zirafa"), []);
  assert.deepEqual(titles("poradu"), ["Připravit poradu"]);
  assert.equal(search.searchRanked(raw, "zirafa", { taskStatuses: ["todo"] }), null);
  // The index was maintained all along, for the processes that use it.
  assert.ok(search.searchIndexStatus(raw, { deep: true })!.every((s) => s.inStep && s.verified));

  raw = open(file, true);
  assert.deepEqual(timeline("zirafa"), ["Written meanwhile: žirafa"]);
  assert.deepEqual(titles("poradu"), ["Připravit poradu"]);
  assert.equal(db.listContext({ limit: 1000 }).length, 3);
});

test.after(() => {
  close();
  delete process.env.COCKPIT_NO_FTS;
  fs.rmSync(dir, { recursive: true, force: true });
});
