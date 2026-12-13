// Source links: a database from before context_items.url gets the column without losing a row,
// push_context stores only safe links, and the task detail and meeting prep carry them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { tempCockpit } from "./helpers.ts";

const { db: dbFile } = tempCockpit({ userName: "Alex" });

// context_items as 0.4.0 created it, with rows, already at user_version 1.
const old = new DatabaseSync(dbFile);
old.exec(`
CREATE TABLE context_items (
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
PRAGMA user_version = 1;`);
const ins = old.prepare("INSERT INTO context_items (ts, kind, title, body, people, source_ref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
ins.run("2026-11-01T10:00:00.000Z", "meeting", "Old meeting", "- kept", "Dana Example", "meet-old", "2026-11-01T11:00:00.000Z");
ins.run("2026-11-02T10:00:00.000Z", "slack", "Old thread", null, null, "https://chat.example.com/p/1", "2026-11-02T11:00:00.000Z");
old.close();

const db = await import("../lib/db.ts");
const prep = await import("../lib/meeting-prep.ts");
const columns = () => (db.getDb().prepare("PRAGMA table_info(context_items)").all() as { name: string }[]).map((c) => c.name);
function reopen() {
  const g = globalThis as unknown as { __cockpitDb?: DatabaseSync; __cockpitSchema?: string };
  g.__cockpitDb?.close();
  delete g.__cockpitDb;
  delete g.__cockpitSchema;
}

test("the first open adds context_items.url and keeps every row as it was", () => {
  assert.ok(columns().includes("url"));
  const rows = db.listContext({ limit: 10 });
  assert.deepEqual(
    rows.map((r) => [r.id, r.kind, r.title, r.body, r.people, r.source_ref, r.url, r.ts, r.created_at]).sort((a, b) => Number(a[0]) - Number(b[0])),
    [
      [1, "meeting", "Old meeting", "- kept", "Dana Example", "meet-old", null, "2026-11-01T10:00:00.000Z", "2026-11-01T11:00:00.000Z"],
      [2, "slack", "Old thread", null, null, "https://chat.example.com/p/1", null, "2026-11-02T10:00:00.000Z", "2026-11-02T11:00:00.000Z"],
    ],
  );
});

test("opening again changes nothing (the migration is idempotent)", () => {
  const before = columns();
  reopen();
  assert.deepEqual(columns(), before);
  assert.equal(before.filter((c) => c === "url").length, 1);
  reopen();
  assert.equal(db.listContext({ limit: 10 }).length, 2);
});

test("a new database has the column from the start", () => {
  const fresh = new DatabaseSync(":memory:");
  fresh.exec(db.getDb().prepare("SELECT sql FROM sqlite_master WHERE name = 'context_items'").get()!.sql as string);
  assert.ok((fresh.prepare("PRAGMA table_info(context_items)").all() as { name: string }[]).some((c) => c.name === "url"));
  fresh.close();
});

test("push_context stores an http(s) url and nothing else", () => {
  const ok = db.pushContext({ kind: "meeting", title: "Pricing review", source_ref: "meet-1", url: " https://notes.example.com/m/1 " });
  assert.equal(ok.item.url, "https://notes.example.com/m/1");
  for (const [i, bad] of ["javascript:alert(1)", "notes.example.com/m/2", "file:///tmp/x", "", "data:text/html,x", "https://user:pw@notes.example.com/m/3"].entries())
    assert.equal(db.pushContext({ kind: "note", title: `n${i}`, source_ref: `bad-${i}`, url: bad }).item.url, null, bad);
  assert.equal(db.pushContext({ kind: "note", title: "no url", source_ref: "plain" }).item.url, null);
});

test("an update keeps the stored url unless a new safe one is passed", () => {
  const again = db.pushContext({ kind: "meeting", title: "Pricing review (edited)", source_ref: "meet-1" });
  assert.equal(again.updated, true);
  assert.equal(again.item.url, "https://notes.example.com/m/1");
  assert.equal(db.pushContext({ kind: "meeting", title: "Pricing review", source_ref: "meet-1", url: "javascript:alert(1)" }).item.url, "https://notes.example.com/m/1");
  assert.equal(db.pushContext({ kind: "meeting", title: "Pricing review", source_ref: "meet-1", url: "https://notes.example.com/m/1b" }).item.url, "https://notes.example.com/m/1b");
  // A row from before the column can get its link later.
  assert.equal(db.pushContext({ kind: "meeting", title: "Old meeting", source_ref: "meet-old", url: "https://notes.example.com/m/old" }).item.url, "https://notes.example.com/m/old");
});

test("task detail: the source's link, the task's own ref when it is a link, and the resume command of a session", () => {
  const fromMeeting = db.createTask({ title: "Send the tier table", source: "meeting Pricing review", source_ref: "meet-1", created_by: "me" }).task;
  const d1 = db.getTaskDetail(fromMeeting.id)!;
  assert.equal(d1.link, "https://notes.example.com/m/1b");
  assert.equal(d1.resume, null);

  const fromChat = db.createTask({ title: "Answer the thread", source: "chat #general", source_ref: "https://chat.example.com/p/9", created_by: "me" }).task;
  assert.equal(db.getTaskDetail(fromChat.id)!.link, "https://chat.example.com/p/9");

  const sid = "3f2a9c1e-7b4d-4e8a-9c21-5d6e7f8a9b01";
  db.upsertProject({ slug: "website", name: "Website", folder: "~/projects/website" });
  db.pushContext({ kind: "session", title: "Nav rework", project: "website", source_ref: `${sid}@2026-12-01` });
  const fromSession = db.createTask({ title: "Finish the nav", project: "website", source: "session website", source_ref: `${sid}@2026-12-01`, created_by: "me" }).task;
  const d3 = db.getTaskDetail(fromSession.id)!;
  assert.equal(d3.link, null);
  assert.equal(d3.resume, `cd ~/'projects/website' && claude --resume ${sid}`);

  // A meeting whose id is a UUID is not a session: no resume command, with or without its item.
  const mid = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";
  db.pushContext({ kind: "meeting", title: "Kickoff", project: "website", source_ref: mid });
  const fromUuidMeeting = db.createTask({ title: "Send the kickoff notes", project: "website", source: "meeting 2026-12-01 Kickoff", source_ref: mid, created_by: "me" }).task;
  assert.equal(db.getTaskDetail(fromUuidMeeting.id)!.source?.kind, "meeting");
  assert.equal(db.getTaskDetail(fromUuidMeeting.id)!.resume, null);
  const orphanMeeting = db.createTask({ title: "Book the room", source: "meeting 2026-12-02 Planning", source_ref: "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", created_by: "me" }).task;
  assert.equal(db.getTaskDetail(orphanMeeting.id)!.resume, null);
  const noSourceText = db.createTask({ title: "Mystery ref", source_ref: "1a2b3c4d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", created_by: "me" }).task;
  assert.equal(db.getTaskDetail(noSourceText.id)!.resume, null);
  // A session task whose item is not in the cockpit (yet) still gets its command.
  const orphanSid = "5e6f7a8b-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const orphanSession = db.createTask({ title: "Pick up the refactor", project: "website", source: "Session website", source_ref: `${orphanSid}@2026-12-03`, created_by: "me" }).task;
  assert.equal(db.getTaskDetail(orphanSession.id)!.resume, `cd ~/'projects/website' && claude --resume ${orphanSid}`);

  const plain = db.createTask({ title: "No source at all", created_by: "me" }).task;
  const d4 = db.getTaskDetail(plain.id)!;
  assert.equal(d4.link, null);
  assert.equal(d4.resume, null);
  const unsafe = db.createTask({ title: "A ref that is not a link", source_ref: "javascript:alert(1)", created_by: "me" }).task;
  assert.equal(db.getTaskDetail(unsafe.id)!.link, null);
});

test("meeting prep: each 'last time' item carries its link, a session its resume command", () => {
  const sid = "3f2a9c1e-7b4d-4e8a-9c21-5d6e7f8a9b02";
  db.pushContext({ kind: "meeting", title: "Roadmap", people: ["Dana Example"], ts: "2026-11-20T10:00:00Z", source_ref: "meet-7", url: "https://notes.example.com/m/7" });
  db.pushContext({ kind: "slack", title: "Dana: numbers", people: ["Dana Example"], ts: "2026-11-21T10:00:00Z", source_ref: "https://chat.example.com/p/7" });
  db.pushContext({ kind: "session", title: "Roadmap doc", people: ["Dana Example"], project: "website", ts: "2026-11-22T10:00:00Z", source_ref: `${sid}@2026-11-22` });
  const [event] = db.setEvents("2999-12-30", [{ start: "10:00", end: "10:30", title: "Roadmap sync", attendees: ["Dana Example"] }]);
  const p = prep.getMeetingPrep(event.id)!;
  assert.deepEqual(
    p.lastTime.map((i) => [i.title, i.url, i.resume ?? null]),
    [
      ["Roadmap doc", null, `cd ~/'projects/website' && claude --resume ${sid}`],
      ["Dana: numbers", "https://chat.example.com/p/7", null],
      ["Roadmap", "https://notes.example.com/m/7", null],
    ],
  );
});
