import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUP_LIMIT, groupByProject, hiddenCount, parseTodayView } from "../lib/today-view.ts";

const task = (id: number, project: string | null) => ({ id, project });

test("the view defaults to the flat list; only a known value switches it", () => {
  assert.equal(parseTodayView(undefined), "list");
  assert.equal(parseTodayView(null), "list");
  assert.equal(parseTodayView(""), "list");
  assert.equal(parseTodayView("board"), "list");
  assert.equal(parseTodayView("list"), "list");
  assert.equal(parseTodayView("project"), "project");
});

test("groups come in the order of their most urgent task, tasks keep their order inside", () => {
  // The input is sorted most urgent first, as Today's lists are.
  const groups = groupByProject([task(1, "pipeline"), task(2, "website"), task(3, "pipeline"), task(4, "hiring"), task(5, "website")]);
  assert.deepEqual(groups.map((g) => g.slug), ["pipeline", "website", "hiring"]);
  assert.deepEqual(groups.map((g) => g.tasks.map((t) => t.id)), [[1, 3], [2, 5], [4]]);
});

test("tasks without a project come last, even when they are the most urgent", () => {
  const groups = groupByProject([task(1, null), task(2, "website"), task(3, ""), task(4, "hiring")]);
  assert.deepEqual(groups.map((g) => g.slug), ["website", "hiring", null]);
  assert.deepEqual(groups.at(-1)!.tasks.map((t) => t.id), [1, 3]); // an empty slug is no project too
});

test("no tasks, no groups; nothing but loose tasks is one group", () => {
  assert.deepEqual(groupByProject([]), []);
  const groups = groupByProject([task(1, null), task(2, null)]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].slug, null);
});

test("a long group folds to the limit; one leftover row is shown rather than hidden", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => task(i + 1, "website"));
  assert.equal(GROUP_LIMIT, 5);
  assert.equal(groupByProject(many(5))[0].hidden, 0);
  assert.equal(groupByProject(many(6))[0].hidden, 0); // "Show 1 more" would hide nothing worth a click
  assert.equal(groupByProject(many(7))[0].hidden, 2);
  assert.equal(groupByProject(many(12))[0].hidden, 7);
  assert.equal(groupByProject(many(12))[0].tasks.length, 12); // every task is still in the group
  assert.equal(groupByProject(many(12), 3)[0].hidden, 9);
  assert.equal(hiddenCount(0, 5), 0);
});

test("grouping does not change the list it was given", () => {
  const list = [task(1, "b"), task(2, null), task(3, "a")];
  const copy = structuredClone(list);
  groupByProject(list);
  assert.deepEqual(list, copy);
});
