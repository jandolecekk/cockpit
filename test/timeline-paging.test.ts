// Timeline paging: pages of context newest first, each item exactly once, also when several
// items share a timestamp, and a filter or a bad cursor never breaks it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit({ userName: "Alex" });
const db = await import("../lib/db.ts");

// 23 items: three share one timestamp, so the cursor has to break the tie by id.
for (let i = 0; i < 20; i++) {
  db.pushContext({ ts: `2026-11-${String(i + 1).padStart(2, "0")}T10:00:00.000Z`, kind: i % 2 ? "note" : "meeting", title: `Item ${i}`, source_ref: `ref-${i}` });
}
for (let i = 0; i < 3; i++) db.pushContext({ ts: "2026-11-10T10:00:00.000Z", kind: "note", title: `Same time ${i}`, source_ref: `same-${i}` });

function walk(opts: { kind?: string; q?: string }, size: number) {
  const seen: number[] = [];
  let before: string | undefined;
  for (let guard = 0; guard < 50; guard++) {
    const page = db.listContextPage({ ...opts, before }, size);
    assert.ok(page.items.length <= size);
    seen.push(...page.items.map((i) => i.id));
    if (!page.older) return seen;
    before = page.older;
  }
  assert.fail("paging did not end");
}

test("pages cover every item once, newest first, across a shared timestamp", () => {
  const all = db.listContext({ limit: 1000 });
  assert.equal(all.length, 23);
  for (const size of [1, 2, 5, 7, 23, 50]) {
    assert.deepEqual(walk({}, size), all.map((i) => i.id), `page size ${size}`);
  }
  const ts = all.map((i) => i.ts);
  assert.deepEqual(ts, [...ts].sort().reverse());
});

test("the last page has no older cursor, an exact fit included", () => {
  assert.equal(db.listContextPage({}, 23).older, null);
  assert.equal(db.listContextPage({}, 50).older, null);
  assert.notEqual(db.listContextPage({}, 22).older, null);
});

test("filters page on their own set", () => {
  const notes = db.listContext({ kind: "note", limit: 1000 });
  assert.equal(notes.length, 13);
  assert.deepEqual(walk({ kind: "note" }, 4), notes.map((i) => i.id));
  assert.deepEqual(walk({ q: "Same time" }, 2).length, 3);
});

test("a malformed cursor is ignored, not an error", () => {
  for (const bad of ["", "nonsense", "|", "2026-11-10T10:00:00.000Z|abc", "x|1; DROP TABLE context_items", "a".repeat(500) + "|1"]) {
    assert.doesNotThrow(() => db.listContextPage({ before: bad }, 5));
  }
  assert.equal(db.listContextPage({ before: "nonsense" }, 5).items.length, 5);
  assert.equal(db.listContext({ limit: 1000 }).length, 23);
});
