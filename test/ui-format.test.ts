import { test } from "node:test";
import assert from "node:assert/strict";
import { dayCount, dueInfo, fullDate, relativeTime, shortDate } from "../lib/ui-format.ts";

const words = { overdue: "overdue", today: "today", tomorrow: "tomorrow" };
const slova = { overdue: "po termínu", today: "dnes", tomorrow: "zítra" };
// Czech dates come with non-breaking spaces from Intl; compare on plain ones.
const plain = (s: string) => s.replace(/ /g, " ");

test("short date: one format per locale", () => {
  assert.equal(shortDate("2026-12-01", "en-GB"), "1 Dec");
  assert.equal(plain(shortDate("2026-12-01", "cs-CZ")), "1. 12.");
  assert.equal(shortDate("2026-01-31", "en-GB"), "31 Jan");
  // a full timestamp is cut to its date, not shifted by the runtime timezone
  assert.equal(shortDate("2026-12-16T23:30:00Z", "en-GB"), "16 Dec");
});

test("full date for tooltips", () => {
  assert.equal(fullDate("2026-12-16", "en-GB"), "Wednesday 16 December");
  assert.equal(plain(fullDate("2026-12-16", "cs-CZ")), "středa 16. prosince");
});

test("day count: plural forms in English and Czech", () => {
  assert.deepEqual([1, 2, 8].map((n) => dayCount(n, "en-GB")), ["1 day", "2 days", "8 days"]);
  assert.deepEqual([1, 2, 4, 5, 21].map((n) => dayCount(n, "cs-CZ")), ["1 den", "2 dny", "4 dny", "5 dní", "21 dní"]);
});

test("due: overdue is spelled out, near dates are words, later ones the short date", () => {
  const today = "2026-12-13";
  assert.equal(dueInfo(null, today, "en-GB", words), null);
  assert.deepEqual(dueInfo("2026-12-10", today, "en-GB", words), { text: "3 days overdue", tone: "danger", title: "Thursday 10 December" });
  assert.equal(dueInfo("2026-12-12", today, "en-GB", words)!.text, "1 day overdue");
  assert.equal(dueInfo(today, today, "en-GB", words)!.text, "today");
  assert.equal(dueInfo(today, today, "en-GB", words)!.tone, "warn");
  assert.equal(dueInfo("2026-12-14", today, "en-GB", words)!.text, "tomorrow");
  assert.equal(dueInfo("2026-12-16", today, "en-GB", words)!.text, "16 Dec");
  assert.equal(plain(dueInfo("2026-12-16", today, "cs-CZ", slova)!.text), "16. 12.");
  assert.equal(dueInfo("2026-12-11", today, "cs-CZ", slova)!.text, "2 dny po termínu");
});

test("relative time: recent in words, older than a week as the short date", () => {
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  assert.equal(relativeTime(null, "en-GB"), "–");
  assert.equal(relativeTime(ago(2 * 3600_000), "en-GB"), "2 hours ago");
  assert.equal(relativeTime(ago(3 * 86400_000), "en-GB"), "3 days ago");
  const old = ago(30 * 86400_000);
  assert.equal(relativeTime(old, "en-GB", (iso) => iso.slice(0, 10)), shortDate(old, "en-GB"));
  assert.match(plain(relativeTime(old, "cs-CZ", (iso) => iso.slice(0, 10))), /^\d{1,2}\. \d{1,2}\.$/);
});
