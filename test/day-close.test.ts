import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

const { cfg: cfgFile } = tempCockpit({ notifications: { enabled: true } });
/** Rewrite the config file (e.g. weekends on) and read it again. */
const setConfig = (notifications: object) => {
  fs.writeFileSync(cfgFile, JSON.stringify({ userName: "Test", language: "en", timezone: "UTC", notifications: { enabled: true, ...notifications } }));
  reloadConfig();
};
const db = await import("../lib/db.ts");
const { notifyConfig } = await import("../lib/config.ts");
const { CLOSE_NOTE_MAX, carryPatch, cleanNote, closeDateOf, closeNoteRef, closePromptDue, leftOver, nextDay, parseDayClosed, timeSettingProblem } = await import("../lib/day-close.ts");
const { DAY_CLOSED_KEY, carryAllTomorrow, carryOver, carryTarget, closeDate, closeDay, closeNote, dayClosed, doneToday, leftToday } = await import("../lib/day-close-db.ts");
const { reloadConfig } = await import("../lib/config.ts");
const fs = await import("node:fs");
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

test("Today offers to close the day from the configured hour through the night until 04:00, never with null", () => {
  assert.equal(closePromptDue("15:59", undefined), false);
  assert.equal(closePromptDue("16:00", undefined), true);
  assert.equal(closePromptDue("23:59", undefined), true);
  assert.equal(closePromptDue("00:10", undefined), true); // still the same evening
  assert.equal(closePromptDue("03:59", undefined), true);
  assert.equal(closePromptDue("04:00", undefined), false); // a new day
  assert.equal(closePromptDue("02:00", null), false);
  assert.equal(closePromptDue("14:30", "14:30"), true);
  assert.equal(closePromptDue("09:00", "9:00"), true);
  assert.equal(closePromptDue("23:00", null), false);
  assert.equal(closePromptDue("16:00", "soon"), true); // an unreadable value falls back to the default
  assert.equal(closePromptDue("15:00", "soon"), false);
});

test("before 04:00 the day being closed is still yesterday", () => {
  assert.equal(closeDateOf(TOMORROW, "00:00"), TODAY);
  assert.equal(closeDateOf(TOMORROW, "03:59"), TODAY);
  assert.equal(closeDateOf(TOMORROW, "04:00"), TOMORROW);
  assert.equal(closeDateOf(TODAY, "23:59"), TODAY);
  assert.equal(closeDateOf("2027-01-01", "01:30"), "2026-12-31");
  assert.equal(closeDate(new Date(`${TODAY}T23:59:00Z`)), TODAY);
  assert.equal(closeDate(new Date(`${TOMORROW}T00:30:00Z`)), TODAY);
  assert.equal(closeDate(new Date(`${TOMORROW}T04:00:00Z`)), TOMORROW);
});

test("tomorrow is the next calendar day, or the next working day when weekends are off", () => {
  const [fri, sat, sun, mon] = ["2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14"];
  assert.equal(nextDay(TODAY, false), fri); // Thursday → Friday either way
  assert.equal(nextDay(TODAY, true), fri);
  assert.equal(nextDay(fri, false), mon);
  assert.equal(nextDay(fri, true), sat);
  assert.equal(nextDay(sat, false), mon);
  assert.equal(nextDay(sun, false), mon);
  const task = { status: "todo", due: fri, notes: null };
  assert.deepEqual(carryPatch(task, "tomorrow", fri, null, false), { due: mon, reviewed: 1 });
  assert.deepEqual(carryPatch(task, "tomorrow", fri, null, true), { due: sat, reviewed: 1 });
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
  const late = due(undefined);
  const early = due(undefined);
  for (const id of [late, early]) db.updateTask(id, { status: "done" });
  set.run(`${TOMORROW}T01:15:00.000Z`, late); // finished after midnight: still this evening
  set.run(`${TODAY}T02:00:00.000Z`, early); // finished before 04:00 today: the evening before
  assert.deepEqual(leftToday(TODAY).map((x) => x.id), [b, a]);
  assert.deepEqual(doneToday(TODAY).map((x) => x.id), [d2, d1, late]);
  assert.deepEqual(doneToday(TOMORROW), []);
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

test("on a Friday the rest moves to Monday; with weekends on, to Saturday", () => {
  const [fri, sat, mon] = ["2026-12-11", "2026-12-12", "2026-12-14"];
  clear();
  const [a, b] = [due(fri), due(TODAY)];
  assert.equal(carryTarget(fri), mon);
  assert.equal(carryOver(a, "tomorrow", fri), true);
  assert.equal(carryAllTomorrow(fri), 1);
  assert.equal(db.getTask(a)!.due, mon);
  assert.equal(db.getTask(b)!.due, mon);
  setConfig({ weekends: true });
  try {
    const c = due(fri);
    assert.equal(carryTarget(fri), sat);
    assert.equal(carryAllTomorrow(fri), 1);
    assert.equal(db.getTask(c)!.due, sat);
  } finally {
    setConfig({});
  }
});

test("a close just after midnight belongs to the evening: mark, left-overs and tomorrow agree", () => {
  clear();
  const night = new Date(`${TOMORROW}T00:40:00Z`); // 00:40 on Friday, closing Thursday
  const day = closeDate(night);
  assert.equal(day, TODAY);
  const left = due(TODAY);
  const fridays = due(TOMORROW); // due on the day that has just begun: not left over yet
  assert.deepEqual(leftToday(day).map((x) => x.id), [left]);
  assert.equal(carryOver(left, "tomorrow", day), true);
  assert.equal(db.getTask(left)!.due, TOMORROW); // "tomorrow" is the Friday that has begun, not Saturday
  assert.equal(db.getTask(fridays)!.due, TOMORROW);
  const { note } = closeDay(day, "Late one.", night);
  assert.equal(note!.source_ref, `close of day:${TODAY}`);
  assert.equal(dayClosed(closeDate(new Date(`${TODAY}T23:50:00Z`)))!.date, TODAY);
  assert.equal(dayClosed(closeDate(new Date(`${TOMORROW}T03:59:00Z`)))!.date, TODAY); // the mark stays through the night
  assert.equal(dayClosed(closeDate(new Date(`${TOMORROW}T04:00:00Z`))), null); // and Friday starts open
  assert.equal(dayClosed(closeDate(new Date(`${TOMORROW}T17:00:00Z`))), null);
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
  // Saving again the same day replaces the line; a close that carries no note at all keeps it.
  closeDay(TODAY, "Shipped the pricing page, one bug left.", new Date(`${TODAY}T18:00:00Z`));
  closeDay(TODAY, undefined, new Date(`${TODAY}T18:30:00Z`));
  assert.equal(closeNote(TODAY)!.title, "Shipped the pricing page, one bug left.");
  assert.equal(db.getDb().prepare("SELECT COUNT(*) AS c FROM context_items").get()!.c, 1);
  assert.equal(dayClosed(TODAY)!.at, `${TODAY}T18:30:00.000Z`);
  assert.deepEqual(db.listContext({ kind: "note" }).map((c) => c.title), ["Shipped the pricing page, one bug left."]);
  assert.deepEqual(weekActivity(mondayOf(TODAY)).context.map((c) => c.source_ref), [`close of day:${TODAY}`]);
  assert.equal(closeNote(addDays(TODAY, 1)), null);
});

test("saving an empty note removes the day's note and nothing else", () => {
  clear();
  closeDay("2026-12-09", "Yesterday's line.", new Date("2026-12-09T17:00:00Z"));
  closeDay(TODAY, "A line I will take back.", new Date(`${TODAY}T17:05:00Z`));
  db.tagContext(closeNote(TODAY)!.id, { topics: ["pricing"], related_projects: ["website"] });
  const { note, closed } = closeDay(TODAY, "   ", new Date(`${TODAY}T17:10:00Z`));
  assert.equal(note, null);
  assert.equal(closeNote(TODAY), null);
  assert.equal(closed.date, TODAY); // the day stays closed
  assert.deepEqual(db.listContext({ kind: "note" }).map((c) => c.title), ["Yesterday's line."]);
  const left = (table: string) => Number((db.getDb().prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c);
  assert.equal(left("context_entities"), 0);
  assert.equal(left("context_projects"), 0);
  assert.equal(closeDay(TODAY, "", new Date(`${TODAY}T17:20:00Z`)).note, null); // nothing to remove: fine
});

test("closing the day changes the stamp the open windows poll", () => {
  clear();
  const before = db.changeStamp();
  closeDay(TODAY, undefined, new Date(`${TODAY}T17:00:00Z`)); // no note: only the mark changes
  const closed = db.changeStamp();
  assert.notEqual(closed, before);
  assert.equal(db.changeStamp(), closed);
  closeDay(TODAY, undefined, new Date(`${TODAY}T17:30:00Z`));
  assert.notEqual(db.changeStamp(), closed);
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

test("after midnight the nudge looks at the evening it belongs to", () => {
  const late = { closeDayAt: "00:30", quietHours: null };
  clear();
  plan("12:00", {});
  due(TODAY);
  due(TOMORROW); // due on the day that has just begun: not part of this evening
  const notes = plan("00:40", late, TOMORROW);
  assert.deepEqual(notes.map((x) => x.kind), ["close-day"]);
  assert.match(notes[0].body, /1 still due/);
  // Closed at 23:00 the evening before: the nudge at 00:40 stays silent.
  clear();
  plan("12:00", {});
  due(TODAY);
  closeDay(TODAY, null, new Date(`${TODAY}T23:00:00Z`));
  assert.deepEqual(plan("00:40", late, TOMORROW), []);
});

test("it skips the weekend unless weekends are on, and has a sample", () => {
  clear();
  const sat = "2026-12-12";
  plan("12:00", {}, sat);
  assert.deepEqual(plan("17:31", { closeDayAt: "17:30" }, sat), []);
  assert.deepEqual(plan("17:35", { closeDayAt: "17:30", weekends: true }, sat).map((x) => x.kind), ["close-day"]);
  assert.ok(sampleNotes().some((x) => x.kind === "close-day" && x.path === "/close"));
});

test("time settings: unset and null pass, anything that is not a time of day is named", () => {
  for (const ok of [undefined, null, "16:00", "9:05", "00:00", "23:59"]) assert.equal(timeSettingProblem(ok), null, String(ok));
  for (const bad of ["", "16", "16.00", "4pm", "24:00", "12:60", " 16:00", 16, true, ["16:00"]]) assert.notEqual(timeSettingProblem(bad), null, String(bad));
  // A time that cannot be falls back to the default hour, as a malformed one does.
  assert.equal(closePromptDue("15:00", "99:99"), false);
  assert.equal(closePromptDue("16:30", "99:99"), true);
});
