import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit();
const db = await import("../lib/db.ts");

// Timestamps have millisecond resolution; wait one so two writes never share one.
const tick = () => new Promise((r) => setTimeout(r, 2));

/** The stamp after `change` differs from the one before it. */
async function changes(what: string, change: () => unknown) {
  const before = db.changeStamp();
  await tick();
  change();
  assert.notEqual(db.changeStamp(), before, `${what} should change the stamp`);
}

test("the stamp stays the same while nothing changes", () => {
  db.createTask({ title: "Something to start with" });
  assert.equal(db.changeStamp(), db.changeStamp());
});

test("the stamp starts with today's date, so Today turns over at midnight", () => {
  assert.match(db.changeStamp(), /^\d{4}-\d{2}-\d{2}\|/);
});

test("adding or changing tasks changes the stamp", async () => {
  let id = 0;
  await changes("a new task", () => (id = db.createTask({ title: "Ship the pricing page", project: "website" }).task.id));
  await changes("an edited task", () => db.updateTask(id, { title: "Ship the pricing page to staging" }));
  await changes("a closed task", () => db.updateTask(id, { status: "done" }));
});

test("context, tags, meetings, briefs, syncs, projects, people and sessions change the stamp", async () => {
  await changes("a context item", () => db.pushContext({ kind: "note", title: "Pricing call notes", project: "website" }));
  await changes("meetings", () => db.setEvents("2026-12-11", [{ start: "09:30", end: "09:45", title: "Team standup" }]));
  await changes("a brief", () => db.writeBrief("2026-12-11", "Today is about the website launch."));
  await changes("a sync run", () => db.recordSync({ summary: "3 new tasks" }));
  await changes("a project", () => db.upsertProject({ slug: "website", name: "Website relaunch", left_off: "Pricing page built" }));
  await changes("a person", () => db.upsertEntity({ kind: "person", name: "Chloe Martin" }));
  await changes("a session", () => db.recordSessionTurn({ id: "demo-session", project: "website", cwd: "/tmp/website" }));
});

test("app state (what notifications were sent) does not change the stamp", async () => {
  const before = db.changeStamp();
  await tick();
  db.setState("notify:last", "2026-12-11T08:30:00Z");
  assert.equal(db.changeStamp(), before);
});

test("editing an older context item in place changes the stamp (same count, id and newest ts)", async () => {
  const old = "2026-11-02T09:00:00.000Z";
  db.pushContext({ kind: "meeting", title: "Kickoff", ts: old, source_ref: "demo:kickoff" });
  db.pushContext({ kind: "note", title: "Something newer" });
  await changes("a body edit", () => db.pushContext({ kind: "meeting", title: "Kickoff", ts: old, source_ref: "demo:kickoff", body: "Decisions: ship in March" }));
  await changes("a title edit", () => db.pushContext({ kind: "meeting", title: "Project kickoff", ts: old, source_ref: "demo:kickoff" }));
});

test("swapping a tag changes the stamp (same number of tags)", async () => {
  const { item } = db.pushContext({ kind: "note", title: "Hero copy review", people: ["Chloe Martin"], source_ref: "demo:hero" });
  // Both exist before the swaps, so no new entity changes the stamp either.
  db.upsertEntity({ kind: "person", name: "Ben Carter" });
  db.upsertEntity({ kind: "topic", name: "pricing" });
  await changes("a person swapped", () => db.tagContext(item.id, { people: ["Ben Carter"] }));
  await changes("a topic swapped", () => db.tagContext(item.id, { topics: ["pricing"] }));
  db.upsertProject({ slug: "website" });
  db.upsertProject({ slug: "pricing-calc" });
  db.tagContext(item.id, { related_projects: ["website"] });
  await changes("a related project swapped", () => db.tagContext(item.id, { related_projects: ["pricing-calc"] }));
});
