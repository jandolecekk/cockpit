// Sources: the optional "sources" block of the config and the tools a headless run may call.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { REPO, tempCockpit } from "./helpers.ts";

tempCockpit({ sources: { meetings: "Notes app", chat: false }, syncTools: ["mcp__notes__list_notes"] });
const src = await import("../lib/sources.ts");

test("a source is a hint, off, or automatic; anything else counts as automatic", () => {
  assert.deepEqual(src.sourceSettings({ calendar: "  Work calendar ", meetings: false, chat: "" }), {
    calendar: "Work calendar",
    meetings: false,
    chat: undefined,
  });
  for (const odd of [null, "calendar", 7, [], { calendar: true, meetings: 3, other: "x" }])
    assert.deepEqual(src.sourceSettings(odd), { calendar: undefined, meetings: undefined, chat: undefined });
});

test("the config file's sources are read by default", () => {
  assert.deepEqual(src.sourceSettings(), { calendar: undefined, meetings: "Notes app", chat: false });
  assert.deepEqual(src.describeSources(), ["calendar: any connected tool", 'meetings: "Notes app"', "chat: off"]);
});

test("headless runs: known tools of every source that is on, then the user's own tools", () => {
  const all = src.headlessTools({ sources: {}, syncTools: [] });
  assert.deepEqual(all, [...src.KNOWN_TOOLS.calendar, ...src.KNOWN_TOOLS.meetings, ...src.KNOWN_TOOLS.chat]);

  const fromConfig = src.headlessTools();
  assert.ok(src.KNOWN_TOOLS.calendar.every((t) => fromConfig.includes(t)));
  assert.ok(src.KNOWN_TOOLS.meetings.every((t) => fromConfig.includes(t)), "a hint does not remove the known tools");
  assert.ok(!src.KNOWN_TOOLS.chat.some((t) => fromConfig.includes(t)), "a source that is off allows none of its tools");
  assert.equal(fromConfig.at(-1), "mcp__notes__list_notes");

  assert.deepEqual(src.headlessTools({ sources: { calendar: false, meetings: false, chat: false }, syncTools: [] }), []);
  // The user's own tools stay even when every source is off, without duplicates or broken entries.
  assert.deepEqual(
    src.headlessTools({ sources: { calendar: false, meetings: false, chat: false }, syncTools: [" mcp__a ", "mcp__a", "", 5, "two\nlines"] }),
    ["mcp__a"],
  );
  assert.deepEqual(src.headlessTools({ sources: {}, syncTools: "mcp__a" }), all, "syncTools that is not a list is ignored");
});

test("a backfill reads meeting notes only", () => {
  assert.deepEqual(src.headlessTools({ sources: {}, syncTools: [], only: src.BACKFILL_SOURCES }), src.KNOWN_TOOLS.meetings);
  assert.deepEqual(src.headlessTools({ sources: { meetings: false }, syncTools: ["mcp__x"], only: src.BACKFILL_SOURCES }), ["mcp__x"]);
});

test("no connector is hard-wired outside lib/sources.ts: the runners and the skills name none as the only way", () => {
  const read = (f: string) => fs.readFileSync(path.join(REPO, f), "utf8");
  for (const f of ["scripts/run_sync.sh", "scripts/run_backfill.sh"]) {
    assert.doesNotMatch(read(f), /mcp__(?!cockpit\b)/, `${f} takes its connector tools from lib/sources.ts`);
    assert.match(read(f), /headlessTools/);
  }
  // Every source has at least one known tool, and each is a read (list, get, search, read).
  for (const key of src.SOURCE_KEYS) {
    assert.ok(src.KNOWN_TOOLS[key].length > 0, key);
    for (const tool of src.KNOWN_TOOLS[key]) assert.match(tool, /__(?:\w+_)?(list|get|search|read)_/, tool);
  }
});
