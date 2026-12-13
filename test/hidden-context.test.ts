// Context hidden by an undone sync stays out of the features that were built beside it:
// the command palette's timeline hits and "From the last meeting".
import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit();
const db = await import("../lib/db.ts");
const prep = await import("../lib/meeting-prep.ts");

for (const name of ["Anna Novak", "Ben Carter"]) db.upsertEntity({ kind: "person", name });
db.pushContext({ kind: "meeting", title: "Design review #11", body: "Older zeppelin notes", people: ["Anna Novak", "Ben Carter"], ts: "2026-11-24T10:00:00Z", source_ref: "notes-11" });
db.pushContext({ kind: "meeting", title: "Design review #12", body: "Newer zeppelin notes", people: ["Anna Novak", "Ben Carter"], ts: "2026-12-01T10:00:00Z", source_ref: "notes-12" });
const [review] = db.setEvents("2999-06-01", [{ start: "10:00", end: "10:30", title: "Design review #13", attendees: ["Anna Novak", "Ben Carter"] }]);
const hide = (ref: string, at: string | null) => db.getDb().prepare("UPDATE context_items SET hidden_at = ? WHERE source_ref = ?").run(at, ref);
const paletteHits = () => db.searchAll("zeppelin").filter((h) => h.type === "context").map((h) => h.title);

test("a hidden item is not a palette hit", () => {
  assert.deepEqual(paletteHits().sort(), ["Design review #11", "Design review #12"]);
  hide("notes-12", "2026-12-02T08:00:00Z");
  assert.deepEqual(paletteHits(), ["Design review #11"]);
});

test("a hidden item is not the last meeting: the one before it is", () => {
  assert.equal(prep.getMeetingPrep(review.id)!.fromLastTime!.previous.title, "Design review #11");
  hide("notes-12", null);
  assert.equal(prep.getMeetingPrep(review.id)!.fromLastTime!.previous.title, "Design review #12");
});

test("the same without the full-text index", () => {
  process.env.COCKPIT_NO_FTS = "1";
  try {
    hide("notes-12", "2026-12-02T08:00:00Z");
    // Plain substring search lists no timeline items in the palette; the Timeline search is the place.
    assert.ok(!paletteHits().includes("Design review #12"));
    assert.deepEqual(db.listContext({ q: "zeppelin" }).map((c) => c.title), ["Design review #11"]);
  } finally {
    delete process.env.COCKPIT_NO_FTS;
  }
});
