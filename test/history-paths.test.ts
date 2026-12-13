// Task history and the other ways a task changes: the weekly review's drops and their undo,
// and the carry-over buttons of "Close the day". Each must leave its lines in task_events.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit();
const db = await import("../lib/db.ts");
const { historyRows } = await import("../lib/history.ts");
const { dropAllStaleTasks, dropStaleTask, staleTasks, undoStaleDrops } = await import("../lib/stale-tasks.ts");
const { carryAllTomorrow, carryOver, closeDay } = await import("../lib/day-close-db.ts");
const { addDays } = await import("../lib/dates.ts");

// The real today (timezone UTC): edits made in a test are stamped with the real clock.
const TODAY = new Date().toISOString().slice(0, 10);
const at = (daysAgo: number) => addDays(TODAY, -daysAgo) + "T12:00:00.000Z";
let n = 0;

/** A triaged task created and last changed `days` days ago, with its "created" line at that time. */
function add(days: number, o: { due?: string; status?: "todo" | "doing" } = {}) {
  const { task } = db.createTask({ title: `Path task ${++n} number ${n * 7}`, project: "website", due: o.due, allow_similar: true });
  const raw = db.getDb();
  raw.prepare("UPDATE tasks SET status = ?, created_at = ?, updated_at = ?, reviewed = 1 WHERE id = ?").run(o.status ?? "todo", at(days), at(days), task.id);
  raw.prepare("UPDATE task_events SET ts = ? WHERE task_id = ?").run(at(days), task.id);
  return task.id;
}
/** Events oldest first, as "kind:old>new" (a note's text left out). */
const log = (id: number) =>
  db
    .listTaskEvents(id)
    .reverse()
    .map((e) => (e.kind === "note" ? "note" : `${e.kind}:${e.old_value ?? ""}>${e.new_value ?? ""}`));
const pause = () => new Promise((r) => setTimeout(r, 5));

test("dropping an old undated task in the weekly review is in its history", () => {
  const id = add(12);
  assert.ok(dropStaleTask(id, TODAY));
  assert.deepEqual(log(id), ["created:>todo", "status:todo>dropped", "note"]);
  const [dropped] = db.listTaskEvents(id);
  assert.equal(dropped.actor, "me");
  assert.equal(dropped.ts, db.getTask(id)!.updated_at);
  // Read as one line: the drop, not the drop and its note.
  assert.deepEqual(historyRows(db.listTaskEvents(id)).map((r) => `${r.what}:${r.value ?? ""}`), ["status:dropped", "created:todo"]);
});

test("'drop all' writes the same lines for every task it drops, and none for the rest", () => {
  const old = [add(45), add(40, { status: "doing" })];
  const recent = add(10);
  const dropped = dropAllStaleTasks(TODAY, 30, [...old, recent]);
  assert.deepEqual(dropped.map((d) => d.id).sort(), [...old].sort());
  assert.deepEqual(log(old[0]), ["created:>todo", "status:todo>dropped", "note"]);
  assert.deepEqual(log(old[1]), ["created:>todo", "status:doing>dropped", "note"]);
  assert.deepEqual(log(recent), ["created:>todo"]);
});

test("undo of a drop says the task came back, keeps the history in order and puts the last-change time back", async () => {
  const id = add(20);
  const before = db.getTask(id)!.updated_at;
  const drop = dropStaleTask(id, TODAY)!;
  await pause();
  assert.equal(undoStaleDrops([drop]), 1);
  const task = db.getTask(id)!;
  // The task is as old as it was (so it is listed again) …
  assert.equal(task.updated_at, before);
  assert.ok(staleTasks(TODAY).some((t) => t.id === id));
  // … and the history keeps both steps at the time they happened, never at the restored time.
  assert.deepEqual(log(id), ["created:>todo", "status:todo>dropped", "note", "status:dropped>todo", "note"]);
  const events = db.listTaskEvents(id);
  assert.ok(events[0].ts > events[2].ts, "the undo is after the drop");
  assert.ok(events[2].ts > before, "the drop is after the last change before it");
  assert.deepEqual(historyRows(events).map((r) => `${r.what}:${r.value ?? ""}`), ["status:todo", "status:dropped", "created:todo"]);
  // An undo that no longer applies writes nothing.
  assert.equal(undoStaleDrops([drop]), 0);
  assert.equal(db.listTaskEvents(id).length, 5);
});

test("the carry-over buttons of Close the day are in the history", () => {
  const tomorrow = add(3, { due: TODAY });
  const picked = add(3, { due: addDays(TODAY, -1) });
  const undated = add(3, { due: TODAY });
  const drop = add(3, { due: TODAY, status: "doing" });
  assert.ok(carryOver(tomorrow, "tomorrow", TODAY));
  assert.ok(carryOver(picked, "date", TODAY, addDays(TODAY, 5)));
  assert.ok(carryOver(undated, "undated", TODAY));
  assert.ok(carryOver(drop, "drop", TODAY));
  assert.equal(log(tomorrow).length, 2);
  assert.match(log(tomorrow)[1], new RegExp(`^due:${TODAY}>\\d{4}-\\d{2}-\\d{2}$`));
  assert.deepEqual(log(picked), ["created:>todo", `due:${addDays(TODAY, -1)}>${addDays(TODAY, 5)}`]);
  assert.deepEqual(log(undated), ["created:>todo", `due:${TODAY}>`]);
  assert.deepEqual(log(drop), ["created:>todo", "status:doing>dropped", "note"]);
  for (const id of [tomorrow, picked, undated, drop]) assert.equal(db.listTaskEvents(id)[0].actor, "me");
  // A button that changes nothing (the task is no longer left over) writes nothing.
  assert.equal(carryOver(picked, "tomorrow", TODAY), false);
  assert.equal(log(picked).length, 2);
});

test("'All to tomorrow' writes one due line per task; closing the day itself changes no task", () => {
  const ids = [add(2, { due: TODAY }), add(2, { due: addDays(TODAY, -2) })];
  const events = () => Number((db.getDb().prepare("SELECT COUNT(*) AS c FROM task_events").get() as { c: number }).c);
  assert.equal(carryAllTomorrow(TODAY), 2);
  for (const id of ids) assert.deepEqual(log(id).map((l) => l.split(":")[0]), ["created", "due"]);
  const n = events();
  closeDay(TODAY, "A good day");
  assert.equal(events(), n);
});
