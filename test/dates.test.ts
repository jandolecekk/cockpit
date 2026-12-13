import { test } from "node:test";
import assert from "node:assert/strict";
import { dueShortcuts, trimLeadingWeeks } from "../lib/dates.ts";

test("heatmap: leading empty weeks are dropped down to a minimum", () => {
  const weeks = (n: number, firstData: number | null) => Array.from({ length: n * 7 - 3 }, (_, i) => ({ i, n: firstData !== null && i >= firstData ? 1 : 0 }));
  const has = (d: { n: number }) => d.n > 0;
  // data from week 20 of 26: 6 weeks of data, padded to the minimum of 8
  assert.equal(trimLeadingWeeks(weeks(26, 20 * 7 + 2), has, 8)[0].i, 18 * 7);
  // data from week 10: starts exactly at that week's Monday
  assert.equal(trimLeadingWeeks(weeks(26, 10 * 7 + 4), has, 8)[0].i, 10 * 7);
  // data in the first week, or none at all: full range / the minimum
  assert.equal(trimLeadingWeeks(weeks(26, 0), has, 8).length, 26 * 7 - 3);
  assert.equal(trimLeadingWeeks(weeks(26, null), has, 8)[0].i, 18 * 7);
  // shorter than the minimum stays as it is
  assert.equal(trimLeadingWeeks(weeks(4, null), has, 8).length, 4 * 7 - 3);
});

test("due shortcuts: no two stand for the same date", () => {
  const of = (today: string) => dueShortcuts(today).map((x) => `${x.key}:${x.date}`);
  // Wednesday: today, tomorrow, this week's Friday
  assert.deepEqual(of("2026-12-09"), ["today:2026-12-09", "tomorrow:2026-12-10", "friday:2026-12-11"]);
  // Thursday: Friday is tomorrow, so it is left out
  assert.deepEqual(of("2026-12-10"), ["today:2026-12-10", "tomorrow:2026-12-11"]);
  // Friday and the weekend: Friday means next week's
  assert.deepEqual(of("2026-12-11"), ["today:2026-12-11", "tomorrow:2026-12-12", "friday:2026-12-18"]);
  assert.deepEqual(of("2026-12-12"), ["today:2026-12-12", "tomorrow:2026-12-13", "friday:2026-12-18"]);
  assert.deepEqual(of("2026-12-13"), ["today:2026-12-13", "tomorrow:2026-12-14", "friday:2026-12-18"]);
  // every day of a week: keys and dates are unique
  for (let d = 7; d <= 13; d++) {
    const list = dueShortcuts(`2026-12-${String(d).padStart(2, "0")}`);
    assert.equal(new Set(list.map((x) => x.date)).size, list.length);
    assert.equal(new Set(list.map((x) => x.key)).size, list.length);
  }
});
