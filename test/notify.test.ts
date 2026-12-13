import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit({ notifications: { enabled: true } });
const db = await import("../lib/db.ts");
const { addDays } = await import("../lib/dates.ts");
const { notifyConfig } = await import("../lib/config.ts");
const { planNotifications, commitPlan, inQuiet, sampleNotes } = await import("../lib/notify.ts");

// The plan's clock runs on days after today (timezone UTC), so the tasks made now are long settled.
const realToday = new Date().toISOString().slice(0, 10);
let wed = addDays(realToday, 2);
while (new Date(wed + "T00:00:00Z").getUTCDay() !== 3) wed = addDays(wed, 1);
const [tue, thu, fri, sat] = [addDays(wed, -1), addDays(wed, 1), addDays(wed, 2), addDays(wed, 3)];
const at = (day: string, hm: string) => new Date(`${day}T${hm}:00Z`);
const cfg = notifyConfig();

function run(now: Date, c = cfg) {
  const plan = planNotifications(now, c);
  commitPlan(plan);
  return plan.notes;
}
const kinds = (notes: { kind: string }[]) => notes.map((n) => n.kind);

test("quiet hours wrap over midnight", () => {
  assert.equal(inQuiet("22:00", ["20:00", "07:00"]), true);
  assert.equal(inQuiet("06:59", ["20:00", "07:00"]), true);
  assert.equal(inQuiet("07:00", ["20:00", "07:00"]), false);
  assert.equal(inQuiet("13:00", ["12:00", "14:00"]), true);
  assert.equal(inQuiet("13:00", null), false);
});

test("the first run starts from here and announces nothing old", () => {
  db.createTask({ title: "Old task from an earlier sync", project: "website" });
  assert.deepEqual(run(at(wed, "07:30")), []);
});

test("tasks Claude adds come as one notification; the user's own do not", () => {
  db.createTask({ title: "Send the proposal", project: "website" });
  db.createTask({ title: "Read the pilot feedback", project: "onboarding" });
  db.createTask({ title: "Buy a new keyboard", created_by: "me" });
  const notes = run(at(wed, "07:40"));
  assert.deepEqual(kinds(notes), ["tasks"]);
  assert.equal(notes[0].title, "Claude added 2 tasks");
  assert.match(notes[0].body, /• Send the proposal/);
  assert.doesNotMatch(notes[0].body, /keyboard/);
  assert.deepEqual(run(at(wed, "07:42")), []);
});

test("a single new task opens that task and names its project", () => {
  db.upsertProject({ slug: "website", name: "Website" });
  const { task } = db.createTask({ title: "Fix the footer links", project: "website" });
  const [n] = run(at(wed, "07:44"));
  assert.equal(n.title, "New task from Claude");
  assert.equal(n.subtitle, "Website");
  assert.equal(n.path, `/?task=${task.id}`);
});

test("a burst still in progress waits until Claude has been quiet for a while", () => {
  const off = { ...cfg, morningAt: null, afternoonAt: null, syncCheckAt: null, weeklyReviewAt: null, quietHours: null };
  db.createTask({ title: "Draft the launch post", project: "website" });
  assert.deepEqual(run(new Date(Date.now() + 30_000), off), []);
  assert.deepEqual(kinds(run(new Date(Date.now() + 2 * 60_000), off)), ["tasks"]);
});

test("nothing shows in the quiet hours; it comes when they end", () => {
  db.createTask({ title: "Answer the review comments", project: "website" });
  assert.deepEqual(run(at(wed, "22:00")), []);
  const notes = run(at(thu, "07:10"));
  assert.deepEqual(kinds(notes), ["tasks"]);
});

test("tasks Claude closes with evidence are announced with the evidence", () => {
  const { task } = db.createTask({ title: "Merge the pricing PR", project: "website" });
  run(at(thu, "07:20"));
  db.updateTask(task.id, { status: "done", notes: "[done 2026-01-01 by Claude] PR #12 merged" });
  const notes = run(at(thu, "07:25"));
  assert.deepEqual(kinds(notes), ["closed"]);
  assert.equal(notes[0].subtitle, "Merge the pricing PR");
  assert.equal(notes[0].body, "PR #12 merged");
  // The user closing a task is not news.
  const mine = db.createTask({ title: "Water the plants", created_by: "me" }).task;
  db.updateTask(mine.id, { status: "done" });
  assert.deepEqual(run(at(thu, "07:30")), []);
});

test("a finished sync becomes one summary instead of separate notifications", () => {
  db.createTask({ title: "Book the venue", project: "events" });
  db.recordSync({ summary: "test" });
  const notes = run(at(thu, "07:35"));
  assert.deepEqual(kinds(notes), ["sync"]);
  assert.equal(notes[0].title, "Sync done");
  assert.match(notes[0].subtitle!, /1 new to triage/);
});

test("a sync's summary counts the whole sync, also what was announced while it ran", () => {
  // The sync started (window_end) after the previous one, before it created its tasks.
  const start = new Date(Date.now() + 1).toISOString();
  while (new Date().toISOString() <= start);
  db.createTask({ title: "Reply to the agency", project: "events" });
  db.createTask({ title: "Check the catering offer", project: "events" });
  assert.deepEqual(kinds(run(at(thu, "07:36"))), ["tasks"]);
  db.recordSync({ window_start: start, window_end: start });
  const notes = run(at(thu, "07:38"));
  assert.deepEqual(kinds(notes), ["sync"]);
  assert.match(notes[0].subtitle!, /2 new to triage/);
  assert.match(notes[0].body, /Reply to the agency/);
});

test("the morning summary lists what is due and the follow-ups, once a day", () => {
  db.createTask({ title: "Pay the invoice", created_by: "me", due: thu });
  db.createTask({ title: "Renew the domain", created_by: "me", due: tue });
  db.createTask({ title: "Contract signature", created_by: "me", waiting_on: "Alex", due: thu });
  const notes = run(at(thu, "08:45"));
  assert.deepEqual(kinds(notes), ["morning", "followups"]);
  assert.equal(notes[0].title, "Today: 2 tasks");
  assert.match(notes[0].subtitle!, /1 overdue/);
  assert.match(notes[1].body, /Alex: Contract signature/);
  assert.deepEqual(run(at(thu, "09:00")), []);
});

test("Claude's tasks that become due after the morning get their own notification", () => {
  const { task } = db.createTask({ title: "Prepare the demo", project: "website" });
  run(at(thu, "09:05"));
  db.updateTask(task.id, { due: thu });
  const notes = run(at(thu, "09:10"));
  assert.deepEqual(kinds(notes), ["due"]);
  assert.equal(notes[0].title, "Now due today");
  assert.deepEqual(run(at(thu, "09:15")), []);
  // A new task that is due today already says so as a new task, not twice.
  db.createTask({ title: "Call the printer", project: "events", due: thu });
  assert.deepEqual(kinds(run(at(thu, "09:20"))), ["tasks"]);
});

test("the sync check warns on a working day without a morning sync", () => {
  const notes = run(at(thu, "10:05"));
  assert.deepEqual(kinds(notes), ["sync-missing"]);
  assert.match(notes[0].body, /Last sync/);
});

test("the afternoon reminder lists what is still due", () => {
  const notes = run(at(thu, "16:05"));
  assert.deepEqual(kinds(notes), ["afternoon"]);
  assert.match(notes[0].title, /Still due today: \d+ tasks/);
});

test("Friday brings the weekly review", () => {
  const notes = run(at(fri, "15:10"));
  assert.ok(kinds(notes).includes("weekly"));
  assert.equal(notes.find((n) => n.kind === "weekly")!.path, "/review");
});

test("no scheduled summaries at the weekend unless asked for", () => {
  assert.deepEqual(run(at(sat, "08:45")), []);
  assert.deepEqual(run(at(sat, "10:05"), { ...cfg, weekends: true }).map((n) => n.kind), ["morning", "followups"]);
});

test("turned off, new tasks are skipped for good, not held back", () => {
  db.createTask({ title: "Order the banners", project: "events" });
  assert.deepEqual(run(at(sat, "12:00"), { ...cfg, newTasks: false }), []);
  assert.deepEqual(run(at(sat, "12:05")), []);
});

test("there is an example of every kind", () => {
  assert.equal(new Set(sampleNotes().map((n) => n.kind)).size, 10);
});
