import { test } from "node:test";
import assert from "node:assert/strict";
import { briefLead } from "../lib/format.ts";

test("brief lead: a paragraph that starts in bold is the lead", () => {
  const md = "**Today is about the launch.**\n\n- first item\n- second item";
  assert.equal(briefLead(md), "Today is about the launch.");
});

test("brief lead: headings and list items are skipped", () => {
  assert.equal(briefLead("# Brief\n\n- a list item\n\n1. a step\n\nThe real lead."), "The real lead.");
  assert.equal(briefLead("* starred item\n\n+ plus item"), "");
});
