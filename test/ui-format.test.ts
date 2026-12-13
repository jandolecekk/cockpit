import { test } from "node:test";
import assert from "node:assert/strict";
import { dateIn, dayCount, dueInfo, fullDate, pluralForm, relativeTime, shortDate, taskSubtitle, todayEmptyText, wrapLabel } from "../lib/ui-format.ts";

const words = { overdue: "overdue", today: "today", tomorrow: "tomorrow" };
const slova = { overdue: "po termínu", today: "dnes", tomorrow: "zítra" };
// Czech dates come with non-breaking spaces from Intl; compare on plain ones.
const plain = (s: string) => s.replace(/ /g, " ");

test("short date: one format per locale", () => {
  assert.equal(shortDate("2026-12-01", "en-GB", 2026), "1 Dec");
  assert.equal(plain(shortDate("2026-12-01", "cs-CZ", 2026)), "1. 12.");
  assert.equal(shortDate("2026-01-31", "en-GB", 2026), "31 Jan");
  // a full timestamp is cut to its date, not shifted by the runtime timezone
  assert.equal(shortDate("2026-12-16T23:30:00Z", "en-GB", 2026), "16 Dec");
});

test("full date for tooltips", () => {
  assert.equal(fullDate("2026-12-16", "en-GB", 2026), "Wednesday 16 December");
  assert.equal(plain(fullDate("2026-12-16", "cs-CZ", 2026)), "středa 16. prosince");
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
  // the year shows when the due date is not in today's year
  assert.equal(dueInfo("2027-01-04", today, "en-GB", words)!.text, "4 Jan 2027");
  assert.equal(dueInfo("2025-12-30", today, "en-GB", words)!.title, "Tuesday 30 December 2025");
});

test("relative time: recent in words, older than a week as the short date", () => {
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  assert.equal(relativeTime(null, "en-GB"), "–");
  assert.equal(relativeTime(ago(2 * 3600_000), "en-GB"), "2 hours ago");
  assert.equal(relativeTime(ago(3 * 86400_000), "en-GB"), "3 days ago");
  const old = ago(30 * 86400_000);
  assert.equal(relativeTime(old, "en-GB", (iso) => iso.slice(0, 10)), shortDate(old, "en-GB"));
  assert.match(plain(relativeTime(old, "cs-CZ", (iso) => iso.slice(0, 10))), /^\d{1,2}\. \d{1,2}\.( \d{4})?$/);
});

test("dates in another year carry the year", () => {
  assert.equal(shortDate("2025-12-01", "en-GB", 2026), "1 Dec 2025");
  assert.equal(plain(shortDate("2025-12-01", "cs-CZ", 2026)), "1. 12. 2025");
  assert.equal(shortDate("2027-01-04", "en-GB", 2026), "4 Jan 2027");
  assert.equal(fullDate("2027-01-04", "en-GB", 2026), "Monday 4 January 2027");
  assert.equal(plain(fullDate("2027-01-04", "cs-CZ", 2026)), "pondělí 4. ledna 2027");
  // the default is the current year
  const y = new Date().getFullYear();
  assert.equal(shortDate(`${y}-03-05`, "en-GB"), "5 Mar");
  assert.equal(shortDate(`${y - 1}-03-05`, "en-GB"), `5 Mar ${y - 1}`);
});

test("local date of an instant in a timezone", () => {
  assert.equal(dateIn("2026-12-13T23:30:00Z", "UTC"), "2026-12-13");
  assert.equal(dateIn("2026-12-13T23:30:00Z", "Europe/Prague"), "2026-12-14");
  assert.equal(dateIn("2026-12-14T03:00:00Z", "America/New_York"), "2026-12-13");
});

test("palette: only a due date in the last segment of a task's subtitle is reformatted", () => {
  const y = new Date().getFullYear();
  assert.equal(taskSubtitle(`Website relaunch · ${y}-12-18`, "en-GB"), "Website relaunch · 18 Dec");
  assert.equal(taskSubtitle(`${y}-12-18`, "en-GB"), "18 Dec");
  assert.equal(plain(taskSubtitle(`Web · ${y}-12-18`, "cs-CZ")!), "Web · 18. 12.");
  // a project whose name ends in a date-like string, and no due date
  assert.equal(taskSubtitle(`Launch ${y}-12-18`, "en-GB"), `Launch ${y}-12-18`);
  assert.equal(taskSubtitle("Release 2026-99-99", "en-GB"), "Release 2026-99-99");
  assert.equal(taskSubtitle("Website relaunch", "en-GB"), "Website relaunch");
  assert.equal(taskSubtitle("", "en-GB"), "");
  assert.equal(taskSubtitle(undefined, "en-GB"), undefined);
});

test("empty Today list: nothing is 'all clear' before the first sync", () => {
  // a fresh install
  assert.deepEqual(todayEmptyText({ synced: false, open: 0, fresh: 0 }), ["nothingYet"]);
  // a task added by hand for later, still no sync: not "All clear. All new tasks triaged."
  assert.deepEqual(todayEmptyText({ synced: false, open: 2, fresh: 0 }), ["nothingToday", "notSyncedHint"]);
  assert.deepEqual(todayEmptyText({ synced: false, open: 2, fresh: 1 }), ["nothingToday", "notSyncedHint"]);
  // after a sync
  assert.deepEqual(todayEmptyText({ synced: true, open: 0, fresh: 0 }), ["allClear", "triageDone"]);
  assert.deepEqual(todayEmptyText({ synced: true, open: 3, fresh: 2 }), ["allClear"]);
});

test("graph labels wrap onto two lines instead of running wide", () => {
  assert.deepEqual(wrapLabel("Website"), ["Website"]);
  assert.deepEqual(wrapLabel("Customer research"), ["Customer", "research"]);
  // breaks at the space nearest the middle
  assert.deepEqual(wrapLabel("Annual pricing page redesign"), ["Annual pricing", "page redesign"]);
  // no space to break at: one line, cut
  assert.deepEqual(wrapLabel("#internationalisation"), ["#internationali…"]);
  // each line is cut to the width
  assert.deepEqual(wrapLabel("Extraordinarily long-winded project"), ["Extraordinarily", "long-winded pro…"]);
  for (const line of wrapLabel("A very long project name that keeps going and going")) assert.ok(line.length <= 16);
  assert.deepEqual(wrapLabel("  spaced   out  "), ["spaced out"]);
});

test("mention counts read as words, with the plural of each language", () => {
  const en = "{n} mention|{n} mentions";
  const cs = "{n} zmínka|{n} zmínky|{n} zmínek";
  assert.deepEqual([1, 2, 6].map((n) => pluralForm(en, n)), ["1 mention", "2 mentions", "6 mentions"]);
  assert.deepEqual([1, 2, 4, 5, 6, 0].map((n) => pluralForm(cs, n)), ["1 zmínka", "2 zmínky", "4 zmínky", "5 zmínek", "6 zmínek", "0 zmínek"]);
});
