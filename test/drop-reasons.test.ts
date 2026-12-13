// Drop reasons: why a task was dropped is a line in its history, given with the drop or right
// after it; the drawer shows it on the drop's line, the weekly review counts it and /sync reads it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { tempCockpit } from "./helpers.ts";

const { db: dbFile } = tempCockpit();
const db = await import("../lib/db.ts");
const { historyRows } = await import("../lib/history.ts");
const { dropReasonStats } = await import("../lib/activity.ts");
const { DROP_REASONS, DROP_REASON_LABEL, isDropReason, sourceKind } = await import("../lib/drop-reasons.ts");
const { followUpPatch } = await import("../lib/waiting.ts");
const { localDate } = await import("../lib/config.ts");
const { mondayOf } = await import("../lib/dates.ts");
const i18n = await import("../lib/i18n.ts");
const { TASK_TITLE_MAX, oneLine } = await import("../lib/limits.ts");

let n = 0;
const make = (by: "me" | "claude" = "claude", extra: Record<string, unknown> = {}) =>
  db.createTask({ title: `Reason task ${++n} ${"abcdefghij"[n % 10]}${n}`, project: "website", created_by: by, allow_similar: true, ...extra }).task;
const kinds = (id: number) => db.listTaskEvents(id).reverse().map((e) => `${e.kind}:${e.new_value ?? ""}`);
const tick = () => new Promise((r) => setTimeout(r, 3));
/** The one history line that dropped the task, as the drawer gets it. */
const dropLine = (id: number) => historyRows(db.listTaskEvents(id)).find((r) => r.value === "dropped" || r.value === "giveup");

test("the four reasons, each with a label in both languages", () => {
  assert.deepEqual([...DROP_REASONS], ["done", "not_mine", "duplicate", "irrelevant"]);
  const dict = i18n.dictionary() as Record<string, string>;
  for (const r of DROP_REASONS) assert.ok(dict[DROP_REASON_LABEL[r]], r);
  assert.equal(isDropReason("duplicate"), true);
  for (const bad of ["", "other", null, 3, "DUPLICATE"]) assert.equal(isDropReason(bad), false);
});

test("the source kind is the first word of the source", () => {
  assert.equal(sourceKind("meeting 2026-11-24 Website sync"), "meeting");
  assert.equal(sourceKind("Chat #atlas-pilot"), "chat");
  assert.equal(sourceKind("  session website"), "session");
  for (const none of [null, undefined, "", "#channel"]) assert.equal(sourceKind(none), null);
});

test("a reason picked after the drop is one more history line and leaves the task alone", async () => {
  const t = make();
  const dropped = db.updateTask(t.id, { status: "dropped", reviewed: 1 })!;
  await tick();
  assert.equal(db.recordDropReason([t.id], "duplicate"), 1);
  assert.deepEqual(kinds(t.id), ["created:todo", "triage:dropped", "status:dropped", "drop_reason:duplicate"]);
  const after = db.getTask(t.id)!;
  assert.deepEqual([after.status, after.updated_at, after.notes], ["dropped", dropped.updated_at, dropped.notes]);
  assert.equal(db.listTaskEvents(t.id)[0].actor, "me");
});

test("the drawer shows the reason on the line that dropped the task", async () => {
  const t = make();
  db.updateTask(t.id, { status: "dropped", reviewed: 1 });
  assert.equal(dropLine(t.id)!.reason, null);
  await tick();
  db.recordDropReason([t.id], "not_mine");
  const rows = historyRows(db.listTaskEvents(t.id));
  assert.deepEqual(rows.map((r) => [r.what, r.value, r.reason]), [["triage", "dropped", "not_mine"], ["created", "todo", null]]);
  // Picked again: the newest reason is the one shown, still on one line.
  await tick();
  db.recordDropReason([t.id], "irrelevant");
  assert.deepEqual(historyRows(db.listTaskEvents(t.id)).map((r) => [r.what, r.reason]), [["triage", "irrelevant"], ["created", null]]);
});

test("a drop outside triage and a give-up carry the reason too", async () => {
  const plain = make("me");
  db.updateTask(plain.id, { status: "dropped", reviewed: 1 });
  await tick();
  db.recordDropReason([plain.id], "done");
  assert.deepEqual([dropLine(plain.id)!.what, dropLine(plain.id)!.reason], ["status", "done"]);

  const waiting = db.updateTask(make("me").id, { waiting_on: "Dana Kovar", due: "2026-01-05" })!;
  db.changeTask(waiting.id, (task) => followUpPatch(task, "giveup", localDate()), { event: { kind: "follow_up", value: "giveup" } });
  await tick();
  db.recordDropReason([waiting.id], "irrelevant");
  assert.deepEqual([dropLine(waiting.id)!.what, dropLine(waiting.id)!.reason], ["follow_up", "irrelevant"]);
});

test("a reason written with the drop (as Claude does over MCP) is in the same write, after the status", () => {
  const t = make();
  db.updateTask(t.id, { status: "dropped", notes: "[dropped by Claude] the user said so" }, { actor: "claude", dropReason: "duplicate" });
  const events = db.listTaskEvents(t.id).filter((e) => e.kind === "status" || e.kind === "drop_reason");
  assert.deepEqual(events.map((e) => e.kind).sort(), ["drop_reason", "status"]);
  assert.equal(events[0].ts, events[1].ts);
  assert.ok(events.find((e) => e.kind === "drop_reason")!.id > events.find((e) => e.kind === "status")!.id);
  assert.deepEqual(historyRows(db.listTaskEvents(t.id)).map((r) => [r.what, r.actor, r.reason]), [["status", "claude", "duplicate"], ["created", "claude", null]]);
});

test("no reason without a drop", () => {
  const open = make();
  assert.equal(db.recordDropReason([open.id], "duplicate"), 0);
  db.updateTask(open.id, { due: "2026-02-02", reviewed: 1 }, { dropReason: "duplicate" });
  assert.ok(!kinds(open.id).some((k) => k.startsWith("drop_reason")));
  // Unknown reasons, unknown ids and junk are ignored.
  const t = make();
  db.updateTask(t.id, { status: "dropped", reviewed: 1 });
  assert.equal(db.recordDropReason([t.id], "because" as never), 0);
  assert.equal(db.recordDropReason([999_999, NaN, 1.5], "done"), 0);
  assert.ok(!kinds(t.id).some((k) => k.startsWith("drop_reason")));
});

test("a bulk drop gets one reason for all; a task taken back meanwhile is skipped", async () => {
  const a = make();
  const b = make();
  const c = make();
  for (const t of [a, b, c]) db.updateTask(t.id, { status: "dropped", reviewed: 1 });
  db.updateTask(c.id, { status: "todo" });
  await tick();
  assert.equal(db.recordDropReason([a.id, b.id, c.id, a.id], "irrelevant"), 2);
  for (const t of [a, b]) assert.equal(kinds(t.id).filter((k) => k === "drop_reason:irrelevant").length, 1);
  assert.ok(!kinds(c.id).some((k) => k.startsWith("drop_reason")));
});

test("a reason is a change the open app notices", async () => {
  const t = make();
  db.updateTask(t.id, { status: "dropped", reviewed: 1 });
  const before = db.changeStamp();
  db.recordDropReason([t.id], "done");
  assert.notEqual(db.changeStamp(), before);
});

test("feedback: dropped Claude tasks, newest first, with reason, project and source kind", async () => {
  const raw = new DatabaseSync(dbFile);
  raw.exec("UPDATE tasks SET status = 'done' WHERE status = 'dropped'"); // a clean slate for this test
  raw.close();
  const dup = make("claude", { source: "meeting 2026-01-12 Website sync", source_ref: "meeting-1" });
  const none = make("claude", { source: "chat #website" });
  const mine = make("me");
  const open = make("claude");
  const back = make("claude");
  // Dropped by Claude itself (with evidence, over MCP): its own choice, not the user's feedback.
  const own = make("claude");
  db.updateTask(own.id, { status: "dropped" }, { actor: "claude", dropReason: "duplicate" });
  const synced = make("claude");
  db.updateTask(synced.id, { status: "dropped" }, { actor: "sync" });
  for (const t of [dup, none, mine, back]) {
    await tick();
    db.updateTask(t.id, { status: "dropped", reviewed: 1 });
  }
  await tick();
  db.recordDropReason([dup.id, mine.id, back.id], "duplicate");
  db.updateTask(back.id, { status: "todo" });
  const rows = db.droppedFeedback();
  assert.deepEqual(rows.map((r) => r.id), [none.id, dup.id]);
  assert.deepEqual(
    rows.map((r) => [r.title, r.project, r.source_kind, r.reason, r.dropped_by, r.created_by]),
    [
      [none.title, "website", "chat", null, "me", "claude"],
      [dup.title, "website", "meeting", "duplicate", "me", "claude"],
    ],
  );
  assert.equal(open.status, "todo");
  assert.deepEqual(db.droppedFeedback({ limit: 1 }).map((r) => r.id), [none.id]);
  assert.deepEqual(db.droppedFeedback({ createdBy: "any" }).map((r) => r.id), [mine.id, none.id, dup.id]);
  // Only drops inside the window count.
  assert.deepEqual(db.droppedFeedback({ since: new Date(Date.now() + 60_000).toISOString() }), []);
  assert.deepEqual(db.droppedFeedback({ until: "2020-01-01" }), []);
});

test("feedback reads the reason of the last drop only", async () => {
  const t = make();
  db.updateTask(t.id, { status: "dropped", reviewed: 1 });
  await tick();
  db.recordDropReason([t.id], "done");
  await tick();
  db.updateTask(t.id, { status: "todo" });
  await tick();
  db.updateTask(t.id, { status: "dropped" });
  const row = () => db.droppedFeedback().find((r) => r.id === t.id)!;
  assert.equal(row().reason, null);
  await tick();
  db.recordDropReason([t.id], "not_mine");
  await tick();
  db.recordDropReason([t.id], "irrelevant");
  assert.equal(row().reason, "irrelevant");
  // Both drops keep their own reason in the drawer.
  assert.deepEqual(
    historyRows(db.listTaskEvents(t.id)).filter((r) => r.value === "dropped").map((r) => r.reason),
    ["irrelevant", "done"],
  );
});

test("the weekly review counts the week's dropped Claude tasks by reason", async () => {
  const raw = new DatabaseSync(dbFile);
  raw.exec("UPDATE tasks SET status = 'done' WHERE status = 'dropped'");
  raw.close();
  const monday = mondayOf(localDate());
  assert.deepEqual(dropReasonStats(monday), { done: 0, not_mine: 0, duplicate: 0, irrelevant: 0, none: 0, total: 0 });
  const [a, b, c, d] = [make(), make(), make(), make()];
  const mine = make("me");
  for (const t of [a, b, c, d, mine]) db.updateTask(t.id, { status: "dropped", reviewed: 1 });
  // Claude's own drops are not the user's reasons.
  db.updateTask(make().id, { status: "dropped" }, { actor: "claude", dropReason: "irrelevant" });
  await tick();
  db.recordDropReason([a.id, b.id, mine.id], "duplicate");
  db.recordDropReason([c.id], "done");
  assert.deepEqual(dropReasonStats(monday), { done: 1, not_mine: 0, duplicate: 2, irrelevant: 0, none: 1, total: 4 });
  // A drop of another week is not this week's.
  const old = new DatabaseSync(dbFile);
  old.prepare("UPDATE task_events SET ts = '2020-01-01T10:00:00.000Z' WHERE task_id = ?").run(a.id);
  old.close();
  assert.equal(dropReasonStats(monday).duplicate, 1);
  assert.equal(dropReasonStats("2019-12-30").duplicate, 1);
});

test("a task title is cut to the shared limit when written; existing tasks are left alone", () => {
  const long = "Summarise " + "the quarterly numbers ".repeat(40);
  const t = db.createTask({ title: long, project: "website", created_by: "claude", source: "meeting Numbers" }).task;
  assert.equal(t.title.length, TASK_TITLE_MAX);
  assert.ok(t.title.endsWith("…") && t.title.startsWith("Summarise the quarterly"));
  // The same over-long title again is the same task, not a second one.
  assert.equal(db.createTask({ title: long, project: "website", created_by: "claude" }).duplicate, true);
  const short = make("me");
  assert.equal(db.updateTask(short.id, { title: "x".repeat(TASK_TITLE_MAX + 50) })!.title.length, TASK_TITLE_MAX);
  assert.equal(db.updateTask(short.id, { title: "y".repeat(TASK_TITLE_MAX) })!.title, "y".repeat(TASK_TITLE_MAX));
  // A task stored before the limit keeps its title through other changes.
  const raw = new DatabaseSync(dbFile);
  raw.prepare("UPDATE tasks SET title = ? WHERE id = ?").run("z".repeat(900), short.id);
  raw.close();
  assert.equal(db.updateTask(short.id, { priority: 1 })!.title.length, 900);
});

test("one line of collected text: no control characters, cut with an ellipsis", () => {
  assert.equal(oneLine("  Reply\nto\tDana\u0000 \u001b[31mnow  ", 140), "Reply to Dana [31mnow");
  assert.equal(oneLine("a".repeat(200), 140)!.length, 140);
  assert.ok(oneLine("a".repeat(200), 140)!.endsWith("…"));
  assert.equal(oneLine("short", 140), "short");
  assert.equal(oneLine(null, 80), null);
  assert.equal(oneLine(" \n ", 80), null);
});
