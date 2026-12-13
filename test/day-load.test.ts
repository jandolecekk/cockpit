// Day load on Today (lib/day-load.ts): meetings merged, free time in the working day, the hint,
// the line's words, the working day in the config and on the Settings page.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tempCockpit } from "./helpers.ts";

const home = tempCockpit();
const { WORKDAY_DEFAULT, dayLoad, dayLoadLine, meetingBlocks, workdayOf, workdayProblem } = await import("../lib/day-load.ts");
const { isTodayTask } = await import("../lib/today-view.ts");
const { workdayConfig, reloadConfig } = await import("../lib/config.ts");
const { applySettings, parseSettings, settingsValues } = await import("../lib/settings.ts");
const { dictionaryOf } = await import("../lib/i18n.ts");
const { durationLabel } = await import("../lib/ui-format.ts");

type Input = Parameters<typeof dayLoad>[0];
const MONDAY = "2026-12-14";
const SATURDAY = "2026-12-12";
const SUNDAY = "2026-12-13";
const at = (hm: string, date = MONDAY) => ({ date, min: Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)) });
const ev = (start: string | null, end: string | null = null) => ({ start, end });
const load = (over: Partial<Input> = {}) =>
  dayLoad({ date: MONDAY, events: [], tasks: 0, workday: { start: "09:00", end: "17:00" }, now: at("07:00"), ...over });

const en = dictionaryOf("en");
const cs = dictionaryOf("cs");
const words = (d: typeof en) => ({
  meetings: d.dayLoadMeetings,
  free: d.dayLoadFree,
  freeNow: d.dayLoadFreeNow,
  noFree: d.dayLoadNoFree,
  noFreeNow: d.dayLoadNoFreeNow,
  tasks: d.dayLoadTasks,
  tight: d.dayLoadTight,
});
const line = (l: ReturnType<typeof dayLoad>, d = en) => dayLoadLine(l, words(d), durationLabel);

// ---------- meetings ----------

test("overlapping meetings are merged, not counted twice", () => {
  const events = [ev("10:00", "11:00"), ev("10:30", "11:30"), ev("10:45", "11:15")];
  assert.deepEqual(meetingBlocks(events), [{ start: 600, end: 690 }]);
  const l = load({ events });
  assert.equal(l.meetingMin, 90);
  assert.equal(l.meetings, 3);
  assert.equal(l.freeMin, 8 * 60 - 90);
});

test("back-to-back meetings make one block and add up exactly", () => {
  const events = [ev("09:00", "10:00"), ev("10:00", "10:30"), ev("14:00", "15:00")];
  assert.deepEqual(meetingBlocks(events), [
    { start: 540, end: 630 },
    { start: 840, end: 900 },
  ]);
  assert.equal(load({ events }).meetingMin, 150);
});

test("all-day events (no start time) do not count; an event without an end lasts 30 minutes", () => {
  const l = load({ events: [ev(null), ev(null, "17:00"), ev("13:00")] });
  assert.equal(l.meetings, 1);
  assert.equal(l.meetingMin, 30);
  assert.equal(l.freeMin, 450);
  // Only all-day events and nothing to do: no line.
  assert.equal(line(load({ events: [ev(null)] })), null);
});

test("meetings outside the working day count as meetings but take no free time", () => {
  const l = load({ events: [ev("07:30", "08:30"), ev("16:30", "18:00"), ev("19:00", "20:00")] });
  assert.equal(l.meetingMin, 60 + 90 + 60);
  assert.equal(l.freeMin, 8 * 60 - 30);
});

test("a meeting past midnight counts up to midnight", () => {
  const l = load({ events: [ev("23:00", "01:00")] });
  assert.equal(l.meetingMin, 60);
  assert.equal(l.freeMin, 480);
});

// ---------- before, during, after the working day ----------

test("before the working day: the whole day's free time", () => {
  const l = load({ events: [ev("10:00", "12:00")], tasks: 2, now: at("08:00") });
  assert.equal(l.phase, "before");
  assert.equal(l.freeMin, 360);
  assert.equal(l.freeFromNow, false);
  assert.deepEqual(line(l)!.facts, ["2 h in meetings", "6 h free", "2 tasks for today"]);
});

test("during the working day: free time from now, a running meeting only for what is left of it", () => {
  const events = [ev("10:00", "12:00"), ev("14:00", "15:30")];
  const l = load({ events, tasks: 1, now: at("11:00") });
  assert.equal(l.phase, "during");
  assert.equal(l.freeFromNow, true);
  // 11:00–17:00 is 6 h; 12:00 is the end of the running meeting, 1 h 30 min more later on.
  assert.equal(l.freeMin, 360 - 60 - 90);
  assert.equal(l.meetingMin, 210, "the meeting total stays the day's");
  assert.deepEqual(line(l)!.facts, ["3 h 30 min in meetings", "3 h 30 min free from now", "1 task for today"]);
  assert.equal(line(l)!.hint, null);
});

test("at the start minute the day counts as begun; at the end minute it is over", () => {
  assert.equal(load({ now: at("09:00") }).phase, "during");
  assert.equal(load({ now: at("09:00") }).freeMin, 480);
  assert.equal(load({ now: at("17:00") }).phase, "after");
});

test("after the working day: only the meeting total and tasks, no free time and no hint", () => {
  const l = load({ events: [ev("09:00", "17:00")], tasks: 4, now: at("18:30") });
  assert.equal(l.phase, "after");
  assert.equal(l.freeMin, null);
  assert.equal(l.tight, false);
  assert.deepEqual(line(l), { facts: ["8 h in meetings", "4 tasks for today"], hint: null });
});

test("a past day reads as over, a day ahead as not begun", () => {
  assert.equal(load({ now: at("08:00", "2026-12-15") }).phase, "after");
  const ahead = load({ events: [ev("09:00", "10:00")], now: at("20:00", "2026-12-11") });
  assert.equal(ahead.phase, "before");
  assert.equal(ahead.freeMin, 420);
});

test("weekend: no working day, so no free time and no hint", () => {
  for (const date of [SATURDAY, SUNDAY]) {
    const l = load({ date, events: [ev("10:00", "11:00")], tasks: 3, now: at("10:30", date) });
    assert.equal(l.phase, "weekend", date);
    assert.equal(l.freeMin, null);
    assert.equal(l.tight, false);
    assert.deepEqual(line(l)!.facts, ["1 h in meetings", "3 tasks for today"]);
  }
});

// ---------- never negative, the hint, hiding ----------

test("free time is never negative, and a full day says so in words", () => {
  const l = load({ events: [ev("08:00", "18:00"), ev("09:00", "12:00")], now: at("10:00") });
  assert.equal(l.freeMin, 0);
  assert.equal(l.meetingMin, 600);
  assert.deepEqual(line(l)!.facts, ["10 h in meetings", "no free time left"]);
  assert.deepEqual(line(load({ events: [ev("09:00", "17:00")] }))!.facts, ["8 h in meetings", "no free time"]);
  assert.equal(load({ tasks: -3 }).tasks, 0);
});

test("the hint comes under an hour free with tasks for today, and only then", () => {
  const busy = [ev("09:00", "16:15")];
  assert.equal(load({ events: busy, tasks: 2 }).tight, true);
  assert.equal(line(load({ events: busy, tasks: 2 }))!.hint, "Tight day: consider moving something.");
  assert.equal(load({ events: busy, tasks: 0 }).tight, false, "nothing to move");
  assert.equal(load({ events: [ev("09:00", "16:00")], tasks: 2 }).tight, false, "exactly an hour is not tight");
  // It is the whole working day that counts, not the time left: the last hour of an open day is not tight…
  assert.equal(load({ tasks: 1, now: at("16:30") }).tight, false);
  assert.equal(load({ tasks: 1, now: at("16:30") }).freeMin, 30);
  // …and a packed day stays tight while it runs, until it ends.
  assert.equal(load({ events: busy, tasks: 1, now: at("12:00") }).tight, true);
  assert.equal(load({ events: busy, tasks: 1, now: at("17:00") }).tight, false);
});

test("hidden on a day with no meetings and no tasks; parts that are zero are left out", () => {
  assert.equal(line(load()), null);
  assert.equal(line(load({ now: at("12:00") })), null);
  assert.deepEqual(line(load({ tasks: 1 }))!.facts, ["8 h free", "1 task for today"]);
  assert.deepEqual(line(load({ events: [ev("10:00", "10:45")] }))!.facts, ["45 min in meetings", "7 h 15 min free"]);
});

test("Czech words and plural forms", () => {
  const l = load({ events: [ev("10:00", "14:30")], tasks: 6, now: at("08:00") });
  assert.deepEqual(line(l, cs)!.facts, ["4 h 30 min ve schůzkách", "3 h 30 min volna", "6 tasků na dnes"]);
  assert.deepEqual(line(load({ tasks: 1 }), cs)!.facts.at(-1), "1 task na dnes");
  assert.deepEqual(line(load({ tasks: 3 }), cs)!.facts.at(-1), "3 tasky na dnes");
  assert.deepEqual(line(load({ events: [ev("10:00", "11:00")], now: at("12:00") }), cs)!.facts, ["1 h ve schůzkách", "zbývá 5 h volna"]);
  assert.ok(cs.dayLoadTight.length > 0);
});

// ---------- tasks: the Today card's rule ----------

test("tasks for today are the Today card's: in progress, or due today or overdue, reviewed, not waiting", () => {
  const task = (status: string, due: string | null, reviewed = 1) => ({ status, due, reviewed });
  const today = "2026-12-14";
  assert.equal(isTodayTask(task("doing", null), today), true);
  assert.equal(isTodayTask(task("todo", today), today), true);
  assert.equal(isTodayTask(task("todo", "2026-12-01"), today), true, "overdue");
  assert.equal(isTodayTask(task("todo", "2026-12-15"), today), false, "tomorrow");
  assert.equal(isTodayTask(task("todo", null), today), false, "undated");
  assert.equal(isTodayTask(task("waiting", today), today), false);
  assert.equal(isTodayTask(task("todo", today, 0), today), false, "new tasks are triaged first");
  assert.equal(isTodayTask(task("done", today), today), false);
});

// ---------- the working day in the config ----------

test("workday: defaults when missing, a missing half takes its default, HH:MM is padded", () => {
  assert.deepEqual(WORKDAY_DEFAULT, { start: "09:00", end: "17:00" });
  assert.deepEqual(workdayOf(undefined), WORKDAY_DEFAULT);
  assert.deepEqual(workdayOf(null), WORKDAY_DEFAULT);
  assert.deepEqual(workdayOf({}), WORKDAY_DEFAULT);
  assert.deepEqual(workdayOf({ start: "8:30" }), { start: "08:30", end: "17:00" });
  assert.deepEqual(workdayOf({ start: "07:00", end: "15:30" }), { start: "07:00", end: "15:30" });
  assert.equal(workdayProblem(undefined), null);
  assert.equal(workdayProblem({ end: "18:00" }), null);
});

test("workday: an invalid value is reported and the default is used", () => {
  for (const bad of ["09:00-17:00", ["09:00", "17:00"], { start: "9am" }, { start: "25:00" }, { end: 17 }, { start: null }, { start: "17:00", end: "09:00" }, { start: "12:00", end: "12:00" }, { start: "18:00" }]) {
    assert.ok(workdayProblem(bad), JSON.stringify(bad));
    assert.deepEqual(workdayOf(bad), WORKDAY_DEFAULT, JSON.stringify(bad));
  }
  assert.match(workdayProblem({ start: "17:00", end: "09:00" })!, /ends \(09:00\) before it starts \(17:00\)/);
  // dayLoad itself never trusts what it is given.
  assert.deepEqual(load({ workday: { start: "18:00", end: "08:00" } }).workday, WORKDAY_DEFAULT);
});

test("workdayConfig reads the config file: default when missing or invalid, the value when it is usable", () => {
  const write = (cfg: Record<string, unknown>) => {
    fs.writeFileSync(home.cfg, JSON.stringify({ userName: "Test", language: "en", timezone: "UTC", ...cfg }));
    reloadConfig();
  };
  write({});
  assert.deepEqual(workdayConfig(), WORKDAY_DEFAULT);
  write({ workday: { start: "08:00", end: "16:30" } });
  assert.deepEqual(workdayConfig(), { start: "08:00", end: "16:30" });
  write({ workday: { start: "16:30", end: "08:00" } });
  assert.deepEqual(workdayConfig(), WORKDAY_DEFAULT);
  write({ workday: "nine to five" });
  assert.deepEqual(workdayConfig(), WORKDAY_DEFAULT);
});

// ---------- the Settings page ----------

test("settings: workday is checked (HH:MM, end after start) and padded", () => {
  const ok = parseSettings({ workday: { start: "8:00", end: "16:30" } });
  assert.deepEqual(ok, { ok: true, patch: { set: { workday: { start: "08:00", end: "16:30" } }, unset: [] } });
  assert.deepEqual(parseSettings({ workday: { start: "17:00", end: "09:00" } }), { ok: false, error: "badWorkday", field: "workday" });
  assert.deepEqual(parseSettings({ workday: { start: "10:00", end: "10:00" } }), { ok: false, error: "badWorkday", field: "workday" });
  assert.deepEqual(parseSettings({ workday: { start: "9", end: "17:00" } }), { ok: false, error: "badTime", field: "workday" });
  assert.deepEqual(parseSettings({ workday: { start: "09:00" } }), { ok: false, error: "badTime", field: "workday" });
  assert.deepEqual(parseSettings({ workday: "09:00-17:00" }), { ok: false, error: "badInput", field: "workday" });
  assert.deepEqual(parseSettings({ workday: null }), { ok: false, error: "badInput", field: "workday" });
});

test("settings: the default working day is not written into a file that lacks it; another one is", () => {
  const def = parseSettings({ workday: { start: "09:00", end: "17:00" } });
  assert.ok(def.ok);
  assert.equal(applySettings({ userName: "Alex" }, def.patch), null);
  const early = parseSettings({ workday: { start: "07:30", end: "15:30" } });
  assert.ok(early.ok);
  assert.deepEqual(applySettings({ userName: "Alex" }, early.patch), { userName: "Alex", workday: { start: "07:30", end: "15:30" } });
  // Back to the default in a file that has the key: written as such, the key stays.
  assert.deepEqual(applySettings({ workday: { start: "07:30", end: "15:30" } }, def.patch), { workday: { start: "09:00", end: "17:00" } });
});

test("settings: the form shows the working day, or the default for an unusable one, and accepts it back", () => {
  assert.deepEqual(settingsValues({}).workday, WORKDAY_DEFAULT);
  assert.deepEqual(settingsValues({ workday: { start: "8:00", end: "16:00" } }).workday, { start: "08:00", end: "16:00" });
  assert.deepEqual(settingsValues({ workday: { start: "16:00", end: "08:00" } }).workday, WORKDAY_DEFAULT);
  assert.ok(parseSettings(settingsValues({ workday: { start: "8:00", end: "16:00" } })).ok);
});
