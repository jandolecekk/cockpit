// Undo the last sync: a run opened with beginSync is linked to what it wrote (sync_id), and the
// user can take it back as a whole and bring it back once. Nothing is ever deleted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit();
const db = await import("../lib/db.ts");
const { historyRows } = await import("../lib/history.ts");
const { activityByDay, weekActivity, triageStats } = await import("../lib/activity.ts");
const prep = await import("../lib/meeting-prep.ts");
const { localDate } = await import("../lib/config.ts");
const { mondayOf } = await import("../lib/dates.ts");
const { pluralForm, syncUndoQuestion } = await import("../lib/sync-undo.ts");

const raw = () => db.getDb();
const count = (sql: string, ...args: (string | number)[]) => Number((raw().prepare(sql).get(...args) as { c: number }).c);
const status = (id: number) => db.getTask(id)!.status;

let n = 0;
/**
 * One sync run in its own project: two tasks and a note exist before it; the run creates three
 * tasks (one waiting on someone), closes the two older ones and pushes two context items.
 * `linked: false` writes the same things the way a run without begin_sync does.
 */
function runSync(linked = true) {
  const k = ++n;
  const project = `proj-${k}`;
  const topic = `topic ${k}`;
  const open = db.createTask({ title: "Renew the licence", project, created_by: "me" }).task;
  const waits = db.createTask({ title: "Budget approval", project, created_by: "me", waiting_on: "Ben Carter", due: "2030-01-10" }).task;
  const earlier = db.pushContext({ kind: "note", title: `Earlier note ${k}`, project, source_ref: `earlier-${k}`, topics: [topic], ts: "2030-01-01T10:00:00Z" }).item;
  const started = new Date().toISOString();
  const run = linked ? db.beginSync() : null;
  const sync_id = run?.id ?? null;
  const w = { actor: "sync" as const, syncId: sync_id };
  const mk = (title: string, extra: Record<string, unknown> = {}) =>
    db.createTask({ title, project, created_by: "claude", actor: "sync", source: "meeting Planning", source_ref: `meeting-${k}`, sync_id, ...extra }).task;
  const recap = mk("Send the recap");
  const venue = mk("Book a venue");
  const quote = mk("Vendor quote", { waiting_on: "Anna Novak" });
  db.updateTask(open.id, { status: "done", notes: "[done 2030-01-02 by Claude] commit a1b2c3d" }, w);
  db.updateTask(waits.id, { status: "done", notes: "[done 2030-01-02 by Claude] approval mail" }, w);
  const meeting = db.pushContext({ kind: "meeting", title: `Planning ${k}`, body: `Agreed the plan ${k}`, project, source_ref: `meeting-${k}`, topics: [topic], ts: "2030-01-02T10:00:00Z", sync_id }).item;
  const session = db.pushContext({ kind: "session", title: `Work session ${k}`, project, source_ref: `session-${k}`, ts: "2030-01-02T11:00:00Z", sync_id }).item;
  const recorded = db.recordSync({ summary: `run ${k}`, window_end: started, sync_id });
  return { k, project, topic, open, waits, earlier, recap, venue, quote, meeting, session, run: recorded };
}

test("a begun run is not a recorded run until record_sync closes it", () => {
  const before = db.recordSync({ summary: "the old way" });
  assert.equal(before.begun_at, null);
  const begun = db.beginSync();
  assert.ok(begun.begun_at);
  assert.equal(begun.finished_at, null);
  // Half-way through, the last sync is still the one before: a run that dies never moves the window.
  assert.equal(db.getLastSync()!.id, before.id);
  assert.equal(db.getLastSyncRun()!.id, before.id);
  const done = db.recordSync({ summary: "linked", window_start: "2020-01-01T07:00:00Z", window_end: "2020-01-02T07:00:00Z", sync_id: begun.id });
  assert.equal(done.id, begun.id);
  assert.ok(done.finished_at);
  assert.equal(done.summary, "linked");
  assert.equal(done.window_end, "2020-01-02T07:00:00.000Z");
  // Closing it again, or passing an id that is no open run, records a new unlinked run instead of changing a recorded one.
  const again = db.recordSync({ summary: "again", sync_id: begun.id });
  assert.notEqual(again.id, begun.id);
  assert.equal(again.begun_at, null);
  assert.equal(db.recordSync({ summary: "no such run", sync_id: 99999 }).begun_at, null);
  assert.equal(count("SELECT COUNT(*) AS c FROM sync_runs WHERE id = ? AND summary = 'linked'", begun.id), 1);
});

test("everything a run writes carries its id; other writes carry none", () => {
  const s = runSync();
  assert.ok(s.run.begun_at && s.run.finished_at);
  for (const t of [s.recap, s.venue, s.quote]) assert.equal(db.getTask(t.id)!.sync_id, s.run.id);
  for (const t of [s.open, s.waits]) assert.equal(db.getTask(t.id)!.sync_id, null, "a task from before the run is not the run's");
  // History: the run's lines are stamped, the earlier ones are not.
  assert.deepEqual(db.listTaskEvents(s.recap.id).map((e) => [e.kind, e.sync_id]), [["created", s.run.id]]);
  const older = db.listTaskEvents(s.open.id).reverse();
  assert.equal(older[0].kind, "created");
  assert.equal(older[0].sync_id, null);
  assert.ok(older.slice(1).length >= 1);
  for (const e of older.slice(1)) assert.equal(e.sync_id, s.run.id, e.kind);
  assert.equal(db.getDb().prepare("SELECT sync_id FROM context_items WHERE id = ?").get(s.meeting.id)!.sync_id, s.run.id);
  assert.equal(db.getDb().prepare("SELECT sync_id FROM context_items WHERE id = ?").get(s.earlier.id)!.sync_id, null);
  // The Last sync card counts exactly what is linked.
  const activity = db.getSyncActivity(s.run)!;
  assert.deepEqual(activity.created.map((t) => t.id), [s.recap.id, s.venue.id, s.quote.id]);
  assert.deepEqual(activity.closed.map((t) => t.id).sort(), [s.open.id, s.waits.id].sort());
  assert.equal(activity.closed.find((t) => t.id === s.open.id)!.evidence, "commit a1b2c3d");
  assert.equal(activity.contextCount, 2);
});

test("undo drops what the run created, reopens what it closed, hides its context and marks the run", () => {
  const s = runSync();
  assert.deepEqual(db.syncUndoPreview(), { id: s.run.id, drops: 3, reopens: 2, hides: 2, kept: 0, others: 0 });
  const tasksBefore = count("SELECT COUNT(*) AS c FROM tasks");
  const itemsBefore = count("SELECT COUNT(*) AS c FROM context_items");
  const tagsBefore = count("SELECT COUNT(*) AS c FROM context_entities");
  assert.deepEqual(db.undoSync(s.run.id), { drops: 3, reopens: 2, hides: 2, kept: 0, others: 0 });
  // Created tasks: dropped, never deleted, with the undo in their history.
  for (const t of [s.recap, s.venue, s.quote]) assert.equal(status(t.id), "dropped");
  const rows = historyRows(db.listTaskEvents(s.recap.id));
  assert.deepEqual(rows.map((r) => [r.what, r.value, r.detail, r.actor]), [["sync_undo", "undone", "dropped", "me"], ["created", "todo", null, "sync"]]);
  // Closed tasks: back to the status they had, the waiting one to whoever it waited on, with its date.
  assert.equal(status(s.open.id), "todo");
  const waits = db.getTask(s.waits.id)!;
  assert.deepEqual([waits.status, waits.waiting_on, waits.due, waits.done_at], ["waiting", "Ben Carter", "2030-01-10", null]);
  assert.deepEqual(historyRows(db.listTaskEvents(s.open.id))[0].detail, "todo");
  // Context: hidden with a flag, rows and tags all still there.
  assert.equal(count("SELECT COUNT(*) AS c FROM tasks"), tasksBefore);
  assert.equal(count("SELECT COUNT(*) AS c FROM context_items"), itemsBefore);
  assert.equal(count("SELECT COUNT(*) AS c FROM context_entities"), tagsBefore);
  assert.equal(count("SELECT COUNT(*) AS c FROM context_items WHERE sync_id = ? AND hidden_at IS NOT NULL", s.run.id), 2);
  assert.equal(count("SELECT COUNT(*) AS c FROM context_items WHERE id = ? AND hidden_at IS NULL", s.earlier.id), 1);
  // The run: marked undone, still what Today shows, and no longer where the next sync starts.
  const last = db.getLastSyncRun()!;
  assert.equal(last.id, s.run.id);
  assert.ok(last.undone_at);
  assert.equal(db.getToday().lastSync!.undone_at, last.undone_at);
  assert.notEqual(db.getLastSync()?.id, s.run.id);
  assert.equal(db.syncUndoPreview(), null, "nothing more to offer");
});

test("a task changed since the sync stays as it is", () => {
  const s = runSync();
  db.updateTask(s.recap.id, { reviewed: 1 }); // kept at triage
  db.updateTask(s.venue.id, { title: "Book the big venue", reviewed: 1 }); // edited
  db.updateTask(s.open.id, { due: "2030-02-01" }); // the user changed a task Claude had closed
  // Looking at a new task is no change: opened in the drawer.
  db.updateTask(s.quote.id, { reviewed: 1 }, { event: { kind: "triage", value: "opened" } });
  assert.deepEqual(db.syncUndoPreview(), { id: s.run.id, drops: 1, reopens: 1, hides: 2, kept: 3, others: 0 });
  assert.deepEqual(db.undoSync(s.run.id), { drops: 1, reopens: 1, hides: 2, kept: 3, others: 0 });
  assert.equal(status(s.recap.id), "todo");
  assert.equal(status(s.venue.id), "todo");
  assert.equal(status(s.open.id), "done");
  assert.equal(status(s.quote.id), "dropped");
  assert.equal(status(s.waits.id), "waiting");
});

test("marking everything seen is no change, and a change by another Claude session is one", () => {
  const s = runSync();
  db.markAllSeen();
  db.updateTask(s.venue.id, { priority: 1 }, { actor: "claude" }); // another session, not this run
  db.updateTask(s.waits.id, { status: "todo" }); // the user reopened it themselves
  assert.deepEqual(db.undoSync(s.run.id), { drops: 2, reopens: 1, hides: 2, kept: 2, others: 0 });
  assert.equal(status(s.recap.id), "dropped");
  assert.equal(status(s.venue.id), "todo");
  assert.equal(status(s.waits.id), "todo");
});

test("undoing twice changes nothing more", () => {
  const s = runSync();
  assert.ok(db.undoSync(s.run.id));
  const snapshot = () =>
    JSON.stringify([
      raw().prepare("SELECT * FROM tasks ORDER BY id").all(),
      raw().prepare("SELECT * FROM task_events ORDER BY id").all(),
      raw().prepare("SELECT * FROM context_items ORDER BY id").all(),
      raw().prepare("SELECT * FROM sync_runs ORDER BY id").all(),
    ]);
  const after = snapshot();
  assert.equal(db.undoSync(s.run.id), null);
  assert.equal(snapshot(), after);
});

test("redo brings the sync back as it was, once, and can be undone again", () => {
  const s = runSync();
  const doneAt = db.getTask(s.open.id)!.done_at;
  db.undoSync(s.run.id);
  assert.deepEqual(db.redoSync(s.run.id), { tasks: 5, context: 2, stayed: 0 });
  assert.equal(status(s.recap.id), "todo");
  assert.equal(db.getTask(s.recap.id)!.reviewed, 0, "still new, to triage");
  const quote = db.getTask(s.quote.id)!;
  assert.deepEqual([quote.status, quote.waiting_on], ["waiting", "Anna Novak"]);
  const open = db.getTask(s.open.id)!;
  assert.deepEqual([open.status, open.done_at], ["done", doneAt]);
  assert.equal(status(s.waits.id), "done");
  assert.equal(count("SELECT COUNT(*) AS c FROM context_items WHERE sync_id = ? AND hidden_at IS NULL", s.run.id), 2);
  const run = db.getLastSyncRun()!;
  assert.deepEqual([run.id, run.undone_at], [s.run.id, null]);
  assert.equal(db.getLastSync()!.id, s.run.id);
  assert.equal(historyRows(db.listTaskEvents(s.recap.id))[0].value, "redone");
  // A second redo is refused; the undo is on offer again and works the same.
  assert.equal(db.redoSync(s.run.id), null);
  assert.deepEqual(db.syncUndoPreview(), { id: s.run.id, drops: 3, reopens: 2, hides: 2, kept: 0, others: 0 });
  assert.deepEqual(db.undoSync(s.run.id), { drops: 3, reopens: 2, hides: 2, kept: 0, others: 0 });
  assert.equal(status(s.recap.id), "dropped");
  assert.equal(status(s.open.id), "todo");
});

test("redo leaves a task the user changed after the undo", () => {
  const s = runSync();
  db.undoSync(s.run.id);
  db.updateTask(s.recap.id, { status: "todo", reviewed: 1 }); // the user took this one back by hand
  db.updateTask(s.open.id, { status: "doing" }); // and started on the reopened one
  assert.deepEqual(db.redoSync(s.run.id), { tasks: 3, context: 2, stayed: 2 });
  assert.equal(status(s.recap.id), "todo");
  assert.equal(status(s.open.id), "doing");
  assert.equal(status(s.venue.id), "todo");
  assert.equal(status(s.waits.id), "done");
});

test("only the last run can be undone, and only while it is the last", () => {
  const first = runSync();
  const second = runSync();
  assert.equal(db.undoSync(first.run.id), null);
  assert.equal(status(first.recap.id), "todo");
  assert.equal(db.syncUndoPreview()!.id, second.run.id);
  // An undone run that is no longer the last cannot be brought back either.
  assert.ok(db.undoSync(second.run.id));
  const third = runSync();
  assert.equal(db.redoSync(second.run.id), null);
  assert.equal(status(second.recap.id), "dropped");
  assert.equal(db.syncUndoPreview()!.id, third.run.id);
  assert.equal(db.undoSync(12345), null);
});

test("a run recorded without begin_sync has no link: nothing is offered and nothing happens", () => {
  const s = runSync(false);
  assert.equal(s.run.begun_at, null);
  assert.equal(db.getLastSyncRun()!.id, s.run.id);
  assert.equal(db.syncUndoPreview(), null);
  assert.equal(db.undoSync(s.run.id), null);
  assert.equal(db.redoSync(s.run.id), null);
  assert.equal(status(s.recap.id), "todo");
  assert.equal(status(s.open.id), "done");
  // Its card still shows what it did, found by time as before.
  assert.ok(db.getSyncActivity(s.run)!.created.some((t) => t.id === s.recap.id));
});

test("a linked run that wrote nothing has nothing to undo", () => {
  const run = db.recordSync({ summary: "nothing new", sync_id: db.beginSync().id });
  assert.equal(db.getLastSyncRun()!.id, run.id);
  assert.equal(db.syncUndoPreview(), null);
});

test("hidden context is left out of every read", () => {
  const s = runSync();
  const who = "Quinn Harper";
  db.tagContext(s.meeting.id, { people: [who] });
  const person = db.findEntity("person", who)!;
  const topic = db.findEntity("topic", s.topic)!;
  const [event] = db.setEvents("2999-02-02", [{ start: "10:00", title: "Catch-up", attendees: [who] }]);
  const day = localDate(new Date(s.meeting.ts));
  const titles = (items: { title: string }[]) => items.map((i) => i.title);
  const seen = () => ({
    timeline: titles(db.listContext({ project: s.project })),
    page: titles(db.listContextPage({ project: s.project }).items),
    search: titles(db.listContext({ q: `plan ${s.k}` })),
    byKind: titles(db.listContext({ kind: "session", project: s.project })),
    person: titles(db.entityDetail(person.id)!.items),
    personProjects: db.entityDetail(person.id)!.projects.map((p) => p.project),
    topic: titles(db.entityDetail(topic.id)!.items),
    topicCount: db.listEntities({ kind: "topic" }).find((e) => e.id === topic.id)!.items,
    personCount: db.listEntities({ kind: "person" }).find((e) => e.id === person.id)!.items,
    personLastSeen: db.listEntities({ kind: "person" }).find((e) => e.id === person.id)!.last_seen,
    inProject: db.listEntities({ project: s.project }).map((e) => e.name),
    graph: db.getGraph().nodes.some((x) => x.id === `e:${person.id}`),
    prep: titles(prep.getMeetingPrep(event.id)!.lastTime),
    taskSource: db.getTaskDetail(s.recap.id)!.source?.title ?? null,
    taskRecent: titles(db.getTaskDetail(s.recap.id)!.recent),
    heatmap: activityByDay({ from: day, to: day, project: s.project })[0].context,
    week: titles(weekActivity(mondayOf(day)).context.filter((c) => c.project === s.project)),
    agent: db.getTaskForAgent(s.recap.id)!.source?.title ?? null,
  });
  const meeting = `Planning ${s.k}`;
  const session = `Work session ${s.k}`;
  const earlier = `Earlier note ${s.k}`;
  const visible = seen();
  assert.deepEqual(visible.timeline, [session, meeting, earlier]);
  assert.deepEqual(visible.search, [meeting]);
  assert.deepEqual(visible.person, [meeting]);
  assert.deepEqual(visible.prep, [meeting]);
  assert.equal(visible.taskSource, meeting);
  assert.equal(visible.heatmap, 2);
  assert.equal(visible.graph, true);

  db.undoSync(s.run.id);
  assert.deepEqual(seen(), {
    timeline: [earlier],
    page: [earlier],
    search: [],
    byKind: [],
    person: [],
    personProjects: [],
    topic: [earlier],
    topicCount: 1,
    personCount: 0,
    personLastSeen: null,
    inProject: [s.topic],
    graph: false,
    prep: [],
    taskSource: null,
    taskRecent: [earlier],
    heatmap: 0,
    week: [earlier],
    agent: null,
  });
  assert.ok(!db.getToday().recent.some((c) => c.sync_id === s.run.id));
  // The tags are still in place, so a redo shows everything as it was.
  assert.equal(count("SELECT COUNT(*) AS c FROM context_entities WHERE context_id = ?", s.meeting.id), 2);
  db.redoSync(s.run.id);
  assert.deepEqual(seen(), visible);
});

test("the open app hears about an undo and a redo", () => {
  const s = runSync();
  const a = db.changeStamp();
  db.undoSync(s.run.id);
  const b = db.changeStamp();
  db.redoSync(s.run.id);
  const c = db.changeStamp();
  assert.notEqual(a, b);
  assert.notEqual(b, c);
});

test("after an undo the next sync covers the period again: context comes back and its tasks can be created again", () => {
  const s = runSync();
  assert.equal(db.getLastSync()!.id, s.run.id);
  db.undoSync(s.run.id);
  assert.ok(db.getLastSync()!.id < s.run.id, "the run before it is where the next sync starts");
  const next = db.beginSync();
  const again = db.createTask({ title: "Send the recap", project: s.project, created_by: "claude", actor: "sync", sync_id: next.id });
  assert.equal(again.duplicate, false);
  assert.equal(status(s.recap.id), "dropped");
  const pushed = db.pushContext({ kind: "meeting", title: `Planning ${s.k}`, project: s.project, source_ref: `meeting-${s.k}`, ts: "2030-01-02T10:00:00Z", sync_id: next.id });
  assert.equal(pushed.updated, true);
  assert.equal(pushed.item.id, s.meeting.id);
  assert.deepEqual([pushed.item.hidden_at, pushed.item.sync_id], [null, next.id]);
  db.recordSync({ summary: "second try", sync_id: next.id });
  assert.deepEqual(db.listContext({ project: s.project }).map((c) => c.title), [`Planning ${s.k}`, `Earlier note ${s.k}`]);
  // The new run is the last one now; undoing it hides the item it brought back.
  assert.deepEqual(db.syncUndoPreview(), { id: next.id, drops: 1, reopens: 0, hides: 1, kept: 0, others: 0 });
});

test("an item another writer changed after the sync is no longer just the sync's", () => {
  const s = runSync();
  // A session outside the run updates the meeting's item in place.
  db.pushContext({ kind: "meeting", title: `Planning ${s.k} (notes added)`, source_ref: `meeting-${s.k}` });
  assert.equal(db.syncUndoPreview()!.hides, 1);
  db.undoSync(s.run.id);
  assert.deepEqual(db.listContext({ project: s.project, kind: "meeting" }).map((c) => c.title), [`Planning ${s.k} (notes added)`]);
});

test("a run that updates an item from before it does not take that item with it", () => {
  const s = runSync();
  const next = db.beginSync();
  db.pushContext({ kind: "note", title: `Earlier note ${s.k}`, body: "more", source_ref: `earlier-${s.k}`, sync_id: next.id });
  db.recordSync({ sync_id: next.id });
  assert.equal(db.syncUndoPreview(), null, "the second run created nothing of its own");
});

test("drops made by an undo are no triage decisions", () => {
  const before = triageStats(mondayOf(localDate()));
  const s = runSync();
  db.markAllSeen();
  db.undoSync(s.run.id);
  const after = triageStats(mondayOf(localDate()));
  assert.equal(after.dropped, before.dropped);
  assert.equal(after.claudeDropped, before.claudeDropped);
});

test("the confirmation says what will happen, with counts, in both languages' plural forms", () => {
  const en = {
    drops: "drops {n} task Claude created|drops {n} tasks Claude created",
    reopens: "reopens {n} task it closed|reopens {n} tasks it closed",
    hides: "hides {n} context item|hides {n} context items",
    kept: "{n} task you already changed stays.|{n} tasks you already changed stay.",
    others: "Other changes to {n} existing task stay.|Other changes to {n} existing tasks stay.",
    leaves: "The rest stays.",
  };
  assert.equal(
    syncUndoQuestion({ drops: 12, reopens: 3, hides: 18, kept: 2, others: 0 }, en),
    "Drops 12 tasks Claude created, reopens 3 tasks it closed, hides 18 context items. 2 tasks you already changed stay. The rest stays.",
  );
  assert.equal(syncUndoQuestion({ drops: 1, reopens: 0, hides: 0, kept: 1, others: 0 }, en), "Drops 1 task Claude created. 1 task you already changed stays. The rest stays.");
  assert.equal(syncUndoQuestion({ drops: 0, reopens: 0, hides: 4, kept: 0, others: 0 }, en), "Hides 4 context items. The rest stays.");
  const cs = "{n} task|{n} tasky|{n} tasků";
  assert.deepEqual([1, 2, 4, 5, 12, 0].map((x) => pluralForm(cs, x)), ["1 task", "2 tasky", "4 tasky", "5 tasků", "12 tasků", "0 tasků"]);
  assert.equal(pluralForm("{n} thing", 3), "3 thing");
});

test("every undo string exists in both languages with the same number of plural forms it needs", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { REPO } = await import("./helpers.ts");
  const text = fs.readFileSync(path.join(REPO, "lib", "i18n.ts"), "utf8");
  for (const key of ["syncUndoDrops", "syncUndoReopens", "syncUndoHides", "syncUndoKept", "syncUndoOthers", "syncUndidDrops", "syncUndidReopens", "syncUndidHides", "syncUndidKept", "syncUndidOthers", "syncRedoneStayed"]) {
    const found = [...text.matchAll(new RegExp(`^\\s+${key}: "(.*)",$`, "gm"))].map((m) => m[1]);
    assert.equal(found.length, 2, key);
    assert.equal(found[0].split("|").length, 2, `${key} en: one|many`);
    assert.equal(found[1].split("|").length, 3, `${key} cs: one|few|many`);
    for (const form of found.flatMap((f) => f.split("|"))) assert.ok(form.includes("{n}"), `${key}: ${form}`);
  }
});
