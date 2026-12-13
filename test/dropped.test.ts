// Dropped tasks: the list on the Tasks page and "Restore" (lib/dropped.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit();
const db = await import("../lib/db.ts");
const { beforeDrop, countDropped, listDropped, restoreDropped } = await import("../lib/dropped.ts");

const add = (title: string, extra: Partial<Parameters<typeof db.createTask>[0]> = {}) => db.createTask({ title, created_by: "me", ...extra }).task;

test("a restored task goes back to the open status it was dropped from", () => {
  const todo = add("Write the launch note");
  const doing = add("Draft the pricing page");
  db.updateTask(doing.id, { status: "doing" });
  db.updateTask(todo.id, { status: "dropped" });
  db.updateTask(doing.id, { status: "dropped" });

  assert.equal(beforeDrop(doing.id).status, "doing");
  assert.equal(restoreDropped(doing.id)!.status, "doing");
  assert.equal(restoreDropped(todo.id)!.status, "todo");
  // The history keeps both steps.
  assert.deepEqual(
    db.listTaskEvents(doing.id, 10, "status").map((e) => [e.old_value, e.new_value]),
    [["dropped", "doing"], ["doing", "dropped"], ["todo", "doing"]],
  );
});

test("a waiting task comes back waiting on the same person, with its follow-up date", () => {
  const task = add("Get the contract back", { waiting_on: "Nora Example" });
  assert.equal(db.getTask(task.id)!.status, "waiting");
  const due = db.getTask(task.id)!.due;
  db.updateTask(task.id, { status: "dropped" });
  assert.equal(db.getTask(task.id)!.waiting_on, null);

  const back = restoreDropped(task.id)!;
  assert.equal(back.status, "waiting");
  assert.equal(back.waiting_on, "Nora Example");
  assert.equal(back.due, due);
});

test("without a usable history the task returns to to do", () => {
  const task = add("Old task from before the history");
  db.updateTask(task.id, { status: "dropped" });
  db.getDb().prepare("DELETE FROM task_events WHERE task_id = ?").run(task.id);
  assert.deepEqual(beforeDrop(task.id), { status: "todo", waiting_on: null });
  assert.equal(restoreDropped(task.id)!.status, "todo");

  // A drop from "done" (closed, then dropped) does not reopen as done.
  const closed = add("Closed, then dropped");
  db.updateTask(closed.id, { status: "done" });
  db.updateTask(closed.id, { status: "dropped" });
  const again = restoreDropped(closed.id)!;
  assert.equal(again.status, "todo");
  assert.equal(again.done_at, null);
});

test("the newest drop counts when a task was dropped twice", () => {
  const task = add("Dropped twice");
  db.updateTask(task.id, { status: "dropped" });
  restoreDropped(task.id);
  db.updateTask(task.id, { status: "doing" });
  db.updateTask(task.id, { status: "dropped" });
  assert.equal(restoreDropped(task.id)!.status, "doing");
});

test("restore leaves a task that is not dropped alone, never deletes and ignores bad ids", () => {
  const task = add("Still open");
  const before = db.getTask(task.id)!;
  assert.deepEqual(restoreDropped(task.id), before);
  assert.equal(db.listTaskEvents(task.id).length, 1);
  assert.equal(restoreDropped(999999), null);
  assert.equal(restoreDropped(1.5), null);
  assert.equal(restoreDropped(Number("abc")), null);
});

test("the list has the dropped tasks only, most recently dropped first, with the drop time", () => {
  db.upsertProject({ slug: "website", name: "Website" });
  const total = () => (db.getDb().prepare("SELECT COUNT(*) AS n FROM tasks").get() as { n: number }).n;
  const a = add("First to go", { project: "website" });
  const b = add("Second to go");
  const all = total();
  db.updateTask(a.id, { status: "dropped" });
  db.getDb().prepare("UPDATE task_events SET ts = '2026-01-05T10:00:00.000Z' WHERE task_id = ? AND new_value = 'dropped'").run(a.id);
  db.updateTask(b.id, { status: "dropped" });

  const list = listDropped();
  assert.deepEqual(list.map((x) => x.id), [b.id, a.id]);
  assert.equal(list[1].dropped_at, "2026-01-05T10:00:00.000Z");
  assert.equal(countDropped(), 2);
  assert.deepEqual(listDropped({ project: "website" }).map((x) => x.id), [a.id]);
  assert.equal(countDropped("website"), 1);
  assert.equal(listDropped({ limit: 1 }).length, 1);

  restoreDropped(b.id);
  assert.deepEqual(listDropped().map((x) => x.id), [a.id]);
  assert.equal(total(), all);
});
