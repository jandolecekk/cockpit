import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit();
const db = await import("../lib/db.ts");

test("a task with the same title in the same project is a duplicate", () => {
  const a = db.createTask({ title: "Ship the pricing page", project: "website" });
  const b = db.createTask({ title: "ship the  pricing page", project: "website" });
  assert.equal(a.duplicate, false);
  assert.equal(b.duplicate, true);
  assert.equal(b.task.id, a.task.id);
});

test("a very similar title is a duplicate unless allow_similar is set", () => {
  const a = db.createTask({ title: "Write onboarding email four case study", project: "onboarding" });
  const b = db.createTask({ title: "Write onboarding email four, case study draft", project: "onboarding" });
  assert.equal(b.duplicate, true);
  assert.equal(b.task.id, a.task.id);
  const c = db.createTask({ title: "Write onboarding email four, case study draft", project: "onboarding", allow_similar: true });
  assert.equal(c.duplicate, false);
});

test("the same title in another project is a different task", () => {
  db.createTask({ title: "Update the README", project: "alpha" });
  const b = db.createTask({ title: "Update the README", project: "beta" });
  assert.equal(b.duplicate, false);
});

test("a task the user dropped is never created again by Claude", () => {
  const a = db.createTask({ title: "Migrate to the new CMS", project: "website", created_by: "claude" });
  db.updateTask(a.task.id, { status: "dropped" });
  const b = db.createTask({ title: "Migrate to the new CMS", project: "website", created_by: "claude" });
  assert.equal(b.duplicate, true);
  assert.equal(b.task.status, "dropped");
});

test("closing a task sets done_at; reopening clears it", () => {
  const { task } = db.createTask({ title: "Rotate the API key", project: "ops" });
  const done = db.updateTask(task.id, { status: "done" })!;
  assert.equal(done.status, "done");
  assert.ok(done.done_at);
  const reopened = db.updateTask(task.id, { status: "todo" })!;
  assert.equal(reopened.done_at, null);
});

test("new Claude tasks are unreviewed; tasks are never deleted by status changes", () => {
  const { task } = db.createTask({ title: "Review the A/B test", project: "onboarding", created_by: "claude" });
  assert.equal(task.reviewed, 0);
  db.updateTask(task.id, { status: "dropped" });
  assert.ok(db.getTask(task.id));
});

test("a bare first name resolves to the one full name, two full names stay two people", () => {
  db.upsertEntity({ kind: "person", name: "Anna Novak" });
  assert.equal(db.findEntity("person", "Anna")?.name, "Anna Novak");
  db.upsertEntity({ kind: "person", name: "Martin Novak" });
  db.upsertEntity({ kind: "person", name: "Martin Svoboda" });
  assert.equal(db.findEntity("person", "Martin"), null);
  assert.notEqual(db.findEntity("person", "Martin Novak")?.id, db.findEntity("person", "Martin Svoboda")?.id);
});

test("a person first saved by first name is found by the full name later", () => {
  // Saved as "Petra" (slug "petra"), later the full name becomes the display name.
  const first = db.upsertEntity({ kind: "person", name: "Petra" });
  db.upsertEntity({ kind: "person", name: "Petra Lindqvist" });
  assert.equal(db.getEntity(first.id)?.name, "Petra Lindqvist");
  // A later sync tags "Petra Lindqvist" again: same person, not a second one.
  const again = db.upsertEntity({ kind: "person", name: "Petra Lindqvist" });
  assert.equal(again.id, first.id);
  assert.equal(db.findEntity("person", "Petra Lindqvist")?.id, first.id);
});

test("context items are tagged with people, topics and related projects", () => {
  const { item, links } = db.pushContext({
    project: "website",
    kind: "meeting",
    title: "Pricing page review",
    people: ["Anna"],
    topics: ["Stripe"],
    related_projects: ["pricing-calc"],
    source_ref: "test:1",
  });
  assert.ok(item.id);
  assert.deepEqual(links.people, ["Anna Novak"]);
  assert.deepEqual(links.topics, ["Stripe"]);
  assert.deepEqual(links.related_projects, ["pricing-calc"]);
  // Same source_ref updates instead of duplicating.
  const again = db.pushContext({ project: "website", kind: "meeting", title: "Pricing page review (edited)", source_ref: "test:1" });
  assert.equal(again.updated, true);
  assert.equal(again.item.id, item.id);
});

test("working days skip the weekend; by Friday is offered Monday to Thursday", async () => {
  const { addWorkdays, fridayAhead } = await import("../lib/dates.ts");
  assert.equal(addWorkdays("2026-12-07", 3), "2026-12-10"); // Monday → Thursday
  assert.equal(addWorkdays("2026-12-10", 3), "2026-12-15"); // Thursday → Tuesday
  assert.equal(addWorkdays("2026-12-12", 1), "2026-12-14"); // Saturday → Monday
  assert.equal(fridayAhead("2026-12-07"), "2026-12-11");
  assert.equal(fridayAhead("2026-12-10"), "2026-12-11");
  assert.equal(fridayAhead("2026-12-11"), null);
  assert.equal(fridayAhead("2026-12-13"), null);
});

test("a waiting task without a date gets a follow-up date; a set date is kept", async () => {
  const { addWorkdays } = await import("../lib/dates.ts");
  const { localDate } = await import("../lib/config.ts");
  const followUp = addWorkdays(localDate(), db.FOLLOW_UP_WORKDAYS);
  const a = db.createTask({ title: "Hear back on the contract", project: "legal", waiting_on: "Anna" });
  assert.equal(a.task.status, "waiting");
  assert.equal(a.task.due, followUp);
  const b = db.createTask({ title: "Review the logo options", project: "brand" });
  assert.equal(db.updateTask(b.task.id, { status: "waiting" })!.due, followUp);
  const c = db.createTask({ title: "Sign the lease", project: "office", due: "2027-01-05" });
  assert.equal(db.updateTask(c.task.id, { waiting_on: "Ben" })!.due, "2027-01-05");
});

test("Today's later list puts priority first, then the oldest", () => {
  const low = db.createTask({ title: "Tidy the wiki sidebar", project: "plan-test", priority: 3 }).task;
  const old = db.createTask({ title: "Rename the staging bucket", project: "plan-test" }).task;
  const urgent = db.createTask({ title: "Answer the security questionnaire", project: "plan-test", priority: 1 }).task;
  const ids = db.getToday().later.filter((t) => t.project === "plan-test").map((t) => t.id);
  assert.deepEqual(ids, [urgent.id, old.id, low.id]);
});

test("missed sync mornings count working days only", async () => {
  const { missedWorkdays } = await import("../lib/dates.ts");
  assert.equal(missedWorkdays("2026-12-07", "2026-12-07"), 0); // same day
  assert.equal(missedWorkdays("2026-12-07", "2026-12-08"), 0); // yesterday's sync, today's not due yet
  assert.equal(missedWorkdays("2026-12-04", "2026-12-07"), 0); // Friday → Monday
  assert.equal(missedWorkdays("2026-12-03", "2026-12-07"), 1); // Thursday → Monday: Friday missed
  assert.equal(missedWorkdays("2026-11-25", "2026-12-02"), 4);
});
