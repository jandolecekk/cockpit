// Recurring tasks: the date math of every rule, and the series in the database. A recurring task
// set to done gets its next occurrence in the same write; a drop stops the series; reopening takes
// back an untouched next occurrence; a sync's undo and redo keep the series consistent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit();
const db = await import("../lib/db.ts");
const { historyRows } = await import("../lib/history.ts");
const { addMonths, isRecurrence, nextDue, RECURRENCES } = await import("../lib/recurrence.ts");
const { localDate } = await import("../lib/config.ts");
const { addDays } = await import("../lib/dates.ts");

const today = localDate();
const successors = (id: number) =>
  db.getDb().prepare("SELECT * FROM tasks WHERE recurs_from = ? ORDER BY id").all(id).map((r) => ({ ...(r as object) }) as import("../lib/db.ts").Task);
const kinds = (id: number) => db.listTaskEvents(id).reverse().map((e) => `${e.kind}:${e.new_value}`);
let k = 0;
const project = () => `series-${++k}`;

// ---------- date math (2030-01-01 is a Tuesday) ----------

test("the rules and their names", () => {
  assert.deepEqual([...RECURRENCES], ["daily", "weekdays", "weekly", "monthly", "yearly"]);
  for (const r of RECURRENCES) assert.ok(isRecurrence(r));
  for (const x of ["", "hourly", null, undefined, 7, "Daily"]) assert.equal(isRecurrence(x), false);
});

test("daily: the next day, and never today or earlier", () => {
  assert.equal(nextDue("daily", "2030-01-10", "2030-01-01"), "2030-01-11");
  assert.equal(nextDue("daily", "2030-01-10", "2030-01-10"), "2030-01-11");
  assert.equal(nextDue("daily", "2030-01-09", "2030-01-10"), "2030-01-11"); // ticked off overdue: tomorrow
  assert.equal(nextDue("daily", "2029-12-01", "2030-01-10"), "2030-01-11");
});

test("weekdays: skips Saturday and Sunday", () => {
  assert.equal(nextDue("weekdays", "2030-01-02", "2030-01-01"), "2030-01-03"); // Wed → Thu
  assert.equal(nextDue("weekdays", "2030-01-04", "2030-01-01"), "2030-01-07"); // Fri → Mon
  assert.equal(nextDue("weekdays", "2030-01-05", "2030-01-01"), "2030-01-07"); // Sat → Mon
  assert.equal(nextDue("weekdays", "2030-01-06", "2030-01-01"), "2030-01-07"); // Sun → Mon
  // Past due: the first weekday after today.
  assert.equal(nextDue("weekdays", "2029-12-02", "2030-01-05"), "2030-01-07"); // today Saturday → Monday
  assert.equal(nextDue("weekdays", "2029-12-02", "2030-01-06"), "2030-01-07"); // today Sunday → Monday
  assert.equal(nextDue("weekdays", "2029-12-02", "2030-01-08"), "2030-01-09"); // today Tuesday → Wednesday
  assert.equal(nextDue("weekdays", "2030-01-03", "2030-01-04"), "2030-01-07"); // Thursday's, done on Friday → Monday
});

test("weekly: a week later, and a late one stays on its weekday", () => {
  assert.equal(nextDue("weekly", "2030-01-07", "2030-01-01"), "2030-01-14");
  assert.equal(nextDue("weekly", "2029-12-03", "2030-01-09"), "2030-01-14"); // Mondays stay Mondays
  assert.equal(nextDue("weekly", "2029-12-03", "2030-01-07"), "2030-01-14"); // today is a Monday: the next one
  assert.equal(nextDue("weekly", "2030-01-07", "2030-01-14"), "2030-01-21");
  assert.equal(nextDue("weekly", "2030-01-07", "2030-01-13"), "2030-01-14");
});

test("monthly: the same day of the month, clamped to the month's last day", () => {
  assert.equal(nextDue("monthly", "2030-01-15", "2030-01-01"), "2030-02-15");
  assert.equal(nextDue("monthly", "2030-01-31", "2030-01-01"), "2030-02-28");
  assert.equal(nextDue("monthly", "2032-01-31", "2032-01-01"), "2032-02-29"); // leap year
  assert.equal(nextDue("monthly", "2030-03-31", "2030-01-01"), "2030-04-30");
  assert.equal(nextDue("monthly", "2030-12-31", "2030-01-01"), "2031-01-31"); // over the year end
  // Late: counted from the due date with its own day, so the 31st does not drift to the 28th.
  assert.equal(nextDue("monthly", "2030-01-31", "2030-04-10"), "2030-04-30");
  assert.equal(nextDue("monthly", "2030-01-31", "2030-05-01"), "2030-05-31");
  assert.equal(nextDue("monthly", "2029-11-15", "2030-01-14"), "2030-01-15");
  assert.equal(nextDue("monthly", "2029-11-15", "2030-01-15"), "2030-02-15"); // not today: the next one
});

test("yearly: the same date next year; 29 February becomes the 28th", () => {
  assert.equal(nextDue("yearly", "2030-03-10", "2030-01-01"), "2031-03-10");
  assert.equal(nextDue("yearly", "2032-02-29", "2032-01-01"), "2033-02-28");
  assert.equal(nextDue("yearly", "2027-06-01", "2030-01-10"), "2030-06-01");
  assert.equal(nextDue("yearly", "2028-02-29", "2030-03-01"), "2031-02-28");
  assert.equal(nextDue("yearly", "2029-01-10", "2030-01-10"), "2031-01-10");
});

test("a due date that is no real date counts as none", () => {
  assert.equal(nextDue("daily", "2026-13-01", "2030-01-04"), "2030-01-05");
  assert.equal(nextDue("monthly", "2030-02-30", "2030-01-31"), "2030-02-28");
  assert.equal(nextDue("weekly", "not a date", "2030-01-04"), "2030-01-11");
});

test("no due date: the rule's first date after today", () => {
  assert.equal(nextDue("daily", null, "2030-01-04"), "2030-01-05");
  assert.equal(nextDue("weekdays", null, "2030-01-04"), "2030-01-07"); // Friday → Monday
  assert.equal(nextDue("weekly", null, "2030-01-04"), "2030-01-11");
  assert.equal(nextDue("monthly", null, "2030-01-31"), "2030-02-28");
  assert.equal(nextDue("yearly", null, "2030-01-04"), "2031-01-04");
});

test("addMonths clamps and crosses years both ways", () => {
  assert.equal(addMonths("2030-01-31", 1), "2030-02-28");
  assert.equal(addMonths("2030-11-30", 3), "2031-02-28");
  assert.equal(addMonths("2030-03-31", -1), "2030-02-28");
  assert.equal(addMonths("2030-02-28", 1, 31), "2030-03-31");
});

// ---------- the series in the database ----------

test("done creates the next occurrence in the same write, with its history", () => {
  const p = project();
  const due = addDays(today, 2);
  const task = db.createTask({ title: "Send the weekly report", project: p, priority: 1, due, notes: "Use the template", created_by: "claude", source: "meeting Team sync", source_ref: "meeting-1", recurrence: "weekly" }).task;
  assert.equal(task.recurrence, "weekly");
  assert.equal(task.recurs_from, null);
  const done = db.updateTask(task.id, { status: "done", notes: "Use the template\n[done 2030-01-01 by Claude] sent" }, { actor: "claude" })!;
  assert.equal(done.status, "done");
  const [next] = successors(task.id);
  assert.ok(next, "a next occurrence");
  assert.equal(successors(task.id).length, 1);
  assert.equal(next.title, task.title);
  assert.equal(next.project, p);
  assert.equal(next.priority, 1);
  assert.equal(next.notes, "Use the template", "notes as before the close, without its evidence line");
  assert.equal(next.recurrence, "weekly");
  assert.equal(next.status, "todo");
  assert.equal(next.created_by, "claude");
  assert.equal(next.reviewed, 1, "the series was accepted already: not new again");
  assert.equal(next.source, "meeting Team sync");
  assert.equal(next.due, addDays(due, 7));
  assert.equal(next.sync_id, null);
  assert.deepEqual(kinds(next.id), ["created:todo", "repeat:spawned"]);
  assert.ok(db.listTaskEvents(next.id).every((e) => e.actor === "claude"), "written as whoever closed the one before");
  // The drawer reads the two lines as one: created as the next repeat.
  assert.deepEqual(historyRows(db.listTaskEvents(next.id)).map((r) => `${r.what}:${r.value}`), ["repeat:spawned"]);
  // Done again in another write: nothing more.
  db.updateTask(task.id, { notes: "edited" });
  assert.equal(successors(task.id).length, 1);
});

test("a late task's next occurrence is after today; one without a date gets the first after today", () => {
  const late = db.createTask({ title: "Water the plants", project: project(), due: addDays(today, -10), created_by: "me", recurrence: "daily" }).task;
  db.updateTask(late.id, { status: "done" });
  assert.equal(successors(late.id)[0].due, addDays(today, 1));
  const bad = db.createTask({ title: "Check the mailbox", project: project(), due: "2026-13-01", created_by: "me", recurrence: "daily" }).task;
  assert.equal(db.updateTask(bad.id, { status: "done" })!.status, "done", "an invalid date does not stop the close");
  assert.equal(successors(bad.id)[0].due, addDays(today, 1));
  const undated = db.createTask({ title: "Back up the laptop", project: project(), created_by: "me", recurrence: "weekly" }).task;
  db.updateTask(undated.id, { status: "done" });
  assert.equal(successors(undated.id)[0].due, addDays(today, 7));
});

test("the next occurrence goes on: done again makes the one after it", () => {
  const first = db.createTask({ title: "Pay the rent", project: project(), due: addDays(today, 1), created_by: "me", recurrence: "monthly" }).task;
  db.updateTask(first.id, { status: "done" });
  const second = successors(first.id)[0];
  db.updateTask(second.id, { status: "done" });
  const third = successors(second.id)[0];
  assert.ok(third);
  assert.equal(third.recurs_from, second.id);
  assert.equal(third.due, nextDue("monthly", second.due, today));
});

test("dropped stops the series; a task without a rule never repeats", () => {
  const rec = db.createTask({ title: "Stand-up notes", project: project(), due: today, created_by: "me", recurrence: "weekdays" }).task;
  db.updateTask(rec.id, { status: "dropped" });
  assert.equal(successors(rec.id).length, 0);
  const once = db.createTask({ title: "File the invoice", project: project(), due: today, created_by: "me" }).task;
  db.updateTask(once.id, { status: "done" });
  assert.equal(successors(once.id).length, 0);
});

test("a task created as done with a rule starts its series at once", () => {
  const t = db.createTask({ title: "Read the newsletter", project: project(), due: today, status: "done", created_by: "me", recurrence: "weekly" }).task;
  assert.equal(successors(t.id).length, 1);
});

test("the rule is changed, stopped and validated, with history", () => {
  const t = db.createTask({ title: "Clean the inbox", project: project(), created_by: "me" }).task;
  db.updateTask(t.id, { recurrence: "daily" });
  db.updateTask(t.id, { recurrence: "bogus" as never }); // an unknown rule changes nothing
  assert.equal(db.getTask(t.id)!.recurrence, "daily");
  db.updateTask(t.id, { recurrence: null });
  assert.equal(db.getTask(t.id)!.recurrence, null);
  const lines = db.listTaskEvents(t.id, 50, "recurrence").reverse();
  assert.deepEqual(lines.map((e) => [e.old_value, e.new_value]), [[null, "daily"], ["daily", null]]);
  db.updateTask(t.id, { status: "done" });
  assert.equal(successors(t.id).length, 0, "a stopped rule repeats no more");
});

test("reopening drops the untouched next occurrence; done again restores it", () => {
  const t = db.createTask({ title: "Review the budget", project: project(), due: addDays(today, 1), created_by: "me", recurrence: "weekly" }).task;
  db.updateTask(t.id, { status: "done" });
  const next = successors(t.id)[0];
  // Looking at it is no change.
  db.updateTask(next.id, { reviewed: 1 }, { event: { kind: "triage", value: "opened" } });
  db.updateTask(t.id, { status: "todo" });
  assert.equal(db.getTask(next.id)!.status, "dropped");
  assert.equal(successors(t.id).length, 1, "never deleted, nothing new");
  const rows = historyRows(db.listTaskEvents(next.id));
  assert.equal(rows[0].what, "repeat");
  assert.equal(rows[0].value, "withdrawn");
  // Done again: the same task comes back instead of a second one.
  db.updateTask(t.id, { status: "done" });
  assert.equal(successors(t.id).length, 1);
  assert.equal(db.getTask(next.id)!.status, "todo");
  assert.equal(historyRows(db.listTaskEvents(next.id))[0].value, "restored");
  // And reopening again takes it back again.
  db.updateTask(t.id, { status: "doing" });
  assert.equal(db.getTask(next.id)!.status, "dropped");
});

test("done, then dropped after all: the next occurrence is withdrawn too", () => {
  const t = db.createTask({ title: "Order the coffee", project: project(), due: today, created_by: "me", recurrence: "weekly" }).task;
  db.updateTask(t.id, { status: "done" });
  db.updateTask(t.id, { status: "dropped" });
  assert.equal(successors(t.id)[0].status, "dropped");
});

test("a next occurrence changed since it was made stays when the one before is reopened", () => {
  const t = db.createTask({ title: "Check the backups", project: project(), due: today, created_by: "me", recurrence: "daily" }).task;
  db.updateTask(t.id, { status: "done" });
  const next = successors(t.id)[0];
  db.updateTask(next.id, { priority: 1 });
  db.updateTask(t.id, { status: "todo" });
  assert.equal(db.getTask(next.id)!.status, "todo");
  assert.equal(db.getTask(next.id)!.priority, 1);
  // Done once more: the series already goes on there, so nothing new.
  db.updateTask(t.id, { status: "done" });
  assert.equal(successors(t.id).length, 1);
});

test("a next occurrence the user dropped stays dropped: the user stopped the series", () => {
  const t = db.createTask({ title: "Update the roadmap", project: project(), due: today, created_by: "me", recurrence: "monthly" }).task;
  db.updateTask(t.id, { status: "done" });
  const next = successors(t.id)[0];
  db.updateTask(next.id, { status: "dropped" });
  db.updateTask(t.id, { status: "todo" });
  db.updateTask(t.id, { status: "done" });
  assert.equal(successors(t.id).length, 1);
  assert.equal(db.getTask(next.id)!.status, "dropped");
});

test("close the day and other changeTask paths keep the series", () => {
  const t = db.createTask({ title: "Log the hours", project: project(), due: today, created_by: "me", recurrence: "weekdays" }).task;
  db.changeTask(t.id, () => ({ status: "done" }));
  assert.equal(successors(t.id).length, 1);
  db.changeTask(t.id, () => ({ status: "todo" }));
  assert.equal(successors(t.id)[0].status, "dropped");
});

test("dedup: a later task with the same title finds the open occurrence; a withdrawn one blocks nothing", () => {
  const p = project();
  const t = db.createTask({ title: "Prepare the monthly invoice", project: p, due: today, created_by: "claude", recurrence: "monthly" }).task;
  db.updateTask(t.id, { status: "done" }, { actor: "claude" });
  const next = successors(t.id)[0];
  const again = db.createTask({ title: "Prepare the monthly invoice", project: p, created_by: "claude" });
  assert.equal(again.duplicate, true);
  assert.equal(again.task.id, next.id);
  // Reopened: the occurrence is withdrawn, not the user's "no".
  db.updateTask(t.id, { status: "todo" });
  assert.equal(db.getTask(next.id)!.status, "dropped");
  assert.ok(!db.droppedFeedback({ createdBy: "any" }).some((d) => d.id === next.id), "no triage feedback");
  const reopened = db.createTask({ title: "Prepare the monthly invoice", project: p, created_by: "claude" });
  assert.equal(reopened.duplicate, true, "the reopened task itself is open");
  assert.equal(reopened.task.id, t.id);
  db.updateTask(t.id, { status: "dropped" }); // the user stops it all
  const fresh = db.createTask({ title: "Prepare the monthly invoice", project: p, created_by: "claude" });
  assert.equal(fresh.duplicate, true, "the user's own drop still blocks");
  assert.equal(fresh.task.id, t.id);
});

test("undoing a sync that closed a recurring task takes back both; redo brings both back", () => {
  const p = project();
  const t = db.createTask({ title: "Send the status mail", project: p, due: today, created_by: "me", recurrence: "weekly" }).task;
  const run = db.beginSync();
  db.updateTask(t.id, { status: "done", notes: "[done by Claude] mail sent" }, { actor: "sync", syncId: run.id });
  db.recordSync({ summary: "closed one", sync_id: run.id });
  const next = successors(t.id)[0];
  assert.equal(next.sync_id, run.id, "made by the run, so its undo takes it back");
  assert.ok(db.listTaskEvents(next.id).every((e) => e.sync_id === run.id && e.actor === "sync"));
  // The next occurrence is no task the sync created: not on the card, not in the confirmation.
  const activity = db.getSyncActivity(db.getLastSyncRun())!;
  assert.deepEqual(activity.created.map((x) => x.id), []);
  assert.deepEqual(activity.closed.map((x) => x.id), [t.id]);
  const preview = db.syncUndoPreview()!;
  assert.equal(preview.drops, 0);
  assert.equal(preview.reopens, 1);
  assert.equal(preview.kept, 0);
  assert.equal(preview.others, 0);

  db.undoSync(run.id);
  assert.equal(db.getTask(t.id)!.status, "todo");
  assert.equal(db.getTask(next.id)!.status, "dropped");
  assert.equal(successors(t.id).length, 1);

  db.redoSync(run.id);
  assert.equal(db.getTask(t.id)!.status, "done");
  assert.equal(db.getTask(next.id)!.status, "todo");
  assert.equal(successors(t.id).length, 1, "redo restores, it does not spawn a second one");

  // Reopened by hand later: the restored occurrence is withdrawn; no sync undo or redo involved.
  db.undoSync(run.id);
  db.updateTask(t.id, { status: "done" }); // the user closes it again after the undo
  assert.equal(successors(t.id).length, 1);
  assert.equal(db.getTask(next.id)!.status, "todo", "the occurrence the undo dropped comes back");
  assert.equal(db.redoSync(run.id)!.stayed, 2, "both changed since the undo: redo leaves them");
  assert.equal(successors(t.id).length, 1);
});

test("an occurrence the user changed after the sync keeps the task the sync closed done: never two open copies", () => {
  const p = project();
  const t = db.createTask({ title: "Renew the parking permit", project: p, due: today, created_by: "me", recurrence: "yearly" }).task;
  const run = db.beginSync();
  db.pushContext({ kind: "note", title: "Permit note", project: p, source_ref: `permit-${p}`, sync_id: run.id });
  db.updateTask(t.id, { status: "done", notes: "[done by Claude] renewed" }, { actor: "sync", syncId: run.id });
  db.recordSync({ summary: "closed one", sync_id: run.id });
  const next = successors(t.id)[0];
  db.updateTask(next.id, { due: addDays(today, 400) }); // the user plans it
  assert.deepEqual(db.syncUndoPreview(), { id: run.id, drops: 0, reopens: 0, hides: 1, kept: 1, others: 0 }, "the closed task is left alone, the occurrence is not counted");
  db.undoSync(run.id);
  assert.equal(db.getTask(t.id)!.status, "done");
  assert.equal(db.getTask(next.id)!.status, "todo");
});

test("sync closes A (→ B), the user ticks B (→ C): undo leaves A, B and C as they are", () => {
  const p = project();
  const a = db.createTask({ title: "Empty the dishwasher", project: p, due: today, created_by: "me", recurrence: "daily" }).task;
  const run = db.beginSync();
  db.pushContext({ kind: "note", title: "Kitchen note", project: p, source_ref: `kitchen-${p}`, sync_id: run.id });
  db.updateTask(a.id, { status: "done", notes: "[done by Claude] seen in chat" }, { actor: "sync", syncId: run.id });
  db.recordSync({ summary: "closed one", sync_id: run.id });
  const b = successors(a.id)[0];
  db.updateTask(b.id, { status: "done" });
  const c = successors(b.id)[0];
  assert.ok(c);
  const counts = db.undoSync(run.id)!;
  assert.deepEqual(counts, { drops: 0, reopens: 0, hides: 1, kept: 1, others: 0 });
  assert.equal(db.getTask(a.id)!.status, "done");
  assert.equal(db.getTask(b.id)!.status, "done");
  assert.equal(db.getTask(c.id)!.status, "todo");
  const open = db.listTasks({ project: p });
  assert.deepEqual(open.map((x) => x.id), [c.id], "one open copy");
});

test("a sync that closes A and then its next occurrence B: undo takes back both and C, redo restores them", () => {
  const p = project();
  const a = db.createTask({ title: "Sort the post", project: p, due: today, created_by: "me", recurrence: "daily" }).task;
  const run = db.beginSync();
  db.updateTask(a.id, { status: "done", notes: "[done by Claude] one" }, { actor: "sync", syncId: run.id });
  const b = successors(a.id)[0];
  db.updateTask(b.id, { status: "done", notes: "[done by Claude] two" }, { actor: "sync", syncId: run.id });
  const c = successors(b.id)[0];
  db.recordSync({ summary: "closed two", sync_id: run.id });
  const counts = db.undoSync(run.id)!;
  assert.equal(counts.drops, 0, "next occurrences are not counted as created");
  assert.equal(counts.reopens, 1);
  assert.deepEqual([a, b, c].map((x) => db.getTask(x.id)!.status), ["todo", "dropped", "dropped"]);
  db.redoSync(run.id);
  assert.deepEqual([a, b, c].map((x) => db.getTask(x.id)!.status), ["done", "done", "todo"]);
  assert.equal(db.listTasks({ project: p }).length, 1);
});

test("dropping a later occurrence is no triage feedback", () => {
  const t = db.createTask({ title: "Summarise the standup", project: project(), due: today, created_by: "claude", recurrence: "weekdays" }).task;
  db.updateTask(t.id, { status: "done" }, { actor: "claude" });
  const next = successors(t.id)[0];
  db.updateTask(next.id, { status: "dropped", reviewed: 1 }, { dropReason: "irrelevant" });
  assert.ok(!db.droppedFeedback({ createdBy: "any" }).some((d) => d.id === next.id));
});

test("a later status change ends a withdrawal: the task then blocks like any drop", () => {
  const p = project();
  const t = db.createTask({ title: "Rotate the logs", project: p, due: today, created_by: "claude", recurrence: "weekly" }).task;
  db.updateTask(t.id, { status: "done" }, { actor: "claude" });
  const next = successors(t.id)[0];
  db.updateTask(t.id, { status: "todo" }); // withdraws next
  const withdrawn = () => !!db.getDb().prepare(`SELECT 1 FROM tasks WHERE id = ? AND ${db.statusFromRepeatWithdrawal()}`).get(next.id);
  assert.ok(withdrawn());
  db.updateTask(next.id, { status: "todo" });
  db.updateTask(next.id, { status: "dropped" });
  assert.ok(!withdrawn(), "the user's own drop now");
});
