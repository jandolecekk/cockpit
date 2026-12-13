import { test } from "node:test";
import assert from "node:assert/strict";
import { reloadConfig } from "../lib/config.ts";
import { ageLabel, briefLead, dueLabel } from "../lib/format.ts";
import { shortDate } from "../lib/ui-format.ts";
import { tempCockpit } from "./helpers.ts";

test("brief lead: a paragraph that starts in bold is the lead", () => {
  const md = "**Today is about the launch.**\n\n- first item\n- second item";
  assert.equal(briefLead(md), "Today is about the launch.");
});

test("brief lead: headings and list items are skipped", () => {
  assert.equal(briefLead("# Brief\n\n- a list item\n\n1. a step\n\nThe real lead."), "The real lead.");
  assert.equal(briefLead("* starred item\n\n+ plus item"), "");
});

test("age label: waiting age is spelled out, carried tasks show the short date", () => {
  tempCockpit({ language: "en", timezone: "UTC" });
  reloadConfig();
  const ago = (days: number) => new Date(Date.now() - days * 86400_000 - 3600_000).toISOString();
  assert.equal(ageLabel(null, "updated"), null);
  assert.equal(ageLabel(ago(0), "updated"), null);
  assert.deepEqual(ageLabel(ago(1), "updated"), { text: "waiting 1 day", title: "No change for 1 day", tone: "muted", days: 1 });
  assert.equal(ageLabel(ago(8), "updated")!.text, "waiting 8 days");
  assert.equal(ageLabel(ago(8), "updated")!.tone, "warn");
  assert.equal(ageLabel(ago(14), "updated")!.tone, "danger");

  assert.equal(ageLabel(ago(1), "created"), null);
  const created = ago(9);
  const carried = ageLabel(created, "created")!;
  assert.equal(carried.text, `since ${shortDate(created, "en-GB")}`);
  assert.match(carried.text, /^since \d{1,2} [A-Z][a-z]{2}( \d{4})?$/);
  assert.equal(carried.title, "Open for 9 days");
  assert.equal(carried.tone, "warn");
  assert.equal(ageLabel(ago(3), "created")!.tone, "muted");
});

test("age label: Czech", () => {
  tempCockpit({ language: "cs", timezone: "UTC" });
  reloadConfig();
  const ago = (days: number) => new Date(Date.now() - days * 86400_000 - 3600_000).toISOString();
  assert.equal(ageLabel(ago(8), "updated")!.text, "čeká 8 dní");
  assert.equal(ageLabel(ago(3), "updated")!.text, "čeká 3 dny");
  assert.match(ageLabel(ago(9), "created")!.text.replace(/ /g, " "), /^od \d{1,2}\. \d{1,2}\.( \d{4})?$/);
  assert.equal(dueLabel(new Date(Date.now() - 2 * 86400_000).toISOString().slice(0, 10))!.text, "2 dny po termínu");
});
