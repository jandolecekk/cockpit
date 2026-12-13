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
  await changes("an edited context item", () =>
    db.pushContext({ kind: "note", title: "Pricing call notes", project: "website", body: "New body", ts: "2030-01-01T00:00:00.000Z" }),
  );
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
