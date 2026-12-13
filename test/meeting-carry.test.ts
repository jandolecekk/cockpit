// "From the last meeting": finding the previous occurrence (pure) and the lists built from a temporary cockpit.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tempCockpit } from "./helpers.ts";

const { cfg: cfgFile } = tempCockpit({ userName: "Alex" });
const db = await import("../lib/db.ts");
const prep = await import("../lib/meeting-prep.ts");
const carry = await import("../lib/meeting-carry.ts");
const { reloadConfig } = await import("../lib/config.ts");
const setConfig = (c: Record<string, unknown>) => {
  fs.writeFileSync(cfgFile, JSON.stringify({ userName: "Alex", language: "en", timezone: "UTC", ...c }));
  reloadConfig();
};

// ---------- pure: titles ----------

test("titleKey: case, spacing, accents, bracketed notes, dates and numbering do not change what a meeting is called", () => {
  const same = ["Design review", "  design   REVIEW ", "Design review (weekly)", "Design review #12", "Design Review - 2026-12-01", "Design review 1.12.", "Weekly design review", "Design review [recurring]", "Design review, week 49", "Design review 3 Dec"];
  for (const title of same) assert.equal(carry.titleKey(title), "design review", title);
  assert.equal(carry.titleKey("Porada týmu (týdenní)"), "porada tymu");
  for (const title of ["1:1", "1-1", "1 on 1", "1:1 (weekly)"]) assert.equal(carry.titleKey(title), "oneonone", title);
  assert.notEqual(carry.titleKey("Design review"), carry.titleKey("Design sync"));
  assert.notEqual(carry.titleKey("Q4 planning"), carry.titleKey("Q4 retro"));
  assert.equal(carry.titleKey("Design review (week 49)"), "design review");
  assert.equal(carry.titleKey("Design review, December 3rd 2026"), "design review");
});

test("titleKey keeps the words that tell meetings apart: bracketed names, numbers inside a title, a month that is a word", () => {
  const differ = [
    ["Demo prep (Acme)", "Demo prep (Globex)"],
    ["Demo prep (Acme)", "Demo prep"],
    ["Phase 1 kickoff", "Phase 2 kickoff"],
    ["Phase 1", "Phase 2"],
    ["Design review 12", "Design review 13"],
    ["Release 5.1 review", "Release 6.0 review"],
    ["Release 5.1", "Release 6.0"],
    ["May launch", "Launch"],
    ["March planning", "Planning"],
    ["Friday demo", "Demo"],
  ];
  for (const [a, b] of differ) assert.notEqual(carry.titleKey(a), carry.titleKey(b), `${a} / ${b}`);
  assert.equal(carry.titleKey("Demo prep (Acme) #3"), carry.titleKey("Demo prep (Acme) #4"));
  assert.equal(carry.titleKey("Demo prep (Acme, weekly)"), "demo prep acme");
});

test("isGenericKey: titles that name no particular meeting", () => {
  for (const title of ["Sync", "1:1", "Weekly", "Catch-up", "Quick call", "Team meeting", "Check-in #4", ""]) assert.equal(carry.isGenericKey(carry.titleKey(title)), true, title);
  for (const title of ["Design review", "Hiring sync", "Pricing", "Anna / Alex"]) assert.equal(carry.isGenericKey(carry.titleKey(title)), false, title);
});

// ---------- pure: matching ----------

type Occ = { date: string; start: string | null; end: string | null };
const ev = (title: string, people: number[], o: { unknown?: number; series?: Occ[]; minOthers?: number; others?: number } = {}) => ({
  key: carry.titleKey(title),
  people: new Set(people),
  unknown: o.unknown ?? 0,
  series: o.series ?? [],
  minOthers: o.minOthers,
  others: o.others,
});
const it = (title: string, people: number[], date = "2026-12-01", hm = "10:00") => ({ key: carry.titleKey(title), people, date, hm });

test("matchOccurrence: the same title needs half of the same people; a generic title nearly all of them", () => {
  assert.equal(carry.matchOccurrence(ev("Design review #13", [1, 2]), it("Design review #12", [1, 2])), "title");
  assert.equal(carry.matchOccurrence(ev("Design review", [1, 2, 3]), it("Design review", [1, 2])), "title", "one person missed it");
  assert.equal(carry.matchOccurrence(ev("Design review", [1, 2]), it("Design review", [3, 4])), null, "other people, same title");
  assert.equal(carry.matchOccurrence(ev("Design review", [1, 2, 3, 4]), it("Design review", [1, 5, 6, 7])), null, "one shared person is not enough");
  assert.equal(carry.matchOccurrence(ev("Design review", [1], { unknown: 2 }), it("Design review", [1])), null, "attendees the cockpit does not know count against");
  // Generic titles.
  assert.equal(carry.matchOccurrence(ev("Sync", [1]), it("Sync", [1])), "title");
  assert.equal(carry.matchOccurrence(ev("Sync", [1, 2]), it("Sync", [1, 2, 3])), null, "a generic title with a different group");
  assert.equal(carry.matchOccurrence(ev("Sync", [1, 2, 3, 4, 5]), it("Sync", [1, 2, 3, 4])), "title", "4 of 5");
  assert.equal(carry.matchOccurrence(ev("1:1", [1]), it("1:1", [2])), null);
  assert.equal(carry.matchOccurrence(ev("Sync", [1]), it("Sync", [])), null, "notes without people never match");
});

test("matchOccurrence: the same people alone count only when the titles do not say otherwise", () => {
  assert.equal(carry.matchOccurrence(ev("1:1", [1]), it("Catch-up", [1])), "people", "both generic");
  assert.equal(carry.matchOccurrence(ev("1:1", [1]), it("Design review", [1])), null, "one person and a named meeting");
  assert.equal(carry.matchOccurrence(ev("Hiring debrief", [1, 2]), it("Catch-up", [1, 2])), "people");
  assert.equal(carry.matchOccurrence(ev("Budget review", [1]), it("Hiring plan", [1])), null, "two real names are two meetings");
  assert.equal(carry.matchOccurrence(ev("Sync", [1, 2]), it("Budget review", [1, 2, 3])), null, "not exactly the same people");
});

test("matchOccurrence: a series id counts for the notes of its earlier events only: that day, and the same title or the same time", () => {
  const e = ev("Sync", [1, 2, 3], { series: [{ date: "2026-12-01", start: "10:00", end: "10:30" }] });
  assert.equal(carry.matchOccurrence(e, it("Team sync notes", [1, 2], "2026-12-01", "10:02")), "series", "held at the event's time");
  assert.equal(carry.matchOccurrence(e, it("Team sync notes", [1, 2], "2026-12-01", "10:40")), "series", "within the margin after its end");
  assert.equal(carry.matchOccurrence(e, it("Team sync notes", [1, 2], "2026-11-30", "10:02")), null, "another day");
  assert.equal(carry.matchOccurrence(e, it("Budget review", [4], "2026-12-01", "10:00")), null, "nobody in common");
  assert.equal(carry.matchOccurrence(e, it("Budget review", [1, 7, 8, 9], "2026-12-01", "10:00")), null, "mostly other people");
  // Another meeting held later that day is not an occurrence of the series.
  const budget = ev("Budget review", [1, 2], { series: [{ date: "2026-12-01", start: "10:00", end: "11:00" }] });
  assert.equal(carry.matchOccurrence(budget, it("Hiring chat", [1], "2026-12-01", "15:00")), null);
  assert.equal(carry.matchOccurrence(budget, it("Hiring chat", [1, 2], "2026-12-01", "15:00")), null);
  assert.equal(carry.matchOccurrence(budget, it("Budget review", [1, 2], "2026-12-01", "15:00")), "series", "the same title, written up later in the day");
  // An earlier event without a time: only the title can tie the notes to it.
  const noTime = ev("Budget review", [1, 2], { series: [{ date: "2026-12-01", start: null, end: null }] });
  assert.equal(carry.matchOccurrence(noTime, it("Catch-up", [1, 2], "2026-12-01", "10:00")), "people", "not by the series");
});

test("matchOccurrence: the same people alone need a group; the user's own entry does not count, and an unknown user needs one more", () => {
  assert.equal(carry.matchOccurrence(ev("Hiring debrief", [1, 2]), it("Catch-up", [1, 2])), "people");
  assert.equal(carry.matchOccurrence(ev("Hiring debrief", [1, 2], { others: 1 }), it("Catch-up", [1, 2])), null, "one of the two is the user");
  assert.equal(carry.matchOccurrence(ev("Hiring debrief", [1, 2], { minOthers: 3 }), it("Catch-up", [1, 2])), null, "the user cannot be told from the others");
  assert.equal(carry.matchOccurrence(ev("Hiring debrief", [1, 2, 3], { minOthers: 3 }), it("Catch-up", [1, 2, 3])), "people");
});

const cand = (id: number, title: string, people: number[], ts: string, ref: string | null = `m-${id}`) => ({ id, ts, title, project: null, source_ref: ref, url: null, people, date: ts.slice(0, 10), hm: ts.slice(11, 16) });

test("previousOccurrences: earlier ones only, the strongest ground wins, newest first, four at most", () => {
  const event = { ...ev("Design review", [1, 2]), date: "2026-12-10", start: "10:00" };
  const found = carry.previousOccurrences(event, [
    cand(1, "Design review", [1, 2], "2026-11-19T10:00:00Z"),
    cand(2, "Design review (weekly)", [1, 2], "2026-11-26T10:00:00Z"),
    cand(3, "Design review", [1, 2], "2026-12-03T10:00:00Z"),
    cand(4, "Catch-up", [1, 2], "2026-12-08T10:00:00Z"), // same people, more recent, weaker ground
    cand(5, "Design review", [1, 2], "2026-12-10T10:00:00Z"), // this very occurrence
    cand(6, "Design review", [1, 2], "2026-12-17T10:00:00Z"), // later
    cand(7, "Design review", [1, 2], "2026-11-12T10:00:00Z"),
    cand(8, "Design review", [1, 2], "2026-11-05T10:00:00Z"),
  ])!;
  assert.equal(found.match, "title");
  assert.deepEqual(found.items.map((c) => c.id), [3, 2, 1, 7]);
  assert.equal(carry.previousOccurrences(event, [cand(4, "Catch-up", [1, 2], "2026-12-08T10:00:00Z")])!.match, "people");
  assert.equal(carry.previousOccurrences(event, [cand(9, "Budget review", [1, 2], "2026-12-08T10:00:00Z")]), null);
  assert.equal(carry.previousOccurrences(event, []), null);
  // The same day counts when it was earlier in the day.
  assert.deepEqual(carry.previousOccurrences(event, [cand(10, "Design review", [1, 2], "2026-12-10T08:00:00Z")])!.items.map((c) => c.id), [10]);
});

test("assembleCarry: you owe, they owe, done since; dropped and unrelated tasks are left out", () => {
  const task = (id: number, o: Record<string, unknown>) => ({ id, title: `Task ${id}`, notes: null, project: null, status: "todo", priority: 2, due: null, waiting_on: null, source: null, source_ref: "m-3", created_by: "claude", reviewed: 1, created_at: "", updated_at: "", done_at: null, ...o }) as never;
  const found = { match: "title" as const, items: [cand(3, "Design review", [1, 2], "2026-12-03T10:00:00Z"), cand(2, "Design review", [1, 2], "2026-11-26T10:00:00Z")] };
  const out = carry.assembleCarry(found, [
    task(1, { due: "2026-12-20" }),
    task(2, { status: "doing", due: "2026-12-12" }),
    task(3, { status: "waiting", waiting_on: "Anna Novak" }),
    task(4, { status: "done", done_at: "2026-12-05T09:00:00Z" }),
    task(5, { status: "dropped" }),
    task(6, { source_ref: "other" }),
    task(7, { source_ref: null }),
    task(8, { source_ref: "m-2" }), // still open from the occurrence before
    task(9, { source_ref: "m-2", status: "done", done_at: "2026-11-27T09:00:00Z" }), // done before the last one: not "since"
    task(10, { source_ref: "m-3#2" }), // one action item of the notes
    task(11, { status: "done", done_at: "2026-12-02T09:00:00Z" }), // marked done before the meeting was held
  ]);
  assert.deepEqual(out.youOwe.map((t) => t.id), [2, 1, 8, 10]);
  assert.deepEqual(out.theyOwe.map((t) => t.id), [3]);
  assert.deepEqual(out.doneSince.map((t) => t.id), [4]);
  assert.deepEqual(out.counts, { youOwe: 4, theyOwe: 1, doneSince: 1 });
  assert.deepEqual([out.previous.id, out.previous.date, out.previous.url], [3, "2026-12-03", null]);
  // Every line says which notes it came from.
  assert.deepEqual(out.youOwe.map((t) => t.from), [{ id: 3, date: "2026-12-03" }, { id: 3, date: "2026-12-03" }, { id: 2, date: "2026-11-26" }, { id: 3, date: "2026-12-03" }]);
  // The lists are capped; the counts are not.
  const many = carry.assembleCarry(found, Array.from({ length: 8 }, (_, i) => task(100 + i, {})));
  assert.equal(many.youOwe.length, 5);
  assert.equal(many.counts.youOwe, 8);
  assert.equal(carry.hasCarryTasks(many), true);
  assert.equal(carry.hasCarryTasks(carry.assembleCarry(found, [])), false);
  assert.equal(carry.hasCarryTasks(null), false);
});

// ---------- from a temporary cockpit ----------

db.upsertProject({ slug: "website", name: "Website" });
for (const name of ["Anna Novak", "Ben Carter", "Chloe Martin"]) db.upsertEntity({ kind: "person", name });
db.pushContext({ kind: "meeting", title: "Design review #11", people: ["Anna Novak", "Ben Carter"], ts: "2026-11-24T10:00:00Z", source_ref: "notes-11" });
db.pushContext({ kind: "meeting", title: "Design review #12", body: "- New nav agreed", people: ["Anna Novak", "Ben Carter"], project: "website", ts: "2026-12-01T10:00:00Z", source_ref: "notes-12", url: "https://notes.example.com/m/12" });
// The same title with other people, and another meeting with the same people: neither is "the last one".
db.pushContext({ kind: "meeting", title: "Design review", people: ["Chloe Martin"], ts: "2026-12-02T10:00:00Z", source_ref: "notes-other-team" });
db.pushContext({ kind: "meeting", title: "Budget planning", people: ["Anna Novak", "Ben Carter"], ts: "2026-12-03T10:00:00Z", source_ref: "notes-budget" });
// A chat thread with them is not a meeting.
db.pushContext({ kind: "slack", title: "Design review", people: ["Anna Novak", "Ben Carter"], ts: "2026-12-04T10:00:00Z", source_ref: "chat-1" });

const mk = (title: string, o: Record<string, unknown> = {}) => db.createTask({ title, source: "meeting", source_ref: "notes-12", created_by: "claude", allow_similar: true, ...o }).task;
const owe = mk("Send the nav spec", { project: "website", due: "2026-12-20" });
const older = mk("Collect the icon requests", { source_ref: "notes-11" });
const theirs = mk("Icons as SVG", { status: "waiting", waiting_on: "Anna Novak" });
const finished = mk("Book the usability room");
db.updateTask(finished.id, { status: "done" });
const dropped = mk("Rename the tokens");
db.updateTask(dropped.id, { status: "dropped" });
const budget = mk("Send the budget sheet", { source_ref: "notes-budget" });
const unrelated = db.createTask({ title: "Water the plants", created_by: "me" }).task;

const DAY = "2999-06-01";
const [review, oneOnOne, strangers, otherTeam] = db.setEvents(DAY, [
  { start: "10:00", end: "10:30", title: "Design review #13", attendees: ["Anna Novak", "Ben Carter", "Alex"] },
  { start: "11:00", end: "11:30", title: "1:1", attendees: ["Chloe Martin"] },
  { start: "12:00", end: "12:30", title: "Design review", attendees: ["Someone New"] },
  { start: "13:00", end: "13:30", title: "Budget planning", attendees: ["Chloe Martin"] },
]);

test("the previous occurrence and its tasks: still open on both sides, done since, with the link to the notes", () => {
  const f = prep.getMeetingPrep(review.id)!.fromLastTime!;
  assert.equal(f.match, "title");
  assert.deepEqual([f.previous.title, f.previous.date, f.previous.url, f.previous.source_ref], ["Design review #12", "2026-12-01", "https://notes.example.com/m/12", "notes-12"]);
  assert.deepEqual(f.youOwe.map((t) => t.id), [owe.id, older.id]);
  assert.deepEqual(f.theyOwe.map((t) => [t.id, t.waiting_on]), [[theirs.id, "Anna Novak"]]);
  assert.deepEqual(f.doneSince.map((t) => t.id), [finished.id]);
  assert.deepEqual(f.counts, { youOwe: 2, theyOwe: 1, doneSince: 1 });
  const all = [...f.youOwe, ...f.theyOwe, ...f.doneSince].map((t) => t.id);
  for (const t of [dropped, budget, unrelated]) assert.ok(!all.includes(t.id), t.title);
  assert.equal(f.youOwe[1].from.date, "2026-11-24", "an older occurrence's open task names its own notes");
});

test("no previous occurrence: a generic title with other people, unknown attendees, the same title in another team", () => {
  // Chloe's only earlier meetings are "Design review" (a real name, not this 1:1's)…
  assert.equal(prep.getMeetingPrep(oneOnOne.id)!.fromLastTime, null);
  assert.equal(prep.getMeetingPrep(strangers.id)!.fromLastTime, null);
  // …and "Budget planning" was held with other people.
  assert.equal(prep.getMeetingPrep(otherTeam.id)!.fromLastTime, null);
});

test("a previous occurrence without tasks gives the notes only, and empty lists", () => {
  db.pushContext({ kind: "meeting", title: "1:1", people: ["Chloe Martin"], ts: "2026-12-05T09:00:00Z", source_ref: "notes-1on1", url: "https://notes.example.com/m/1on1" });
  const f = prep.getMeetingPrep(oneOnOne.id)!.fromLastTime!;
  assert.deepEqual([f.previous.source_ref, f.previous.url, f.match], ["notes-1on1", "https://notes.example.com/m/1on1", "title"]);
  assert.deepEqual([f.youOwe, f.theyOwe, f.doneSince], [[], [], []]);
  assert.equal(carry.hasCarryTasks(f), false);
});

test("a series id on the event finds the notes held on its earlier days, whatever they are called", () => {
  db.setEvents("2026-12-07", [{ start: "15:00", title: "Sync", attendees: ["Ben Carter", "Chloe Martin"], source_ref: "series-42" }]);
  db.pushContext({ kind: "meeting", title: "Launch readiness notes", people: ["Ben Carter", "Chloe Martin"], ts: "2026-12-07T15:00:00Z", source_ref: "notes-launch" });
  db.pushContext({ kind: "meeting", title: "Sync", people: ["Ben Carter", "Chloe Martin"], ts: "2026-12-08T15:00:00Z", source_ref: "notes-adhoc" });
  const t = mk("Write the launch checklist", { source_ref: "notes-launch" });
  const [withSeries] = db.setEvents("2999-06-02", [{ start: "15:00", title: "Sync", attendees: ["Ben Carter", "Chloe Martin"], source_ref: "series-42" }]);
  const f = prep.getMeetingPrep(withSeries.id)!.fromLastTime!;
  assert.deepEqual([f.match, f.previous.source_ref], ["series", "notes-launch"]);
  assert.deepEqual(f.youOwe.map((x) => x.id), [t.id]);
  // Without the id, the later meeting with the same title and people is the previous one.
  const [plainEvent] = db.setEvents("2999-06-02", [{ start: "15:00", title: "Sync", attendees: ["Ben Carter", "Chloe Martin"] }]);
  assert.deepEqual(prep.getMeetingPrep(plainEvent.id)!.fromLastTime!.previous.source_ref, "notes-adhoc");
  db.setEvents("2999-06-02", []);
});

test("a series: another meeting on the day of an earlier occurrence is not the previous one", () => {
  db.setEvents("2026-12-14", [{ start: "10:00", end: "11:00", title: "Budget review", attendees: ["Anna Novak", "Ben Carter"], source_ref: "series-budget" }]);
  db.pushContext({ kind: "meeting", title: "Budget review", people: ["Anna Novak", "Ben Carter"], ts: "2026-12-14T10:00:00Z", source_ref: "notes-budget-review" });
  db.pushContext({ kind: "meeting", title: "Hiring chat", people: ["Anna Novak"], ts: "2026-12-14T15:00:00Z", source_ref: "notes-hiring-chat" });
  const [next] = db.setEvents("2999-06-04", [{ start: "10:00", end: "11:00", title: "Budget review", attendees: ["Anna Novak", "Ben Carter"], source_ref: "series-budget" }]);
  const f = prep.getMeetingPrep(next.id)!.fromLastTime!;
  assert.deepEqual([f.match, f.previous.source_ref], ["series", "notes-budget-review"]);
  db.setEvents("2999-06-04", []);
});

test("a reference shared by events with different titles (a meeting link) is not a series", () => {
  const link = "https://meet.example.com/room/alex";
  db.setEvents("2026-12-15", [
    { start: "09:00", end: "09:30", title: "Vendor intro", attendees: ["Ben Carter", "Chloe Martin"], source_ref: link },
    { start: "14:00", end: "14:30", title: "Offsite planning", attendees: ["Ben Carter", "Chloe Martin"], source_ref: link },
  ]);
  db.pushContext({ kind: "meeting", title: "Vendor intro", people: ["Ben Carter", "Chloe Martin"], ts: "2026-12-15T14:05:00Z", source_ref: "notes-vendor" });
  const [next] = db.setEvents("2999-06-05", [{ start: "14:00", end: "14:30", title: "Offsite planning", attendees: ["Ben Carter", "Chloe Martin"], source_ref: link }]);
  // The notes of the other meeting on that link, taken at this meeting's hour, are not its previous occurrence.
  const f = prep.getMeetingPrep(next.id)!.fromLastTime;
  assert.notEqual(f?.match, "series");
  assert.notEqual(f?.previous.source_ref, "notes-vendor");
  db.setEvents("2999-06-05", []);
});

test("the user's own person entry is not one of the others, and without a user name the group must be larger", () => {
  db.upsertEntity({ kind: "person", name: "Alex Example", aliases: ["alex@example.com"] });
  db.pushContext({ kind: "meeting", title: "Catch-up", people: ["Alex Example", "Chloe Martin"], ts: "2026-12-16T10:00:00Z", source_ref: "notes-catchup" });
  db.pushContext({ kind: "meeting", title: "Call", people: ["Anna Novak", "Chloe Martin"], ts: "2026-12-16T12:00:00Z", source_ref: "notes-call" });
  const [mine, pair] = db.setEvents("2999-06-06", [
    { start: "10:00", title: "Pricing workshop", attendees: ["Alex Example", "Chloe Martin"] },
    { start: "12:00", title: "Pricing workshop", attendees: ["Anna Novak", "Chloe Martin"] },
  ]);
  try {
    // "Alex" (the configured name) does not drop "Alex Example" from the attendees, but they are not one of two others.
    assert.equal(prep.getMeetingPrep(mine.id)!.fromLastTime, null);
    setConfig({ userEmails: ["alex@example.com"] });
    assert.equal(prep.getMeetingPrep(mine.id)!.fromLastTime, null);
    assert.equal(prep.getMeetingPrep(pair.id)!.fromLastTime!.previous.source_ref, "notes-call", "two real others still match");
    // Nobody says who the user is: two people may be the user and one other.
    setConfig({ userName: "", userEmails: [] });
    assert.equal(prep.getMeetingPrep(pair.id)!.fromLastTime, null);
    setConfig({ userName: "there" }); // the placeholder of a config without a name
    assert.equal(prep.getMeetingPrep(pair.id)!.fromLastTime, null);
  } finally {
    setConfig({});
    db.setEvents("2999-06-06", []);
  }
});

test("excluded projects: their notes are not a previous occurrence and their tasks are not listed", () => {
  try {
    setConfig({ exclude: ["Website"] });
    const f = prep.getMeetingPrep(review.id)!.fromLastTime!;
    // "Design review #12" belongs to the excluded project: the one before is the last that shows.
    assert.equal(f.previous.source_ref, "notes-11");
    assert.deepEqual(f.youOwe.map((t) => t.id), [older.id]);
    assert.deepEqual([f.theyOwe, f.doneSince], [[], []]);
    db.updateTask(finished.id, { project: "website" });
    setConfig({});
    assert.deepEqual(prep.getMeetingPrep(review.id)!.fromLastTime!.doneSince.map((t) => t.id), [finished.id]);
    setConfig({ exclude: ["website"] });
    db.updateTask(older.id, { project: "website" });
    const hidden = prep.getMeetingPrep(review.id)!.fromLastTime!;
    assert.deepEqual([hidden.youOwe, hidden.counts.youOwe], [[], 0]);
  } finally {
    setConfig({});
    db.updateTask(finished.id, { project: null });
    db.updateTask(older.id, { project: null });
  }
});

test("getDayPreps carries it too, and reading changes nothing", () => {
  const before = db.changeStamp();
  const preps = prep.getDayPreps(db.listEvents(DAY));
  assert.equal(preps[review.id].fromLastTime!.previous.source_ref, "notes-12");
  assert.equal(preps[strangers.id], undefined);
  assert.equal(db.changeStamp(), before);
});

test("a day of meetings over a long history stays fast", () => {
  const names = Array.from({ length: 30 }, (_, i) => `Person${i} Example${i}`);
  for (let i = 0; i < 400; i++) {
    const who = [names[i % 30], names[(i + 1) % 30], names[(i + 2) % 30]];
    db.pushContext({ kind: "meeting", title: `Weekly ${i % 10} #${i}`, people: who, ts: new Date(Date.UTC(2026, 0, 1 + (i % 300), 10)).toISOString(), source_ref: `bulk-${i}` });
    db.createTask({ title: `Bulk follow-up ${i}`, source_ref: `bulk-${i}`, created_by: "claude", allow_similar: true });
  }
  const events = db.setEvents("2999-06-03", Array.from({ length: 12 }, (_, i) => ({ start: `${String(8 + i).padStart(2, "0")}:00`, title: `Weekly ${i % 10}`, attendees: [names[i], names[i + 1], names[i + 2]] })));
  const t0 = performance.now();
  const preps = prep.getDayPreps(events);
  const ms = performance.now() - t0;
  assert.equal(Object.keys(preps).length, 12);
  assert.ok(Object.values(preps).some((p) => p.fromLastTime), "some of them have a previous occurrence");
  assert.ok(ms < 1500, `took ${Math.round(ms)} ms`);
  db.setEvents("2999-06-03", []);
});
