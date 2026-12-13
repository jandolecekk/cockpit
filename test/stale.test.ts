import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit();
const db = await import("../lib/db.ts");
const { DROP_ALL_DAYS, STALE_DAYS, STALE_HINT_MIN, daysApart, groupStale, idleSince, isStale, staleDropNote, staleHintCount, undoStaleDropPatch } = await import("../lib/stale.ts");
const { dropAllStaleTasks, dropStaleTask, staleTasks, undoStaleDrops } = await import("../lib/stale-tasks.ts");
const { addDays } = await import("../lib/dates.ts");

// The real today (timezone UTC), because edits made in a test are stamped with the real clock.
const TODAY = new Date().toISOString().slice(0, 10);
const ago = (days: number) => addDays(TODAY, -days);
const NOTE = (days: number) => `[dropped ${TODAY}] weekly review: no due date, untouched for ${days} days`;
let n = 0;

/** A triaged task created and last changed `days` days ago (at noon UTC). */
function add(days: number, o: { project?: string; due?: string; status?: "todo" | "doing" | "waiting" | "done" | "dropped"; reviewed?: number; notes?: string; touched?: number } = {}) {
  const { task } = db.createTask({ title: `Task ${++n} from ${days} days ago`, project: o.project, due: o.due, allow_similar: true });
  if (o.status || o.notes) db.updateTask(task.id, { status: o.status, notes: o.notes });
  const at = (d: number) => ago(d) + "T12:00:00.000Z";
  db.getDb().prepare("UPDATE tasks SET created_at = ?, updated_at = ?, reviewed = ? WHERE id = ?").run(at(days), at(o.touched ?? days), o.reviewed ?? 1, task.id);
  return task.id;
}
const clear = () => db.getDb().prepare("DELETE FROM tasks").run(); // test data only; the app never deletes
const count = () => Number((db.getDb().prepare("SELECT COUNT(*) AS c FROM tasks").get() as { c: number }).c);

test("the thresholds: over a week is old, over 30 days can go at once, Today speaks up from five", () => {
  assert.equal(STALE_DAYS, 7);
  assert.equal(DROP_ALL_DAYS, 30);
  assert.equal(STALE_HINT_MIN, 5);
  assert.equal(daysApart("2026-12-04", "2026-12-11"), 7);
  assert.equal(daysApart("2026-11-30", "2026-12-01"), 1);
  assert.equal(staleHintCount(0), 0);
  assert.equal(staleHintCount(4), 0);
  assert.equal(staleHintCount(5), 5);
  assert.equal(staleHintCount(12), 12);
});

test("a task has sat since the later of its creation and its last change", () => {
  assert.equal(idleSince("2026-11-01", "2026-12-10"), "2026-12-10");
  assert.equal(idleSince("2026-11-01", "2026-11-01"), "2026-11-01");
  assert.equal(idleSince("2026-11-01", null), "2026-11-01");
  assert.equal(idleSince("2026-11-01", "2026-10-01"), "2026-11-01");
});

test("old means untouched for more than 7 days, open, undated and triaged", () => {
  const todo = { status: "todo", due: null, reviewed: 1 };
  assert.equal(isStale(todo, ago(7), TODAY), false); // exactly a week is not over a week
  assert.equal(isStale(todo, ago(8), TODAY), true);
  assert.equal(isStale({ ...todo, status: "doing" }, ago(8), TODAY), true);
  assert.equal(isStale({ ...todo, due: "2099-01-01" }, ago(40), TODAY), false);
  assert.equal(isStale({ ...todo, reviewed: 0 }, ago(40), TODAY), false); // triage first
  for (const status of ["waiting", "done", "dropped"]) assert.equal(isStale({ ...todo, status }, ago(40), TODAY), false);
  assert.equal(isStale(todo, ago(30), TODAY, DROP_ALL_DAYS), false);
  assert.equal(isStale(todo, ago(31), TODAY, DROP_ALL_DAYS), true);
  // Created 40 days ago, changed today: it has sat since today.
  assert.equal(isStale(todo, idleSince(ago(40), TODAY), TODAY), false);
});

test("the query lists them longest untouched first with their age, and nothing else", () => {
  clear();
  const week = add(7);
  const eight = add(8, { project: "website" });
  const old = add(40, { project: "hiring" });
  const doing = add(12, { status: "doing" });
  const edited = add(60, { touched: 9 }); // old, but changed 9 days ago: 9 days is its age
  const recent = add(60, { touched: 2 });
  add(20, { due: "2099-01-01" });
  add(20, { status: "waiting" }); // parking sets a follow-up date
  add(20, { status: "done" });
  add(20, { status: "dropped" });
  add(20, { reviewed: 0 });
  add(1);
  const list = staleTasks(TODAY);
  assert.deepEqual(list.map((x) => x.id), [old, doing, edited, eight]);
  assert.deepEqual(list.map((x) => x.age), [40, 12, 9, 8]);
  assert.ok(!list.some((x) => x.id === week || x.id === recent));
  assert.deepEqual(staleTasks(TODAY, DROP_ALL_DAYS).map((x) => x.id), [old]);
});

test("taking the date off an old task today does not make it old and undated", () => {
  clear();
  const id = add(40, { due: ago(1) });
  db.updateTask(id, { due: null }); // "No date" in the drawer or when closing the day
  assert.deepEqual(staleTasks(TODAY), []);
  assert.equal(dropStaleTask(id, TODAY), null);
  assert.deepEqual(dropAllStaleTasks(TODAY), []);
  const task = db.getTask(id)!;
  assert.equal(task.status, "todo");
  assert.equal(task.notes, null);
  // A week and a day later, untouched, it is: 8 days, not 48.
  const later = addDays(TODAY, 8);
  assert.deepEqual(staleTasks(later).map((x) => [x.id, x.age]), [[id, 8]]);
  assert.deepEqual(staleTasks(later, DROP_ALL_DAYS), []);
});

test("grouped by project in the order of the first task, no project last", () => {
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

test("drop keeps the task as dropped with a truthful dated note, and says what it was", () => {
  clear();
  const id = add(40, { notes: "Asked in the review.", touched: 15, status: "doing" });
  const updated = db.getTask(id)!.updated_at;
  assert.deepEqual(dropStaleTask(id, TODAY), { id, status: "doing", updated_at: updated });
  const task = db.getTask(id)!;
  assert.equal(task.status, "dropped");
  assert.equal(task.notes, `Asked in the review.\n${NOTE(15)}`); // from the last change, not from its creation
  assert.equal(staleDropNote(null, TODAY, 9), NOTE(9));
  assert.equal(dropStaleTask(id, TODAY), null); // already dropped: nothing more to do
  assert.equal(db.getTask(id)!.notes, task.notes);
});

test("drop leaves a task that is no longer old and undated", () => {
  clear();
  const dated = add(15);
  db.updateTask(dated, { due: TODAY }); // planned in another window meanwhile
  const fresh = add(3);
  assert.equal(dropStaleTask(dated, TODAY), null);
  assert.equal(dropStaleTask(fresh, TODAY), null);
  assert.equal(dropStaleTask(999999, TODAY), null);
  assert.equal(db.getTask(dated)!.status, "todo");
  assert.equal(db.getTask(fresh)!.status, "todo");
});

test("drop all takes only what is older than 30 days", () => {
  clear();
  const a = add(31);
  const b = add(90, { project: "website" });
  const keep = [add(30), add(12), add(45, { due: "2099-01-01" }), add(45, { status: "waiting" }), add(45, { touched: 3 })];
  assert.deepEqual(dropAllStaleTasks(TODAY).map((d) => d.id).sort(), [a, b].sort());
  for (const id of [a, b]) {
    assert.equal(db.getTask(id)!.status, "dropped");
    assert.match(db.getTask(id)!.notes!, /weekly review: no due date, untouched for \d+ days$/);
  }
  for (const id of keep) assert.notEqual(db.getTask(id)!.status, "dropped");
  assert.deepEqual(dropAllStaleTasks(TODAY), []);
  assert.equal(count(), 7); // nothing deleted
});

test("drop all takes only the rows the page showed that are still old now", () => {
  clear();
  const shown = [add(40), add(50), add(60), add(70)];
  // Between rendering the page and confirming:
  db.updateTask(shown[1], { due: TODAY }); // one was planned
  db.updateTask(shown[2], { notes: "Still wanted." }); // one was edited
  const appeared = add(80); // and one more became eligible that the user never saw
  const dropped = dropAllStaleTasks(TODAY, DROP_ALL_DAYS, [...shown, 999999]);
  assert.deepEqual(dropped.map((d) => d.id).sort(), [shown[0], shown[3]].sort());
  assert.equal(db.getTask(shown[1])!.status, "todo");
  assert.equal(db.getTask(shown[2])!.status, "todo");
  assert.equal(db.getTask(appeared)!.status, "todo");
  assert.deepEqual(dropAllStaleTasks(TODAY, DROP_ALL_DAYS, []), []); // an empty list drops nothing
  assert.equal(db.getTask(appeared)!.status, "todo");
});

test("undo puts every dropped task back as it was, and it is still old", () => {
  clear();
  const a = add(40, { notes: "Keep me." });
  const b = add(50, { status: "doing" });
  const before = [a, b].map((id) => db.getTask(id)!);
  const drops = dropAllStaleTasks(TODAY, DROP_ALL_DAYS, [a, b]);
  assert.equal(drops.length, 2);
  assert.equal(undoStaleDrops(drops), 2);
  for (const was of before) {
    const now = db.getTask(was.id)!;
    assert.equal(now.status, was.status);
    assert.equal(now.notes, was.notes);
    assert.equal(now.updated_at, was.updated_at);
  }
  assert.deepEqual(staleTasks(TODAY).map((x) => x.id), [b, a]);
  assert.equal(undoStaleDrops(drops), 0); // a second undo has nothing to do
  // One row's drop undoes the same way.
  const one = dropStaleTask(a, TODAY)!;
  assert.equal(undoStaleDrops([one]), 1);
  assert.equal(db.getTask(a)!.notes, "Keep me.");
});

test("undo never overwrites a newer change or trusts what the browser sends back", () => {
  clear();
  const reopened = add(40);
  const other = add(40);
  const [d] = dropAllStaleTasks(TODAY, DROP_ALL_DAYS, [reopened]);
  db.updateTask(reopened, { status: "todo", notes: "Reopened by hand." });
  assert.equal(undoStaleDrops([d]), 0);
  assert.equal(db.getTask(reopened)!.notes, "Reopened by hand.");
  // A task dropped some other way is not ours to restore.
  db.updateTask(other, { status: "dropped", notes: "[dropped] by hand" });
  assert.equal(undoStaleDrops([{ id: other, status: "todo", updated_at: d.updated_at }]), 0);
  assert.equal(undoStaleDropPatch({ status: "dropped", notes: NOTE(40) }, { status: "done" as never })!.status, "todo");
  assert.equal(undoStaleDropPatch({ status: "dropped", notes: NOTE(40) }, { status: "doing" })!.notes, null);
  assert.equal(undoStaleDropPatch({ status: "todo", notes: NOTE(40) }, { status: "todo" }), null);
  assert.equal(undoStaleDrops([null as never, { id: 1.5 } as never, "x" as never]), 0);
  // A time in the future or nonsense is not written back.
  const c = add(40);
  const [dc] = dropAllStaleTasks(TODAY, DROP_ALL_DAYS, [c]);
  assert.equal(undoStaleDrops([{ ...dc, updated_at: "2999-01-01T00:00:00.000Z" }]), 1);
  assert.ok(db.getTask(c)!.updated_at < "2999");
});
