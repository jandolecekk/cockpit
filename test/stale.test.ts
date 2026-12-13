import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit();
const db = await import("../lib/db.ts");
const { DROP_ALL_DAYS, STALE_DAYS, STALE_HINT_MIN, daysApart, groupStale, isStale, staleDropNote, staleHintCount } = await import("../lib/stale.ts");
const { dropAllStaleTasks, dropStaleTask, staleTasks } = await import("../lib/stale-tasks.ts");
const { addDays } = await import("../lib/dates.ts");

const TODAY = "2026-12-11";
let n = 0;

/** A triaged task created `days` days before TODAY (at noon UTC; the test timezone is UTC). */
function add(days: number, o: { project?: string; due?: string; status?: "todo" | "doing" | "waiting" | "done" | "dropped"; reviewed?: number; notes?: string } = {}) {
  const { task } = db.createTask({ title: `Task ${++n} from ${days} days ago`, project: o.project, due: o.due, allow_similar: true });
  if (o.status || o.notes) db.updateTask(task.id, { status: o.status, notes: o.notes });
  const at = addDays(TODAY, -days) + "T12:00:00.000Z";
  db.getDb().prepare("UPDATE tasks SET created_at = ?, reviewed = ? WHERE id = ?").run(at, o.reviewed ?? 1, task.id);
  return task.id;
}
const clear = () => db.getDb().prepare("DELETE FROM tasks").run(); // test data only; the app never deletes

test("the thresholds: over a week is old, over 30 days can go at once, Today speaks up from five", () => {
  assert.equal(STALE_DAYS, 7);
  assert.equal(DROP_ALL_DAYS, 30);
  assert.equal(STALE_HINT_MIN, 5);
  assert.equal(daysApart("2026-12-04", TODAY), 7);
  assert.equal(daysApart("2026-11-30", "2026-12-01"), 1);
  assert.equal(staleHintCount(0), 0);
  assert.equal(staleHintCount(4), 0);
  assert.equal(staleHintCount(5), 5);
  assert.equal(staleHintCount(12), 12);
});

test("old means more than 7 days, open, undated and triaged", () => {
  const todo = { status: "todo", due: null, reviewed: 1 };
  assert.equal(isStale(todo, addDays(TODAY, -7), TODAY), false); // exactly a week is not over a week
  assert.equal(isStale(todo, addDays(TODAY, -8), TODAY), true);
  assert.equal(isStale({ ...todo, status: "doing" }, addDays(TODAY, -8), TODAY), true);
  assert.equal(isStale({ ...todo, due: "2026-12-20" }, addDays(TODAY, -40), TODAY), false);
  assert.equal(isStale({ ...todo, reviewed: 0 }, addDays(TODAY, -40), TODAY), false); // triage first
  for (const status of ["waiting", "done", "dropped"]) assert.equal(isStale({ ...todo, status }, addDays(TODAY, -40), TODAY), false);
  assert.equal(isStale(todo, addDays(TODAY, -30), TODAY, DROP_ALL_DAYS), false);
  assert.equal(isStale(todo, addDays(TODAY, -31), TODAY, DROP_ALL_DAYS), true);
});

test("the query lists them oldest first with their age, and nothing else", () => {
  clear();
  const week = add(7);
  const eight = add(8, { project: "website" });
  const old = add(40, { project: "hiring" });
  const doing = add(12, { status: "doing" });
  add(20, { due: "2026-12-30" });
  add(20, { status: "waiting" }); // parking sets a follow-up date
  add(20, { status: "done" });
  add(20, { status: "dropped" });
  add(20, { reviewed: 0 });
  add(1);
  const list = staleTasks(TODAY);
  assert.deepEqual(list.map((x) => x.id), [old, doing, eight]);
  assert.deepEqual(list.map((x) => x.age), [40, 12, 8]);
  assert.ok(!list.some((x) => x.id === week));
  assert.deepEqual(staleTasks(TODAY, DROP_ALL_DAYS).map((x) => x.id), [old]);
});

test("grouped by project in the order of the oldest task, no project last", () => {
  const groups = groupStale([
    { id: 1, project: null },
    { id: 2, project: "hiring" },
    { id: 3, project: "website" },
    { id: 4, project: "hiring" },
    { id: 5, project: "" },
  ]);
  assert.deepEqual(groups.map((g) => g.slug), ["hiring", "website", null]);
  assert.deepEqual(groups.map((g) => g.tasks.map((x) => x.id)), [[2, 4], [3], [1, 5]]);
  assert.deepEqual(groupStale([]), []);
});

test("drop keeps the task as dropped with a dated note after the notes it had", () => {
  clear();
  const id = add(15, { notes: "Asked in the review." });
  assert.equal(dropStaleTask(id, TODAY), true);
  const task = db.getTask(id)!;
  assert.equal(task.status, "dropped");
  assert.equal(task.notes, `Asked in the review.\n[dropped ${TODAY}] weekly review: no due date for 15 days`);
  assert.equal(staleDropNote(null, TODAY, 9), `[dropped ${TODAY}] weekly review: no due date for 9 days`);
  assert.equal(dropStaleTask(id, TODAY), false); // already dropped: nothing more to do
  assert.equal(db.getTask(id)!.notes, task.notes);
});

test("drop leaves a task that is no longer old and undated", () => {
  clear();
  const dated = add(15);
  db.updateTask(dated, { due: TODAY }); // planned in another window meanwhile
  const fresh = add(3);
  assert.equal(dropStaleTask(dated, TODAY), false);
  assert.equal(dropStaleTask(fresh, TODAY), false);
  assert.equal(dropStaleTask(999999, TODAY), false);
  assert.equal(db.getTask(dated)!.status, "todo");
  assert.equal(db.getTask(fresh)!.status, "todo");
});

test("drop all takes only what is older than 30 days", () => {
  clear();
  const a = add(31);
  const b = add(90, { project: "website" });
  const keep = [add(30), add(12), add(45, { due: "2026-12-20" }), add(45, { status: "waiting" })];
  assert.equal(dropAllStaleTasks(TODAY), 2);
  for (const id of [a, b]) {
    assert.equal(db.getTask(id)!.status, "dropped");
    assert.match(db.getTask(id)!.notes!, /weekly review: no due date for \d+ days$/);
  }
  for (const id of keep) assert.notEqual(db.getTask(id)!.status, "dropped");
  assert.equal(dropAllStaleTasks(TODAY), 0);
  assert.equal(db.getDb().prepare("SELECT COUNT(*) AS c FROM tasks").get()!.c, 6); // nothing deleted
});
