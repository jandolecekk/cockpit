// The Tasks page's text filter (lib/task-filter.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { FILTER_NOTES_CHARS, taskFilterIndex, taskFilterText, taskMatches } from "../lib/task-filter.ts";

const task = { id: 7, title: "Send the Q3 report", notes: "Ask Nora for the numbers first", waiting_on: "Theo Sample" };

test("title, notes and waiting-on are searched; nothing else", () => {
  const text = taskFilterText(task);
  for (const q of ["report", "q3 send", "nora numbers", "theo", "REPORT theo"]) assert.equal(taskMatches(q, text), true, q);
  for (const q of ["invoice", "report invoice", "website"]) assert.equal(taskMatches(q, text), false, q);
  assert.equal(taskMatches("", text), true);
  assert.equal(taskMatches("   ", text), true);
  assert.equal(taskFilterText({ title: "Only a title", notes: null, waiting_on: null }), "Only a title");
});

test("accents and case do not matter", () => {
  const text = taskFilterText({ title: "Zavolat Žofii kvůli smlouvě" });
  assert.equal(taskMatches("zofii smlouve", text), true);
  assert.equal(taskMatches("ŽOFII", text), true);
});

test("the index is keyed by task id and long notes are cut", () => {
  const long = { id: 9, title: "Long", notes: "x".repeat(FILTER_NOTES_CHARS) + " needle" };
  const index = taskFilterIndex([task, long]);
  assert.deepEqual(Object.keys(index), ["7", "9"]);
  assert.equal(taskMatches("report", index[7]), true);
  assert.equal(taskMatches("needle", index[9]), false);
});
