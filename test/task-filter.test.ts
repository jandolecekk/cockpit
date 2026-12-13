// The Tasks page's text filter (lib/task-filter.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { FILTER_NOTES_CHARS, boardTasks, taskFilterIndex, taskFilterText, taskMatches } from "../lib/task-filter.ts";

const task = { id: 7, title: "Send the Q3 report", notes: "Ask Nora for the numbers first", waiting_on: "Theo Sample" };

test("title, notes and waiting-on are searched; nothing else", () => {
  const text = taskFilterText(task);
  for (const q of ["report", "q3 send", "nora numbers", "theo", "REPORT theo"]) assert.equal(taskMatches(q, text), true, q);
  for (const q of ["invoice", "report invoice", "website"]) assert.equal(taskMatches(q, text), false, q);
  assert.equal(taskMatches("", text), true);
  assert.equal(taskMatches("   ", text), true);
  assert.equal(taskFilterText({ title: "Only a title", notes: null, waiting_on: null }), "only a title");
  // A word never matches across two fields.
  assert.equal(taskMatches("reporttheo", text), false);
  assert.equal(taskMatches("report theo", text), true);
});

test("accents and case do not matter", () => {
  const text = taskFilterText({ title: "Zavolat Žofii kvůli smlouvě" });
  assert.equal(taskMatches("zofii smlouve", text), true);
  assert.equal(taskMatches("ŽOFII", text), true);
  assert.equal(taskMatches("Žofii SMLOUVĚ", text), true);
});

test("the searched text is stored folded, once: lower case, no accents", () => {
  const text = taskFilterText({ title: "Zavolat Žofii", notes: "Příloha ČÍSLO 2", waiting_on: "Émile Sample" });
  assert.equal(text, "zavolat zofii\nemile sample\npriloha cislo 2");
  // Folding again changes nothing, so the match does not have to.
  assert.equal(text, text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase());
});

test("the index is keyed by task id and long notes are cut", () => {
  assert.ok(FILTER_NOTES_CHARS <= 400, "the cap keeps the page small");
  const start = "needle-at-the-start ";
  const long = { id: 9, title: "Long", notes: start + "x".repeat(FILTER_NOTES_CHARS - start.length) + " needle-past-the-cap" };
  const index = taskFilterIndex([task, long]);
  assert.deepEqual(Object.keys(index), ["7", "9"]);
  assert.equal(taskMatches("report", index[7]), true);
  assert.equal(taskMatches("needle-at-the-start", index[9]), true);
  assert.equal(taskMatches("needle-past-the-cap", index[9]), false);
  // Title and who it waits on are never cut by long notes: they come first.
  const both = taskFilterText({ title: "Renew the lease", notes: "y".repeat(5000), waiting_on: "Nora Example" });
  assert.equal(taskMatches("lease nora", both), true);
  assert.ok(both.length <= "Renew the lease".length + "Nora Example".length + FILTER_NOTES_CHARS + 2);
});

test("a board card carries no notes, only that there are some", () => {
  const full = { id: 3, title: "Card", notes: "n".repeat(4000), status: "todo", priority: 1, reviewed: 0, waiting_on: null, project: "website", due: "2026-03-02", source: "x", created_at: "", updated_at: "" };
  const [card, bare] = boardTasks([full, { ...full, id: 4, notes: null }] as never);
  assert.deepEqual(card, { id: 3, title: "Card", status: "todo", priority: 1, reviewed: 0, waiting_on: null, project: "website", due: "2026-03-02", recurrence: null, has_notes: true });
  assert.equal(bare.has_notes, false);
});
