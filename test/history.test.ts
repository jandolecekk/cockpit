// Task history: every way a task changes leaves its line in task_events, in the same write.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { tempCockpit } from "./helpers.ts";

const { db: dbFile } = tempCockpit();
const db = await import("../lib/db.ts");
const { historyRows } = await import("../lib/history.ts");
const { followUpPatch } = await import("../lib/waiting.ts");
const { triageStats } = await import("../lib/activity.ts");
const { localDate } = await import("../lib/config.ts");
const { mondayOf } = await import("../lib/dates.ts");

let n = 0;
/** A fresh task; `claude` ones start unreviewed, as from a sync. */
const make = (by: "me" | "claude" = "me", extra: Record<string, unknown> = {}) =>
  db.createTask({ title: `History task ${++n} ${"abcdefghij"[n % 10]}${n}`, project: "website", created_by: by, allow_similar: true, ...extra }).task;
/** Events oldest first, as "kind:old>new". */
const log = (id: number) =>
  db
    .listTaskEvents(id)
    .reverse()
    .map((e) => `${e.kind}:${e.old_value ?? ""}>${e.new_value ?? ""}`);

test("creating a task writes 'created' with who wrote it", () => {
  const mine = make("me");
  const claudes = make("claude");
  const [a] = db.listTaskEvents(mine.id);
  assert.deepEqual([a.kind, a.actor, a.new_value, a.ts], ["created", "me", "todo", mine.created_at]);
  assert.equal(db.listTaskEvents(claudes.id)[0].actor, "claude");
  // Dictated by the user but written over MCP: the task is the user's, the history says Claude wrote it.
  const dictated = make("me", { actor: "claude" });
  assert.equal(dictated.created_by, "me");
  assert.equal(db.listTaskEvents(dictated.id)[0].actor, "claude");
  assert.equal(db.listTaskEvents(make("claude", { actor: "sync" }).id)[0].actor, "sync");
});

test("a duplicate creates no task and no event", () => {
  const a = db.createTask({ title: "Only once please", project: "website", created_by: "me" });
  const b = db.createTask({ title: "Only once please", project: "website", created_by: "me" });
  assert.equal(b.duplicate, true);
  assert.equal(db.listTaskEvents(a.task.id).length, 1);
});

test("each field that changes gets one event with the old and the new value", () => {
  const t = make();
  db.updateTask(t.id, { status: "doing" });
  db.updateTask(t.id, { due: "2026-12-12" }, { actor: "claude" });
  db.updateTask(t.id, { project: "onboarding" });
  db.updateTask(t.id, { priority: 1 });
  db.updateTask(t.id, { title: "A better title" });
  db.updateTask(t.id, { due: null });
  assert.deepEqual(log(t.id), [
    "created:>todo",
    "status:todo>doing",
    "due:>2026-12-12",
    "project:website>onboarding",
    "priority:2>1",
    `title:${t.title}>A better title`,
    "due:2026-12-12>",
  ]);
  const due = db.listTaskEvents(t.id).find((e) => e.kind === "due" && e.new_value);
  assert.equal(due!.actor, "claude");
  assert.equal(db.listTaskEvents(t.id).filter((e) => e.actor === "me").length, 6);
});

test("writing the same values again adds nothing", () => {
  const t = make();
  db.updateTask(t.id, { status: "todo", priority: 2, due: null, notes: null, title: t.title });
  db.updateTask(t.id, { reviewed: 1 }); // already reviewed: not a triage
  assert.deepEqual(log(t.id), ["created:>todo"]);
});

test("parking a task records the status, who it waits on and the follow-up date it got", () => {
  const t = make();
  const parked = db.updateTask(t.id, { waiting_on: "Chloe Martin" })!;
  assert.deepEqual(log(t.id).slice(1).sort(), [`due:>${parked.due}`, "status:todo>waiting", "waiting_on:>Chloe Martin"].sort());
  db.updateTask(t.id, { status: "todo" });
  assert.deepEqual(log(t.id).slice(-2).sort(), ["status:waiting>todo", "waiting_on:Chloe Martin>"]);
});

test("a note keeps what was appended; an edit only says the notes changed", () => {
  const t = make();
  db.updateTask(t.id, { notes: "First line." });
  db.updateTask(t.id, { notes: "First line.\n[note] second line" });
  db.updateTask(t.id, { notes: "Rewritten." });
  assert.deepEqual(log(t.id).slice(1), ["note:>First line.", "note:>[note] second line", "note:>"]);
  db.updateTask(t.id, { notes: "Rewritten." + "x".repeat(900) });
  assert.equal(db.listTaskEvents(t.id)[0].new_value!.length, 500);
});

test("triage: kept, planned, already done and dropped", () => {
  const kept = make("claude");
  db.updateTask(kept.id, { reviewed: 1 });
  assert.deepEqual(log(kept.id), ["created:>todo", "triage:>kept"]);

  const planned = make("claude");
  db.updateTask(planned.id, { due: "2026-12-14", reviewed: 1 });
  assert.deepEqual(log(planned.id).slice(1).sort(), ["due:>2026-12-14", "triage:>planned"]);

  const done = make("claude");
  db.updateTask(done.id, { status: "done", reviewed: 1, notes: "[done at triage: already done]" });
  assert.ok(log(done.id).includes("triage:>done"));
  assert.ok(log(done.id).includes("status:todo>done"));

  const dropped = make("claude");
  db.updateTask(dropped.id, { status: "dropped", reviewed: 1 });
  assert.deepEqual(log(dropped.id).slice(1).sort(), ["status:todo>dropped", "triage:>dropped"]);
});

test("Claude marking a task as seen is not the user's triage", () => {
  const t = make("claude");
  db.updateTask(t.id, { reviewed: 1 }, { actor: "claude" });
  assert.deepEqual(log(t.id), ["created:>todo"]);
});

test("opening a new task in the drawer records 'opened', not a decision", () => {
  const t = make("claude");
  db.updateTask(t.id, { reviewed: 1 }, { event: { kind: "triage", value: "opened" } });
  assert.deepEqual(log(t.id), ["created:>todo", "triage:>opened"]);
});

test("follow-up actions record themselves with the changes they make, in one write", () => {
  const t = make("me", { waiting_on: "Chloe Martin", due: "2026-12-09" });
  const act = (action: "reply" | "nudge" | "giveup") =>
    db.changeTask(t.id, (x) => (x.status === "waiting" ? followUpPatch(x, action, "2026-12-11") : null), { event: { kind: "follow_up", value: action } });
  /** Kinds of the events one action added, all with the task's new updated_at. */
  const added = (action: "reply" | "nudge") => {
    const seen = db.listTaskEvents(t.id)[0].id;
    act(action);
    const events = db.listTaskEvents(t.id).filter((e) => e.id > seen);
    assert.ok(events.every((e) => e.ts === db.getTask(t.id)!.updated_at));
    return events.map((e) => e.kind).sort();
  };
  assert.deepEqual(added("nudge"), ["due", "follow_up", "note"]);
  assert.deepEqual(added("reply"), ["due", "follow_up", "note", "status", "waiting_on"]);
  // No longer waiting: the action does nothing and records nothing.
  const before = db.listTaskEvents(t.id).length;
  act("giveup");
  assert.equal(db.listTaskEvents(t.id).length, before);
});

test("a change that fails leaves no event behind (same transaction)", () => {
  const t = make();
  assert.throws(() => db.changeTask(t.id, () => {
    db.updateTask(t.id, { status: "doing" });
    throw new Error("boom");
  }));
  assert.equal(db.getTask(t.id)!.status, "todo");
  assert.deepEqual(log(t.id), ["created:>todo"]);
});

test("a task from before the history gets one 'created' event from created_at and created_by, once", () => {
  const raw = new DatabaseSync(dbFile);
  const ins = raw.prepare(
    "INSERT INTO tasks (title, status, priority, created_by, reviewed, created_at, updated_at) VALUES (?, 'waiting', 2, ?, 1, ?, ?)",
  );
  const old = Number(ins.run("Older than the history", "claude", "2026-10-01T08:00:00.000Z", "2026-11-01T08:00:00.000Z").lastInsertRowid);
  const mine = Number(ins.run("Mine, older than the history", "me", "2026-10-02T08:00:00.000Z", "2026-10-02T08:00:00.000Z").lastInsertRowid);
  raw.close();
  const reopen = () => {
    const g = globalThis as unknown as { __cockpitDb?: DatabaseSync };
    g.__cockpitDb?.close();
    delete g.__cockpitDb;
  };
  reopen();
  const [e] = db.listTaskEvents(old);
  assert.deepEqual([e.kind, e.actor, e.ts, e.new_value], ["created", "claude", "2026-10-01T08:00:00.000Z", null]);
  assert.equal(db.listTaskEvents(mine)[0].actor, "me");
  const total = () => Number((db.getDb().prepare("SELECT COUNT(*) AS c FROM task_events").get() as { c: number }).c);
  const count = total();
  reopen();
  assert.equal(total(), count);
});

test("task detail carries the history, newest first", () => {
  const t = make();
  db.updateTask(t.id, { status: "doing" });
  const d = db.getTaskDetail(t.id)!;
  assert.deepEqual(d.history.map((e) => e.kind), ["status", "created"]);
});

test("events across tasks come with their task and can be filtered", () => {
  const t = make("claude", { source: "meeting Weekly sync" });
  db.updateTask(t.id, { status: "dropped", reviewed: 1 });
  const rows = db.listRecentTaskEvents({ kind: "triage", value: "dropped", since: new Date(Date.now() - 60_000).toISOString() });
  const row = rows.find((r) => r.task_id === t.id)!;
  assert.deepEqual([row.title, row.source, row.created_by, row.status], [t.title, "meeting Weekly sync", "claude", "dropped"]);
  assert.ok(rows.every((r) => r.kind === "triage" && r.new_value === "dropped"));
  assert.equal(db.listRecentTaskEvents({ since: "2999-01-01" }).length, 0);
});

// ---------- the drawer's rows ----------

const ev = (id: number, ts: string, kind: string, new_value: string | null, old_value: string | null = null, actor = "me") =>
  ({ id, task_id: 1, ts, actor, kind, old_value, new_value }) as import("../lib/db.ts").TaskEvent;

test("history rows: one line per change, newest first", () => {
  const rows = historyRows([
    // Claude closed it with evidence: the note is part of the close.
    ev(12, "T6", "note", "[done by Claude] commit a1b2c3d", null, "claude"),
    ev(11, "T6", "status", "done", "todo", "claude"),
    // Got a reply: stands for status, due, waiting_on and note.
    ev(10, "T5", "note", "[reply] got a reply"),
    ev(9, "T5", "waiting_on", null, "Chloe Martin"),
    ev(8, "T5", "due", "2026-12-11", "2026-12-09"),
    ev(7, "T5", "status", "todo", "waiting"),
    ev(6, "T5", "follow_up", "reply"),
    // Parked: says who.
    ev(5, "T4", "waiting_on", "Chloe Martin"),
    ev(4, "T4", "status", "waiting", "todo"),
    // Planned at triage: carries the date.
    ev(3, "T3", "due", "2026-12-14"),
    ev(2, "T3", "triage", "planned"),
    ev(1, "T1", "created", "todo", null, "claude"),
  ]);
  assert.deepEqual(
    rows.map((r) => [r.what, r.value, r.detail, r.actor]),
    [
      ["status", "done", null, "claude"],
      ["follow_up", "reply", null, "me"],
      ["status", "waiting", "Chloe Martin", "me"],
      ["triage", "planned", "2026-12-14", "me"],
      ["created", "todo", null, "claude"],
    ],
  );
});

test("history rows: 'opened' is left out, a lone note is listed, a nudge carries the next date", () => {
  const rows = historyRows([
    ev(5, "T4", "note", "next follow-up"),
    ev(4, "T4", "due", "2026-12-16", "2026-12-11"),
    ev(3, "T4", "follow_up", "nudge"),
    ev(2, "T2", "note", "A thought"),
    ev(1, "T1", "triage", "opened"),
  ]);
  assert.deepEqual(rows.map((r) => [r.what, r.value, r.detail]), [
    ["follow_up", "nudge", "2026-12-16"],
    ["note", "A thought", null],
  ]);
});

// ---------- weekly review ----------

test("triage stats count this week's decisions, and how many of Claude's tasks were dropped", () => {
  const monday = mondayOf(localDate());
  const before = triageStats(monday);
  const k = make("claude");
  db.updateTask(k.id, { reviewed: 1 });
  const p = make("claude");
  db.updateTask(p.id, { due: "2026-12-18", reviewed: 1 });
  const d = make("claude");
  db.updateTask(d.id, { status: "done", reviewed: 1 });
  const x = make("claude");
  db.updateTask(x.id, { status: "dropped", reviewed: 1 });
  // Opened in the drawer, then dropped there: counts as dropped, once.
  const o = make("claude");
  db.updateTask(o.id, { reviewed: 1 }, { event: { kind: "triage", value: "opened" } });
  db.updateTask(o.id, { priority: 1, reviewed: 1 });
  db.updateTask(o.id, { status: "dropped", reviewed: 1 });
  // Opened and left alone: kept.
  const o2 = make("claude");
  db.updateTask(o2.id, { reviewed: 1 }, { event: { kind: "triage", value: "opened" } });
  // "Keep all" marks the rest as seen: no decision, not counted, unless the user then acts on one.
  const b1 = make("claude");
  const b2 = make("claude");
  assert.equal(db.markAllSeen() >= 2, true);
  assert.equal(db.listTaskEvents(b1.id, 10, "triage")[0].new_value, "seen");
  assert.equal(db.getTask(b2.id)!.reviewed, 1);
  db.updateTask(b2.id, { status: "dropped", reviewed: 1 });
  assert.equal(db.markAllSeen(), 0);
  // Claude dropping a task is not the user's triage.
  const c = make("claude");
  db.updateTask(c.id, { status: "dropped" }, { actor: "claude" });
  const s = triageStats(monday);
  assert.deepEqual(
    [s.kept - before.kept, s.planned - before.planned, s.done - before.done, s.dropped - before.dropped, s.total - before.total],
    [2, 1, 1, 3, 7],
  );
  assert.equal(s.claudeTotal - before.claudeTotal, 7);
  assert.equal(s.claudeDropped - before.claudeDropped, 3);
  assert.equal(s.dropShare, s.claudeDropped / s.claudeTotal);
  // Another week has none of it.
  assert.equal(triageStats("2020-01-06").total, 0);
  assert.equal(triageStats("2020-01-06").dropShare, null);
});

test("history is ordered by time, then id: a back-filled 'created' stays at the bottom", () => {
  const t = make();
  db.updateTask(t.id, { priority: 1 });
  db.updateTask(t.id, { due: "2026-12-20" });
  const raw = db.getDb();
  // As the migration does for a task from before the history: the created line is written last, with the old time.
  raw.prepare("DELETE FROM task_events WHERE task_id = ? AND kind = 'created'").run(t.id);
  raw.prepare("INSERT INTO task_events (task_id, ts, actor, kind, old_value, new_value) VALUES (?, '2026-01-05T08:00:00.000Z', 'me', 'created', NULL, NULL)").run(t.id);
  assert.deepEqual(db.listTaskEvents(t.id).map((e) => e.kind), ["due", "priority", "created"]);
  assert.equal(historyRows(db.listTaskEvents(t.id)).at(-1)!.what, "created");
  const across = db.listRecentTaskEvents({ limit: 500 }).filter((e) => e.task_id === t.id).map((e) => e.kind);
  assert.deepEqual(across, ["due", "priority", "created"]);
});

test("one kind of a task's history is filtered before the limit", () => {
  const t = make();
  db.updateTask(t.id, { due: "2026-12-20" });
  for (const p of [1, 3, 2, 1, 3]) db.updateTask(t.id, { priority: p });
  assert.deepEqual(db.listTaskEvents(t.id, 2, "due").map((e) => e.new_value), ["2026-12-20"]);
  assert.equal(db.listTaskEvents(t.id, 2).length, 2);
  assert.equal(historyRows([{ id: 1, task_id: t.id, ts: "2026-12-01T08:00:00.000Z", actor: "me", kind: "triage", old_value: null, new_value: "seen" }]).length, 0);
});
