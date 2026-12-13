import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit({ notifications: { enabled: true } });
const db = await import("../lib/db.ts");
const { notifyConfig } = await import("../lib/config.ts");
const { CLOSE_NOTE_MAX, carryPatch, cleanNote, closeNoteRef, closePromptDue, leftOver, parseDayClosed } = await import("../lib/day-close.ts");
const { DAY_CLOSED_KEY, carryAllTomorrow, carryOver, closeDay, closeNote, dayClosed, doneToday, leftToday } = await import("../lib/day-close-db.ts");
const { planNotifications, commitPlan, sampleNotes } = await import("../lib/notify.ts");
const { weekActivity } = await import("../lib/activity.ts");
const { addDays, mondayOf } = await import("../lib/dates.ts");

const TODAY = "2026-12-10"; // a Thursday; the test timezone is UTC
const TOMORROW = "2026-12-11";
const clear = () => db.getDb().exec("DELETE FROM tasks; DELETE FROM context_items; DELETE FROM app_state;"); // test data only
let n = 0;
const due = (date: string | undefined, o: { status?: "doing" | "waiting"; notes?: string } = {}) => {
  const { task } = db.createTask({ title: `Task ${++n}`, due: date, created_by: "me", allow_similar: true });
  if (o.status || o.notes) db.updateTask(task.id, { status: o.status, notes: o.notes, due: date });
  return task.id;
};

test("Today offers to close the day from the configured hour, 16:00 by default, never with null", () => {
  assert.equal(closePromptDue("15:59", undefined), false);
  assert.equal(closePromptDue("16:00", undefined), true);
  assert.equal(closePromptDue("23:59", undefined), true);
  assert.equal(closePromptDue("00:10", undefined), false);
  assert.equal(closePromptDue("14:30", "14:30"), true);
  assert.equal(closePromptDue("09:00", "9:00"), true);
  assert.equal(closePromptDue("23:00", null), false);
  assert.equal(closePromptDue("16:00", "soon"), true); // an unreadable value falls back to the default
  assert.equal(closePromptDue("15:00", "soon"), false);
});

test("left over: due today or earlier and still to do or in progress", () => {
  assert.equal(leftOver({ status: "todo", due: TODAY }, TODAY), true);
  assert.equal(leftOver({ status: "doing", due: "2026-12-01" }, TODAY), true);
  assert.equal(leftOver({ status: "todo", due: TOMORROW }, TODAY), false);
  assert.equal(leftOver({ status: "todo", due: null }, TODAY), false);
  for (const status of ["waiting", "done", "dropped"]) assert.equal(leftOver({ status, due: TODAY }, TODAY), false);
});

test("each carry-over button makes one change", () => {
  const task = { status: "todo", due: TODAY, notes: "Half written." };
  assert.deepEqual(carryPatch(task, "tomorrow", TODAY), { due: TOMORROW, reviewed: 1 });
  assert.deepEqual(carryPatch(task, "date", TODAY, "2026-12-15"), { due: "2026-12-15", reviewed: 1 });
  assert.deepEqual(carryPatch(task, "undated", TODAY), { due: null, reviewed: 1 });
  assert.deepEqual(carryPatch(task, "drop", TODAY), { status: "dropped", notes: `Half written.\n[dropped ${TODAY}] close of day`, reviewed: 1 });
  assert.equal(carryPatch({ ...task, notes: null }, "drop", TODAY)!.notes, `[dropped ${TODAY}] close of day`);
  // A picked date must be a real day after today.
  for (const bad of [TODAY, "2026-12-01", "tomorrow", "", null, undefined]) assert.equal(carryPatch(task, "date", TODAY, bad), null);
  // Nothing for a task that is not left over, or an unknown button.
  assert.equal(carryPatch({ ...task, due: TOMORROW }, "tomorrow", TODAY), null);
  assert.equal(carryPatch({ ...task, status: "done" }, "drop", TODAY), null);
  assert.equal(carryPatch(task, "later" as never, TODAY), null);
});

test("the lists: done today in order, left over oldest due first", () => {
  clear();
  const a = due(TODAY);
  const b = due("2026-12-08", { status: "doing" });
  due(TOMORROW);
  due(undefined);
  due(TODAY, { status: "waiting" });
  const d1 = due(TODAY);
  const d2 = due(undefined);
  const old = due(undefined);
  for (const id of [d1, d2, old]) db.updateTask(id, { status: "done" });
  const set = db.getDb().prepare("UPDATE tasks SET done_at = ? WHERE id = ?");
  set.run(`${TODAY}T15:00:00.000Z`, d1);
  set.run(`${TODAY}T09:00:00.000Z`, d2);
  set.run("2026-12-09T23:59:00.000Z", old);
  assert.deepEqual(leftToday(TODAY).map((x) => x.id), [b, a]);
  assert.deepEqual(doneToday(TODAY).map((x) => x.id), [d2, d1]);
});

test("carry-over writes the change; doing it half-way keeps what was done", () => {
  clear();
  const [a, b, c, d, e] = [due(TODAY), due(TODAY), due(TODAY, { notes: "Blocked." }), due("2026-12-09"), due(TODAY)];
  assert.equal(carryOver(a, "tomorrow", TODAY), true);
  assert.equal(carryOver(b, "date", TODAY, "2026-12-18"), true);
  assert.equal(carryOver(c, "drop", TODAY), true);
  assert.equal(carryOver(d, "undated", TODAY), true);
  assert.equal(db.getTask(a)!.due, TOMORROW);
  assert.equal(db.getTask(b)!.due, "2026-12-18");
  assert.equal(db.getTask(c)!.status, "dropped");
  assert.equal(db.getTask(c)!.notes, `Blocked.\n[dropped ${TODAY}] close of day`);
  assert.equal(db.getTask(d)!.due, null);
  assert.equal(db.getTask(d)!.status, "todo");
  // Left there: the fifth is untouched and still listed; the day is not closed.
  assert.deepEqual(leftToday(TODAY).map((x) => x.id), [e]);
  assert.equal(dayClosed(TODAY), null);
  // A second click, a bad date and a missing task change nothing.
  assert.equal(carryOver(a, "tomorrow", TODAY), false);
  assert.equal(carryOver(e, "date", TODAY, TODAY), false);
  assert.equal(carryOver(999999, "drop", TODAY), false);
  assert.equal(db.getDb().prepare("SELECT COUNT(*) AS c FROM tasks").get()!.c, 5); // nothing deleted
});

test("all to tomorrow moves the rest and nothing else", () => {
  clear();
  const left = [due(TODAY), due("2026-12-07", { status: "doing" })];
  const waiting = due(TODAY, { status: "waiting" });
  const later = due("2026-12-20");
  assert.equal(carryAllTomorrow(TODAY), 2);
  for (const id of left) assert.equal(db.getTask(id)!.due, TOMORROW);
  assert.equal(db.getTask(waiting)!.due, TODAY);
  assert.equal(db.getTask(later)!.due, "2026-12-20");
  assert.equal(carryAllTomorrow(TODAY), 0);
});

test("the note is one clean line", () => {
  assert.equal(cleanNote("  Shipped the page,\n slow afternoon.  "), "Shipped the page, slow afternoon.");
  assert.equal(cleanNote("   "), null);
  assert.equal(cleanNote(null), null);
  assert.equal(cleanNote(42), null);
  assert.equal(cleanNote("x".repeat(500))!.length, CLOSE_NOTE_MAX);
  assert.equal(closeNoteRef(TODAY), `close of day:${TODAY}`);
});

test("closing the day is remembered for that day only", () => {
  clear();
  assert.equal(dayClosed(TODAY), null);
  const { closed, note } = closeDay(TODAY, "", new Date(`${TODAY}T17:05:00Z`));
  assert.equal(note, null); // the note is optional
  assert.deepEqual(closed, { date: TODAY, at: `${TODAY}T17:05:00.000Z` });
  assert.deepEqual(dayClosed(TODAY), closed);
  assert.equal(dayClosed(TOMORROW), null);
  assert.equal(db.getDb().prepare("SELECT COUNT(*) AS c FROM context_items").get()!.c, 0);
  assert.equal(parseDayClosed("not json", TODAY), null);
  assert.equal(parseDayClosed(JSON.stringify({ date: TODAY }), TODAY), null);
  assert.equal(parseDayClosed(db.getState(DAY_CLOSED_KEY), TODAY)!.date, TODAY);
});

test("the note is a context item of kind note with its source, one per day, in the timeline and the week", () => {
  clear();
  const { note } = closeDay(TODAY, " Shipped the pricing page. ", new Date(`${TODAY}T17:05:00Z`));
  assert.equal(note!.kind, "note");
  assert.equal(note!.title, "Shipped the pricing page.");
  assert.equal(note!.source_ref, `close of day:${TODAY}`);
  assert.equal(note!.ts, `${TODAY}T17:05:00.000Z`);
  // Saving again the same day replaces the line; closing without a note keeps it.
  closeDay(TODAY, "Shipped the pricing page, one bug left.", new Date(`${TODAY}T18:00:00Z`));
  closeDay(TODAY, undefined, new Date(`${TODAY}T18:30:00Z`));
  assert.equal(closeNote(TODAY)!.title, "Shipped the pricing page, one bug left.");
  assert.equal(db.getDb().prepare("SELECT COUNT(*) AS c FROM context_items").get()!.c, 1);
  assert.equal(dayClosed(TODAY)!.at, `${TODAY}T18:30:00.000Z`);
  assert.deepEqual(db.listContext({ kind: "note" }).map((c) => c.title), ["Shipped the pricing page, one bug left."]);
  assert.deepEqual(weekActivity(mondayOf(TODAY)).context.map((c) => c.source_ref), [`close of day:${TODAY}`]);
  assert.equal(closeNote(addDays(TODAY, 1)), null);
});

// ----- the evening nudge -----

const quietOthers = { morningAt: null, afternoonAt: null, syncCheckAt: null, weeklyReviewAt: null, dueChanges: false, newTasks: false };
const plan = (hm: string, c: object, day = TODAY) => {
  const p = planNotifications(new Date(`${day}T${hm}:00Z`), { ...notifyConfig(), ...quietOthers, ...c });
  commitPlan(p);
  return p.notes;
};

test("the evening nudge is off by default", () => {
  clear();
  assert.equal(notifyConfig().closeDayAt, null);
  plan("12:00", {}); // first run: sets the cursors
  assert.deepEqual(plan("18:00", {}), []);
});

test("turned on, it comes once at its time with the day's numbers and opens /close", () => {
  clear();
  plan("12:00", {});
  const done = due(TODAY);
  db.updateTask(done, { status: "done" });
  db.getDb().prepare("UPDATE tasks SET done_at = ? WHERE id = ?").run(`${TODAY}T11:00:00.000Z`, done);
  due(TODAY);
  due("2026-12-09");
  const on = { closeDayAt: "17:30" };
  assert.deepEqual(plan("17:29", on), []);
  const notes = plan("17:31", on);
  assert.deepEqual(notes.map((x) => x.kind), ["close-day"]);
  assert.equal(notes[0].title, "Close the day");
  assert.match(notes[0].body, /^1 done today · 2 still due/);
  assert.equal(notes[0].path, "/close");
  assert.deepEqual(plan("17:40", on), []);
});

test("it respects quiet hours and stays silent once the day is closed", () => {
  clear();
  plan("12:00", {});
  assert.deepEqual(plan("20:30", { closeDayAt: "20:15", quietHours: ["20:00", "07:00"] }), []);
  assert.deepEqual(plan("20:30", { closeDayAt: "20:15", quietHours: null }).map((x) => x.kind), ["close-day"]);
  clear();
  plan("12:00", {});
  closeDay(TODAY, null, new Date(`${TODAY}T17:00:00Z`));
  assert.deepEqual(plan("17:31", { closeDayAt: "17:30", quietHours: null }), []);
});

test("it skips the weekend unless weekends are on, and has a sample", () => {
  clear();
  const sat = "2026-12-12";
  plan("12:00", {}, sat);
  assert.deepEqual(plan("17:31", { closeDayAt: "17:30" }, sat), []);
  assert.deepEqual(plan("17:35", { closeDayAt: "17:30", weekends: true }, sat).map((x) => x.kind), ["close-day"]);
  assert.ok(sampleNotes().some((x) => x.kind === "close-day" && x.path === "/close"));
});
