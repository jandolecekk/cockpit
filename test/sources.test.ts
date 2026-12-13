// Sources: the optional "sources" block of the config and the tools a headless run may call.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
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

test("off can be written as text", () => {
  assert.deepEqual(src.sourceSettings({ calendar: "off", meetings: " None ", chat: "FALSE" }), { calendar: false, meetings: false, chat: false });
  assert.equal(src.sourceSettings({ calendar: "no" }).calendar, false);
  assert.equal(src.sourceSettings({ calendar: "Nextcloud" }).calendar, "Nextcloud", "a name that only starts like one stays a hint");
});

test("headless runs: known tools of every source that is on, then the user's own tools", () => {
  const all = src.headlessTools({ sources: {}, syncTools: [] });
  assert.deepEqual(all, [...src.KNOWN_TOOLS.calendar, ...src.KNOWN_TOOLS.meetings, ...src.KNOWN_TOOLS.chat]);

  const fromConfig = src.headlessTools();
  assert.ok(src.KNOWN_TOOLS.calendar.every((t) => fromConfig.includes(t)));
  assert.ok(!src.KNOWN_TOOLS.meetings.some((t) => fromConfig.includes(t)), "a hint that names another product leaves the defaults out");
  assert.ok(!src.KNOWN_TOOLS.chat.some((t) => fromConfig.includes(t)), "a source that is off allows none of its tools");
  assert.equal(fromConfig.at(-1), "mcp__notes__list_notes");

  assert.deepEqual(src.headlessTools({ sources: { calendar: false, meetings: false, chat: false }, syncTools: [] }), []);
  assert.deepEqual(src.headlessTools({ sources: {}, syncTools: "mcp__a" }), all, "syncTools that is not a list is ignored");
});

test("a hint keeps only the known tools that carry it", () => {
  const [first] = src.KNOWN_TOOLS.meetings;
  // The server part of a known tool's name, as a user would write it: "mcp__claude_ai_Some_Tool__list" → "some tool".
  const product = first.split("__")[1].replace(/^claude_ai_/, "").replace(/_/g, " ").toLowerCase();
  const kept = src.headlessTools({ sources: { meetings: product }, syncTools: [], only: ["meetings"] });
  assert.ok(kept.length > 0 && kept.every((t) => src.hintMatchesTool(product, t)));
  assert.ok(kept.includes(first));
  assert.deepEqual(src.headlessTools({ sources: { meetings: "Some other notetaker" }, syncTools: [], only: ["meetings"] }), []);
  assert.equal(src.hintMatchesTool("My-Notes MCP", "mcp__my_notes_mcp__list"), true);
  assert.equal(src.hintMatchesTool("  ", "mcp__x__y"), false);
});

test("doctor's check: a hinted source with no tool on the headless allow list", () => {
  assert.deepEqual(src.unservedHints({ sources: { meetings: "Acme Notes", chat: false }, syncTools: [] }), [{ source: "meetings", hint: "Acme Notes" }]);
  assert.deepEqual(src.unservedHints({ sources: { meetings: "Acme Notes" }, syncTools: ["mcp__acme_notes__list_meetings"] }), []);
  assert.deepEqual(src.unservedHints({ sources: { meetings: "acme-notes" }, syncTools: ["mcp__acme_notes"] }), []);
  assert.deepEqual(src.unservedHints({ sources: {}, syncTools: [] }), []);
  // The config of this test: "Notes app" for meetings with a tool named "notes" only.
  assert.deepEqual(src.unservedHints(), [{ source: "meetings", hint: "Notes app" }]);
});

test("syncTools takes MCP names and a few built-in tools; flags and anything else are refused", () => {
  const { tools, rejected } = src.checkSyncTools([
    " mcp__a ", "mcp__a", "mcp__my-notes__list_notes", "Read", "", "mcp__srv__get_meeting_notes",
    "--dangerously-skip-permissions", "-p", "Bash(rm -rf:*)", "Bash", "mcp__", "mcp__a b", "two\nlines", 5, "mcp__a;rm",
  ]);
  assert.deepEqual(tools, ["mcp__a", "mcp__my-notes__list_notes", "Read", "mcp__srv__get_meeting_notes"]);
  assert.deepEqual(rejected, ["--dangerously-skip-permissions", "-p", "Bash(rm -rf:*)", "Bash", "mcp__", "mcp__a b", "two\nlines", "5", "mcp__a;rm"]);
  const allowed = src.headlessTools({ sources: { calendar: false, meetings: false, chat: false }, syncTools: ["--dangerously-skip-permissions", "mcp__ok"] });
  assert.deepEqual(allowed, ["mcp__ok"]);
  assert.ok(src.headlessTools({ sources: {}, syncTools: ["-x"] }).every((t) => !t.startsWith("-")));
});

test("a backfill reads meeting notes only", () => {
  assert.deepEqual(src.headlessTools({ sources: {}, syncTools: [], only: src.BACKFILL_SOURCES }), src.KNOWN_TOOLS.meetings);
  assert.deepEqual(src.headlessTools({ sources: { meetings: false }, syncTools: ["mcp__x"], only: src.BACKFILL_SOURCES }), ["mcp__x"]);
});

test("the runners stop with a message when the tool list cannot be worked out", { skip: spawnSync("zsh", ["-c", "true"]).status !== 0 }, () => {
  // A node that always fails, first on PATH; the runner must not go on to start Claude with an empty list.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-bin-"));
  fs.writeFileSync(path.join(bin, "node"), "#!/bin/sh\necho 'boom: cannot load' >&2\nexit 3\n", { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "claude"), "#!/bin/sh\necho CLAUDE-STARTED\n", { mode: 0o755 });
  // A copy of the scripts in a scratch repo, so the lock and the logs stay out of the real one.
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-runner-"));
  fs.mkdirSync(path.join(repo, "scripts"));
  fs.mkdirSync(path.join(repo, "data"));
  for (const f of ["run_sync.sh", "run_backfill.sh"]) {
    fs.copyFileSync(path.join(REPO, "scripts", f), path.join(repo, "scripts", f));
    const r = spawnSync("zsh", [path.join(repo, "scripts", f)], { encoding: "utf8", env: { ...process.env, PATH: `${bin}:/usr/bin:/bin`, HOME: repo } });
    assert.equal(r.status, 1, `${f}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /boom: cannot load/, "the error itself is shown");
    assert.match(r.stderr, /could not work out which connector tools/);
    assert.doesNotMatch(r.stdout + r.stderr, /CLAUDE-STARTED/);
    assert.equal(fs.existsSync(path.join(repo, "data", ".run.lock")), false, "the lock is released");
  }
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
