import { test } from "node:test";
import assert from "node:assert/strict";
import { trimLeadingWeeks } from "../lib/dates.ts";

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
