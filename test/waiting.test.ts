import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { tempCockpit } from "./helpers.ts";

const { db: dbFile } = tempCockpit();
const db = await import("../lib/db.ts");
const { followUpDue, followUpPatch, undoGiveUpPatch, NUDGE_WORKDAYS } = await import("../lib/waiting.ts");
const keys = await import("../lib/keys.ts");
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

test("give up can be undone: waiting again as before, the note line removed", () => {
  const task = park("Venue quote");
  const before = { due: task.due, waiting_on: task.waiting_on };
  const dropped = db.changeTask(task.id, (x) => followUpPatch(x, "giveup", FRIDAY))!;
  assert.equal(dropped.status, "dropped");
  const back = db.changeTask(task.id, (x) => undoGiveUpPatch(x, before))!;
  assert.equal(back.status, "waiting");
  assert.equal(back.waiting_on, "Chloe Martin");
  assert.equal(back.due, "2026-12-09");
  assert.equal(back.notes, "Asked for the final copy.");
});

test("an old undo does nothing once the task changed again", () => {
  const task = park("Badge order");
  const before = { due: task.due, waiting_on: task.waiting_on };
  db.changeTask(task.id, (x) => followUpPatch(x, "giveup", FRIDAY));
  db.updateTask(task.id, { status: "todo" }); // reopened by hand
  assert.equal(undoGiveUpPatch(db.getTask(task.id)!, before), null);
  assert.equal(db.changeTask(task.id, (x) => undoGiveUpPatch(x, before))!.status, "todo");
});

test("undo keeps only a real date and a short name from the browser", () => {
  const patch = undoGiveUpPatch(
    { status: "dropped", due: null, waiting_on: null, notes: `[dropped ${FRIDAY}] gave up: no reply` },
    { due: "not a date", waiting_on: "x".repeat(500) },
  )!;
  assert.equal(patch.due, null);
  assert.equal(patch.waiting_on!.length, 200);
  assert.equal(patch.notes, null);
});

test("a follow-up keeps a note written by another process just before it (one transaction)", () => {
  const task = park("Catering menu");
  // The MCP server is another process with its own connection to the same file.
  const other = new DatabaseSync(dbFile);
  other.prepare("UPDATE tasks SET notes = notes || char(10) || ? WHERE id = ?").run("[note from Claude] she replied in Slack", task.id);
  other.close();
  const after = db.changeTask(task.id, (x) => followUpPatch(x, "reply", FRIDAY))!;
  assert.match(after.notes!, /she replied in Slack\n\[reply 2026-12-11\]/);
});

test("the g prefix: pending for a second, then over", () => {
  keys.startGoPrefix(1000);
  assert.equal(keys.goPending(1500), true);
  assert.equal(keys.goPending(2000), false);
  keys.startGoPrefix(3000);
  keys.endGoPrefix();
  assert.equal(keys.goPending(3001), false);
});
