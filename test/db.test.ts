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
