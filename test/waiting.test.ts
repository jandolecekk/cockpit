import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit();
const db = await import("../lib/db.ts");
const { followUpDue, followUpPatch, NUDGE_WORKDAYS } = await import("../lib/waiting.ts");
const { addWorkdays } = await import("../lib/dates.ts");

const FRIDAY = "2026-12-11";

test("working days skip the weekend", () => {
  assert.equal(addWorkdays("2026-12-07", 3), "2026-12-10"); // Monday → Thursday
  assert.equal(addWorkdays(FRIDAY, 1), "2026-12-14"); // Friday → Monday
  assert.equal(addWorkdays(FRIDAY, 3), "2026-12-16"); // Friday → Wednesday
  assert.equal(addWorkdays("2026-12-12", 1), "2026-12-14"); // Saturday → Monday
  assert.equal(addWorkdays("2026-12-31", 3), "2027-01-05"); // over the new year
});

test("a follow-up is due on its date and after it, only while waiting", () => {
  const waiting = { status: "waiting", due: FRIDAY };
  assert.equal(followUpDue(waiting, "2026-12-10"), false);
  assert.equal(followUpDue(waiting, FRIDAY), true);
  assert.equal(followUpDue(waiting, "2026-12-14"), true);
  assert.equal(followUpDue({ status: "waiting", due: null }, FRIDAY), false);
  assert.equal(followUpDue({ status: "todo", due: "2026-12-01" }, FRIDAY), false);
});

const park = (title: string) => {
  const { task } = db.createTask({ title, project: "website", waiting_on: "Chloe Martin", due: "2026-12-09", allow_similar: true });
  db.updateTask(task.id, { notes: "Asked for the final copy." });
  return db.getTask(task.id)!;
};

test("got a reply: back to todo, due today, no longer waiting on anyone, noted", () => {
  const task = park("Final hero copy");
  assert.equal(task.status, "waiting");
  const after = db.updateTask(task.id, followUpPatch(task, "reply", FRIDAY))!;
  assert.equal(after.status, "todo");
  assert.equal(after.due, FRIDAY);
  assert.equal(after.waiting_on, null);
  assert.equal(after.reviewed, 1);
  assert.equal(after.notes, `Asked for the final copy.\n[reply ${FRIDAY}] got a reply from Chloe Martin`);
});

test("nudge again: still waiting, next follow-up in 3 working days, noted", () => {
  const task = park("Pricing sign-off");
  const after = db.updateTask(task.id, followUpPatch(task, "nudge", FRIDAY))!;
  assert.equal(NUDGE_WORKDAYS, 3);
  assert.equal(after.status, "waiting");
  assert.equal(after.waiting_on, "Chloe Martin");
  assert.equal(after.due, "2026-12-16");
  assert.match(after.notes!, /\n\[nudged 2026-12-11\] next follow-up 2026-12-16$/);
  assert.equal(followUpDue(after, FRIDAY), false);
});

test("give up: dropped (never deleted), noted with who did not answer", () => {
  const task = park("Logo files");
  const after = db.updateTask(task.id, followUpPatch(task, "giveup", FRIDAY))!;
  assert.equal(after.status, "dropped");
  assert.equal(after.done_at, null);
  assert.match(after.notes!, /\[dropped 2026-12-11\] gave up: no reply from Chloe Martin$/);
  assert.ok(db.getTask(task.id));
});

test("a task without notes or a name still gets a clean note", () => {
  const patch = followUpPatch({ status: "waiting", due: FRIDAY, waiting_on: null, notes: null }, "reply", FRIDAY);
  assert.equal(patch.notes, `[reply ${FRIDAY}] got a reply`);
});
