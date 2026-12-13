// Undo the last sync, the edges: what the next sync may create again, what the confirmation and
// the card say, notifications, the "missed sync" checks and a partial redo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit({ notifications: { enabled: true } });
const db = await import("../lib/db.ts");
const { notifyConfig } = await import("../lib/config.ts");
const { addDays } = await import("../lib/dates.ts");
const { planNotifications, commitPlan } = await import("../lib/notify.ts");
const { syncUndoQuestion, syncUndoneText } = await import("../lib/sync-undo.ts");

const status = (id: number) => db.getTask(id)!.status;
const quiet: ReturnType<typeof notifyConfig> = { ...notifyConfig(), morningAt: null, afternoonAt: null, syncCheckAt: null, weeklyReviewAt: null, quietHours: null, dueChanges: false };
// The plan's clock runs on days after today, so everything written now is long settled.
const day = addDays(new Date().toISOString().slice(0, 10), 3);
let minute = 0;
function notify(cfg = quiet, at = new Date(`${day}T08:${String(++minute).padStart(2, "0")}:00Z`)) {
  const plan = planNotifications(at, cfg);
  commitPlan(plan);
  return plan.notes.map((n) => `${n.kind}: ${n.title}`);
}

let n = 0;
/** A linked run in its own project: creates two tasks, closes one older task with evidence, pushes one item. */
function runSync() {
  const project = `review-${++n}`;
  const old = db.createTask({ title: "Renew the licence", project, created_by: "me" }).task;
  const other = db.createTask({ title: "Plan the offsite", project, created_by: "me", waiting_on: "Ben Carter", due: "2030-03-01" }).task;
  db.pushContext({ kind: "note", title: `Earlier note ${n}`, project, source_ref: `earlier-r${n}` });
  const started = new Date().toISOString();
  const run = db.beginSync();
  const w = { actor: "sync" as const, syncId: run.id };
  const recap = db.createTask({ title: "Send the recap", project, actor: "sync", sync_id: run.id }).task;
  const venue = db.createTask({ title: "Book a venue", project, actor: "sync", sync_id: run.id }).task;
  db.updateTask(old.id, { status: "done", notes: "[done 2030-01-02 by Claude] commit a1b2c3d" }, w);
  db.pushContext({ kind: "meeting", title: `Planning ${n}`, project, source_ref: `meeting-r${n}`, sync_id: run.id });
  return { project, old, other, recap, venue, run, w, record: () => db.recordSync({ summary: "run", window_end: started, sync_id: run.id }) };
}

test("an undone sync still counts as a sync that ran: no 'sync missing' on its day", () => {
  const s = runSync();
  s.record();
  db.undoSync(s.run.id);
  // Put the run on a working day and ask on that day, after the check's time.
  let wed = addDays(new Date().toISOString().slice(0, 10), 7);
  while (new Date(wed + "T00:00:00Z").getUTCDay() !== 3) wed = addDays(wed, 1);
  db.getDb().prepare("UPDATE sync_runs SET started_at = ? WHERE id = ?").run(`${wed}T07:00:00.000Z`, s.run.id);
  const cfg = { ...quiet, syncCheckAt: "10:00" };
  assert.deepEqual(notify(cfg, new Date(`${wed}T10:05:00Z`)).filter((x) => x.startsWith("sync-missing")), []);
  // The next sync's window is another matter: it starts before the undone run.
  assert.notEqual(db.getLastSync()?.id, s.run.id);
  assert.equal(db.getLastSyncRun()!.id, s.run.id);
});

test("after an undo the next sync can create the same task again; a task the user dropped still blocks", () => {
  const s = runSync();
  s.record();
  db.updateTask(s.venue.id, { status: "dropped", reviewed: 1 }); // the user's own drop, at triage
  db.undoSync(s.run.id);
  assert.equal(status(s.recap.id), "dropped");
  const next = db.beginSync();
  const again = db.createTask({ title: "Send the recap", project: s.project, actor: "sync", sync_id: next.id });
  assert.equal(again.duplicate, false, "dropped by the undo: no reason to refuse it");
  assert.notEqual(again.task.id, s.recap.id);
  assert.equal(status(s.recap.id), "dropped", "the undone task stays dropped, with its history");
  const refused = db.createTask({ title: "Book a venue", project: s.project, actor: "sync", sync_id: next.id });
  assert.equal(refused.duplicate, true);
  assert.equal(refused.task.id, s.venue.id);
  db.recordSync({ sync_id: next.id });
});

test("a task the user drops by hand after the undo blocks again", () => {
  const s = runSync();
  s.record();
  db.undoSync(s.run.id);
  db.updateTask(s.recap.id, { status: "todo" });
  db.updateTask(s.recap.id, { status: "dropped" });
  assert.equal(db.createTask({ title: "Send the recap", project: s.project }).duplicate, true);
});

test("an open run expires: after 6 hours it is no run any more and record_sync does not close it", () => {
  assert.equal(db.SYNC_RUN_MAX_HOURS, 6);
  const run = db.beginSync();
  assert.equal(db.openSyncRun(run.id)!.id, run.id);
  db.getDb().prepare("UPDATE sync_runs SET begun_at = ? WHERE id = ?").run(new Date(Date.now() - 6 * 3600e3 - 1000).toISOString(), run.id);
  assert.equal(db.openSyncRun(run.id), null);
  const recorded = db.recordSync({ summary: "long after", sync_id: run.id });
  assert.notEqual(recorded.id, run.id);
  assert.equal(recorded.begun_at, null, "recorded as a run without a link");
  assert.equal(db.syncUndoPreview(), null);
  assert.equal(db.openSyncRun(recorded.id), null);
  assert.equal(db.openSyncRun(99999), null);
});

test("the confirmation and the card say what the undo leaves: other changes to existing tasks, and what was kept", () => {
  const s = runSync();
  db.updateTask(s.other.id, { due: "2030-04-01", priority: 1 }, s.w); // the run moved a date: not reverted
  s.record();
  db.updateTask(s.venue.id, { reviewed: 1 }); // kept at triage
  const preview = db.syncUndoPreview()!;
  assert.deepEqual(preview, { id: s.run.id, drops: 1, reopens: 1, hides: 1, kept: 1, others: 1 });
  const en = {
    drops: "drops {n} task|drops {n} tasks",
    reopens: "reopens {n} task|reopens {n} tasks",
    hides: "hides {n} item|hides {n} items",
    kept: "{n} changed task stays.|{n} changed tasks stay.",
    others: "Other changes to {n} existing task stay.|Other changes to {n} existing tasks stay.",
    leaves: "The rest stays.",
  };
  assert.equal(syncUndoQuestion(preview, en), "Drops 1 task, reopens 1 task, hides 1 item. 1 changed task stays. Other changes to 1 existing task stay. The rest stays.");
  assert.deepEqual(db.undoSync(s.run.id), { drops: 1, reopens: 1, hides: 1, kept: 1, others: 1 });
  assert.equal(db.getTask(s.other.id)!.due, "2030-04-01", "undo does not widen: the date stays");
  // The card reads the real numbers of the undo, not a general claim.
  assert.deepEqual(db.syncUndoResult(s.run.id), { drops: 1, reopens: 1, hides: 1, kept: 1, others: 1 });
  const did = { drops: "dropped {n} task|dropped {n} tasks", reopens: "reopened {n}|reopened {n}", hides: "hid {n} item|hid {n} items", kept: "{n} kept.|{n} kept.", others: "{n} other.|{n} other.", none: "Nothing to take back." };
  assert.equal(syncUndoneText(db.syncUndoResult(s.run.id)!, did), "Dropped 1 task, reopened 1, hid 1 item. 1 kept. 1 other.");
  assert.equal(syncUndoneText({ drops: 0, reopens: 0, hides: 0, kept: 2, others: 0 }, did), "Nothing to take back. 2 kept.");
  db.redoSync(s.run.id);
  assert.equal(db.syncUndoResult(s.run.id), null, "not undone: no result to show");
});

test("undo and redo send no task notifications, and no second 'Sync done'", () => {
  notify(); // first run: start from here
  const s = runSync();
  s.record();
  assert.deepEqual(notify(), ["sync: Sync done"]);
  assert.deepEqual(notify(), []);
  db.undoSync(s.run.id);
  assert.deepEqual(notify(), [], "after the undo");
  db.redoSync(s.run.id);
  assert.deepEqual(notify(), [], "after the redo");
  db.undoSync(s.run.id);
  assert.deepEqual(notify(), [], "after undoing again");
  // A close Claude makes afterwards is still announced.
  db.updateTask(s.other.id, { status: "done", notes: "[done 2030-01-03 by Claude] reply in the thread" }, { actor: "claude" });
  assert.deepEqual(notify(), ["closed: Claude closed a task"]);
});

test("a redo says how many tasks stayed as they are", () => {
  const s = runSync();
  s.record();
  db.undoSync(s.run.id);
  db.updateTask(s.recap.id, { status: "todo", reviewed: 1 });
  db.updateTask(s.old.id, { due: "2030-05-05" });
  assert.deepEqual(db.redoSync(s.run.id), { tasks: 1, context: 1, stayed: 2 });
});
