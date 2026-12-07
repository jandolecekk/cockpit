import { test } from "node:test";
import assert from "node:assert/strict";
import { parseQuickAdd } from "../lib/parse.ts";

const projects = [
  { slug: "website", name: "Website relaunch" },
  { slug: "pricing-calc", name: "Pricing calculator" },
];
const today = "2026-12-07"; // a Monday
const parse = (s: string) => parseQuickAdd(s, projects, today);

test("plain text stays the title", () => {
  assert.deepEqual(parse("Write the release notes"), { title: "Write the release notes" });
});

test("project by slug, name prefix and slug prefix", () => {
  assert.equal(parse("Fix nav #website").project, "website");
  assert.equal(parse("Fix nav #Pricing").project, "pricing-calc");
  assert.equal(parse("Fix nav #pri").project, "pricing-calc");
  assert.equal(parse("Fix nav #unknown").title, "Fix nav #unknown");
});

test("priority and waiting on, anywhere in the text", () => {
  const p = parse("!1 Ask @Anna about copy");
  assert.equal(p.priority, 1);
  assert.equal(p.waiting_on, "Anna");
  assert.equal(p.title, "Ask about copy");
});

test("@channel, @here and @everyone are not people", () => {
  assert.equal(parse("Post in @channel").waiting_on, undefined);
});

test("due date only from the last word", () => {
  assert.equal(parse("Send it tomorrow").due, "2026-12-08");
  assert.equal(parse("Send it zítra").due, "2026-12-08");
  assert.equal(parse("Tomorrow plan").due, undefined);
  assert.equal(parse("Tomorrow plan").title, "Tomorrow plan");
});

test("weekdays are the next one, never today", () => {
  assert.equal(parse("Call friday").due, "2026-12-11");
  assert.equal(parse("Call monday").due, "2026-12-14");
  assert.equal(parse("Zavolat do pátku").due, "2026-12-11");
  assert.equal(parse("Zavolat do pátku").title, "Zavolat");
});

test("numeric dates, rolling into next year when already past", () => {
  assert.equal(parse("Renew 24.12.").due, "2026-12-24");
  assert.equal(parse("Renew 3.1.").due, "2027-01-03");
  assert.equal(parse("Renew 2027-02-01").due, "2027-02-01");
  assert.equal(parse("Renew 31.2.").due, undefined);
});

test("a single word is a title, not a date", () => {
  assert.deepEqual(parse("tomorrow"), { title: "tomorrow" });
});
