// Dropped tasks: the list on the Tasks page and "Restore" (lib/dropped.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit();
const db = await import("../lib/db.ts");
const { beforeDrop, beforeDropMany, countDropped, listDropped, restoreDropped } = await import("../lib/dropped.ts");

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

test("the batched read says for every row what the one-row read says", () => {
  const todo = add("Batch: plain to do");
  const doing = add("Batch: in progress");
  db.updateTask(doing.id, { status: "doing" });
  const waiting = add("Batch: waiting on someone", { waiting_on: "Nora Example" });
  // Waiting on nobody: comes back as to do.
  const nobody = add("Batch: waiting on nobody");
  db.updateTask(nobody.id, { status: "waiting" });
  const closed = add("Batch: closed first");
  db.updateTask(closed.id, { status: "done" });
  const twice = add("Batch: dropped twice", { waiting_on: "Theo Sample" });
  const bare = add("Batch: no history");
  for (const x of [todo, doing, waiting, nobody, closed, twice, bare]) db.updateTask(x.id, { status: "dropped" });
  restoreDropped(twice.id);
  db.updateTask(twice.id, { status: "doing" });
  db.updateTask(twice.id, { status: "dropped" });
  db.getDb().prepare("DELETE FROM task_events WHERE task_id = ?").run(bare.id);
  // Two drops in the same millisecond: the later row wins, as in the one-row read.
  const tie = add("Batch: same instant");
  db.updateTask(tie.id, { status: "dropped" });
  const at = (db.getDb().prepare("SELECT ts FROM task_events WHERE task_id = ? AND new_value = 'dropped'").get(tie.id) as { ts: string }).ts;
  db.getDb().prepare("INSERT INTO task_events (task_id, ts, kind, old_value, new_value, actor) VALUES (?, ?, 'status', 'doing', 'dropped', 'me')").run(tie.id, at);
  const open = add("Batch: never dropped");

  const ids = [...listDropped({ limit: 1000 }).map((x) => x.id), open.id, 999999];
  assert.ok(ids.length >= 9);
  const many = beforeDropMany(ids);
  assert.equal(many.size, new Set(ids).size);
  for (const id of ids) assert.deepEqual(many.get(id), beforeDrop(id), `task ${id}`);
  assert.deepEqual(many.get(waiting.id), { status: "waiting", waiting_on: "Nora Example" });
  assert.deepEqual(many.get(nobody.id), { status: "todo", waiting_on: null });
  assert.deepEqual(many.get(twice.id), { status: "doing", waiting_on: null });
  assert.deepEqual(many.get(tie.id), { status: "doing", waiting_on: null });
  assert.equal(beforeDropMany([]).size, 0);
});

test("the batched read takes two queries however many rows there are", () => {
  const ids = listDropped({ limit: 1000 }).map((x) => x.id);
  const handle = db.getDb();
  const prepare = handle.prepare.bind(handle);
  let queries = 0;
  handle.prepare = ((sql: string) => (queries++, prepare(sql))) as typeof handle.prepare;
  try {
    beforeDropMany(ids);
  } finally {
    handle.prepare = prepare;
  }
  assert.ok(ids.length > 2 && queries <= 2, `${queries} queries for ${ids.length} rows`);
});
