// Where the time went: work blocks from typed prompts, the day's shares, the stored week and the transcripts.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tempCockpit } from "./helpers.ts";

const { dir } = tempCockpit({ userName: "Alex Doe", userEmails: ["alex@example.com"], exclude: ["private-stuff"] });
const projectsRoot = path.join(dir, "projects");
const { blocksFromPrompts, buildDays, localSpans, shareMinutes, summarize, MEETINGS } = await import("../lib/worktime.ts");
const db = await import("../lib/db.ts");
const store = { ...(await import("../lib/worktime-store.ts")), ...(await import("../lib/worktime-read.ts")) };
const { readPromptTimes } = await import("../lib/sessions.ts");

const utc = (hm: string, date = "2026-03-02") => `${date}T${hm}:00.000Z`;
const toLocalUtc = (ms: number) => {
  const iso = new Date(ms).toISOString();
  return { date: iso.slice(0, 10), min: Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16)) };
};

test("prompts at most 20 minutes apart make one block, ending 5 minutes after the last", () => {
  const b = blocksFromPrompts([utc("09:00"), utc("09:15"), utc("09:30"), utc("10:10"), utc("10:12")]);
  assert.deepEqual(b, [
    { start: utc("09:00"), end: utc("09:35"), prompts: 3 },
    { start: utc("10:10"), end: utc("10:17"), prompts: 2 },
  ]);
});

test("a lone prompt is a 5-minute block; order and bad times do not matter", () => {
  assert.deepEqual(blocksFromPrompts(["nonsense", utc("14:00")]), [{ start: utc("14:00"), end: utc("14:05"), prompts: 1 }]);
  assert.deepEqual(blocksFromPrompts([utc("09:10"), utc("09:00")]), [{ start: utc("09:00"), end: utc("09:15"), prompts: 2 }]);
  assert.deepEqual(blocksFromPrompts([]), []);
});

test("exactly 20 minutes apart still joins; 21 does not", () => {
  assert.equal(blocksFromPrompts([utc("09:00"), utc("09:20")]).length, 1);
  assert.equal(blocksFromPrompts([utc("09:00"), utc("09:21")]).length, 2);
});

test("a block over midnight is cut there; one longer than a day is left out", () => {
  const s = localSpans({ start: utc("23:30"), end: utc("00:20", "2026-03-03") }, "web", toLocalUtc);
  assert.deepEqual(s, [
    { date: "2026-03-02", span: { label: "web", start: 23 * 60 + 30, end: 1440 } },
    { date: "2026-03-03", span: { label: "web", start: 0, end: 20 } },
  ]);
  assert.deepEqual(localSpans({ start: utc("09:00"), end: utc("09:30", "2026-03-04") }, "web", toLocalUtc), []);
});

test("overlapping time is shared equally, so the parts add up to the total", () => {
  const { minutes, total } = shareMinutes([
    { label: "web", start: 600, end: 660 }, // 10:00–11:00
    { label: "api", start: 630, end: 690 }, // 10:30–11:30
    { label: "web", start: 640, end: 650 }, // a second web session at once counts once
  ]);
  assert.equal(total, 90);
  assert.deepEqual(minutes, { web: 45, api: 45 });
});

test("a week adds up days, meetings and the time axis", () => {
  const days = buildDays(
    ["2026-03-02", "2026-03-03"],
    [{ project: "web", start: utc("09:00"), end: utc("10:00") }, { project: "api", start: utc("13:00", "2026-03-03"), end: utc("15:00", "2026-03-03") }],
    [{ date: "2026-03-02", start: 9 * 60 + 30, end: 10 * 60 + 30, title: "Standup" }],
    toLocalUtc,
  );
  const w = summarize(days);
  assert.equal(w.total, 90 + 120);
  assert.equal(w.meetings, 45); // 9:30–10:00 shared with web, 10:00–10:30 alone
  assert.equal(w.work, 165);
  assert.deepEqual(w.labels, [
    { label: "api", minutes: 120 },
    { label: MEETINGS, minutes: 45 }, // a tie: by label
    { label: "web", minutes: 45 },
  ]);
  assert.deepEqual(w.range, { start: 540, end: 900 });
  assert.equal(summarize(buildDays(["2026-03-09"], [], [], toLocalUtc)).range, null);
});

// A transcript as Claude Code writes it: user prompts, tool results, Claude's answers.
function transcript(name: string, cwd: string, prompts: string[], first = "Fix the pricing page"): string {
  const folder = path.join(dir, "claude", "projects", "-x");
  fs.mkdirSync(folder, { recursive: true });
  const lines = prompts.flatMap((ts, i) => [
    JSON.stringify({ type: "user", cwd, timestamp: ts, message: { role: "user", content: i === 0 ? first : `step ${i}` } }),
    JSON.stringify({ type: "user", cwd, timestamp: ts, message: { role: "user", content: [{ type: "tool_result", content: "ok" }] } }),
    JSON.stringify({ type: "assistant", cwd, timestamp: ts, message: { role: "assistant", content: [{ type: "text", text: "Done." }] } }),
  ]);
  const file = path.join(folder, `${name}.jsonl`);
  fs.writeFileSync(file, lines.join("\n") + "\n{partial");
  return file;
}

test("a transcript gives its folder, first prompt and the times of typed prompts only", async () => {
  const file = transcript("s-read", path.join(projectsRoot, "web"), [utc("09:00"), utc("09:10")]);
  const r = await readPromptTimes(file);
  assert.equal(r.cwd, path.join(projectsRoot, "web"));
  assert.equal(r.first, "Fix the pricing page");
  assert.deepEqual(r.times, [utc("09:00"), utc("09:10")]);
  assert.deepEqual(await readPromptTimes(path.join(dir, "missing.jsonl")), { cwd: null, first: null, times: [] });
});

test("recording a transcript replaces its blocks, so a rerun never doubles them", async () => {
  const file = transcript("s-web", path.join(projectsRoot, "web", "src"), [utc("09:00"), utc("09:10"), utc("11:00")]);
  assert.deepEqual(await store.recordTranscript(file), { session: "s-web", project: "web", blocks: 2 });
  assert.deepEqual(await store.recordTranscript(file), { session: "s-web", project: "web", blocks: 2 });
  const rows = db.listWorkBlocks({ from: utc("00:00"), to: utc("23:59") }).filter((r) => r.session_id === "s-web");
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => [r.start, r.end, r.prompts]), [[utc("09:00"), utc("09:15"), 2], [utc("11:00"), utc("11:05"), 1]]);
});

test("excluded folders and cockpit's own runs are not counted", async () => {
  const hidden = transcript("s-private", path.join(projectsRoot, "private-stuff"), [utc("12:00")]);
  assert.deepEqual(await store.recordTranscript(hidden), { session: "s-private", skipped: "excluded" });
  const sync = transcript("s-sync", path.join(projectsRoot, "cockpit"), [utc("07:00")], "/sync");
  assert.deepEqual(await store.recordTranscript(sync), { session: "s-sync", skipped: "cockpit-run" });
  assert.equal(db.listWorkBlocks({ from: utc("00:00"), to: utc("23:59") }).filter((r) => r.session_id !== "s-web").length, 0);
});

test("recordTranscripts reads the transcripts folder (CLAUDE_CONFIG_DIR)", async () => {
  process.env.CLAUDE_CONFIG_DIR = path.join(dir, "claude");
  assert.equal(store.transcriptsDir(), path.join(dir, "claude", "projects"));
  const results = await store.recordTranscripts(new Date(0));
  assert.ok(results.some((r) => r.session === "s-web" && "blocks" in r));
  assert.deepEqual(await store.recordTranscripts(new Date(0), path.join(dir, "nowhere")), []);
});

test("the stored week counts meetings with others only, not the user's own calendar blocks", () => {
  db.setEvents("2026-03-02", [
    { start: "09:30", end: "10:00", title: "Standup", attendees: ["Ben Carter"] },
    { start: "13:00", end: "14:00", title: "Focus", attendees: [] },
    { start: "15:00", end: "15:30", title: "Just me", attendees: ["Alex Doe <alex@example.com>"] },
  ]);
  const w = store.weekTime("2026-03-02");
  assert.equal(w.meetings, 30); // the standup; Focus has nobody and "Just me" is only the user
  assert.equal(store.weekTime("2026-03-02", { project: "web" }).meetings, 0);
});
