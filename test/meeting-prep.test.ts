// Meeting prep: attendee matching (pure) and the prep computed from a temporary cockpit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

const { cfg: cfgFile } = tempCockpit({ userName: "Alex" });
const setConfig = (c: Record<string, unknown>) => {
  fs.writeFileSync(cfgFile, JSON.stringify({ userName: "Alex", language: "en", timezone: "UTC", ...c }));
  reloadConfig();
};
const db = await import("../lib/db.ts");
const prep = await import("../lib/meeting-prep.ts");
const ev = await import("../lib/events.ts");
const { reloadConfig } = await import("../lib/config.ts");
const fs = await import("node:fs");
const { localDate } = await import("../lib/config.ts");

const person = (id: number, name: string, aliases: string | null = null) => ({ id, name, aliases, notes: null });
const PEOPLE = [
  person(1, "Anna Novak", "anna.n@example.com, Annie"),
  person(2, "Ben Carter"),
  person(3, "Martin Novak"),
  person(4, "Martin Svoboda"),
  person(5, "Chloe"),
];

test("attendees: new rows are one per line, so a name may hold a comma; old comma-joined rows still read", () => {
  // As stored before 0.5.0.
  assert.deepEqual(prep.splitAttendees("Anna, Ben, Chloe"), ["Anna", "Ben", "Chloe"]);
  assert.deepEqual(prep.splitAttendees(null), []);
  // As stored now.
  assert.equal(ev.joinAttendees(["Novak, Anna", " Ben Carter "]), "Novak, Anna\nBen Carter");
  assert.deepEqual(prep.splitAttendees(ev.joinAttendees(["Novak, Anna", "Ben Carter"])), ["Novak, Anna", "Ben Carter"]);
  assert.deepEqual(prep.splitAttendees(ev.joinAttendees(["Novak, Anna"])), ["Novak, Anna"], "a single attendee with a comma is one attendee");
  assert.deepEqual(prep.splitAttendees(ev.joinAttendees(["Anna; Ben\nChloe"])), ["Anna Ben Chloe"], "separators inside one entry are flattened");
  assert.equal(ev.joinAttendees([" ", ""]), null);
  assert.deepEqual(prep.splitAttendees("Anna; Ben\nChloe"), ["Anna", "Ben", "Chloe"]);
  assert.equal(ev.attendeeLine("Novak, Anna\nBen Carter"), "Novak, Anna; Ben Carter");
  assert.equal(ev.attendeeLine("Anna\nBen"), "Anna, Ben");
});

test("set_events keeps a 'Last, First' attendee whole and matches the person by an alias", () => {
  const [e] = db.setEvents("2999-06-01", [{ start: "10:00", title: "Contract", attendees: ["Novak, Anna", "Carter, Ben"] }]);
  assert.deepEqual(prep.splitAttendees(e.attendees), ["Novak, Anna", "Carter, Ben"]);
  const r = prep.matchEventPeople(e, [person(1, "Anna Novak", "Novak Anna"), person(2, "Ben Carter")]);
  assert.deepEqual(r.people.map((p) => p.id), [1]);
  assert.deepEqual(r.unmatched, ["Carter, Ben"]);
  db.setEvents("2999-06-01", []);
});

test("an attendee string gives its name, its address and the address read as a name", () => {
  assert.deepEqual(prep.attendeeCandidates("Anna Novak <anna.novak@example.com>"), ["Anna Novak", "anna.novak@example.com", "anna novak"]);
  assert.deepEqual(prep.attendeeCandidates("ben.carter2@example.com"), ["ben.carter2@example.com", "ben carter"]);
  assert.deepEqual(prep.attendeeCandidates("Chloe"), ["Chloe"]);
});

test("a person is matched by full name, alias, e-mail alias or a first name only one person has", () => {
  assert.equal(prep.matchPerson("Anna Novak", PEOPLE)?.id, 1);
  assert.equal(prep.matchPerson("anna novak", PEOPLE)?.id, 1);
  assert.equal(prep.matchPerson("Annie", PEOPLE)?.id, 1);
  assert.equal(prep.matchPerson("anna.n@example.com", PEOPLE)?.id, 1);
  assert.equal(prep.matchPerson("Ben", PEOPLE)?.id, 2);
  assert.equal(prep.matchPerson("Chloe Martin", PEOPLE)?.id, 5, "a fuller name finds the person saved by first name");
  assert.equal(prep.matchPerson("Martin", PEOPLE), null, "two Martins: a first name alone is not enough");
  assert.equal(prep.matchPerson("Ben Miller", PEOPLE), null, "another full name is another person");
  assert.equal(prep.matchPerson("", PEOPLE), null);
});

test("an e-mail address matches only its exact alias, never a first name", () => {
  // Another Anna and another Ben, from other companies: not the people the cockpit knows.
  assert.equal(prep.matchPerson("anna.svoboda@vendor.example", PEOPLE), null);
  assert.equal(prep.matchPerson("ben@other.example", PEOPLE), null);
  assert.equal(prep.matchPerson("chloe@other.example", PEOPLE), null);
  assert.equal(prep.matchPerson("ANNA.N@example.com", PEOPLE)?.id, 1, "the alias, in any case");
  assert.equal(prep.matchPerson("Ben", PEOPLE, { exact: true }), null);
  assert.equal(prep.matchPerson("Ben Carter", PEOPLE, { exact: true })?.id, 2);

  const r = prep.matchEventPeople(
    { title: "Vendor review", attendees: "Anna Svoboda <anna.svoboda@vendor.example>\nanna.svoboda2@vendor.example\nben@other.example\nBen Carter <b.carter@example.com>\nA. N. <anna.n@example.com>\nben.carter@example.com" },
    [PEOPLE[0], PEOPLE[1]],
    "Alex",
  );
  // The display name comes first ("Ben Carter"), then the address as an alias, then the address read as a full name.
  assert.deepEqual(r.people.map((p) => p.id), [2, 1]);
  assert.deepEqual(r.unmatched, ["Anna Svoboda", "anna.svoboda2@vendor.example", "ben@other.example"]);
});

test("the user is left out by name, by their own addresses and by an address that is just their name", () => {
  const people = [person(1, "Alex Carter"), person(2, "Ben Carter")];
  const self = { name: "Alex", emails: ["Me@Example.com"] };
  const r = prep.matchEventPeople({ title: "Sync", attendees: "alex@acme.example\nme@example.com\nAlex\nBen Carter\nAlex Carter <alex.carter@acme.example>" }, people, self);
  assert.deepEqual(r.people.map((p) => p.id), [2, 1], "a colleague with the same first name and a display name stays");
  assert.deepEqual(r.unmatched, []);
  // A full user name: the address spelled as that name is the user too.
  const full = prep.matchEventPeople({ title: "Sync", attendees: "alex.example@acme.example\nalex@acme.example\nBen Carter" }, people, { name: "Alex Example" });
  assert.deepEqual(full.people.map((p) => p.id), [2]);
  assert.deepEqual(full.unmatched, []);
});

test("event people: names and e-mails match, the user is left out, the rest is listed as unmatched", () => {
  const r = prep.matchEventPeople(
    { title: "Review", attendees: "Alex, Ben, anna.novak@example.com, Dana Example <dana@example.com>, Martin" },
    PEOPLE,
    "Alex",
  );
  assert.deepEqual(r.people.map((p) => p.id), [2, 1]);
  assert.deepEqual(r.unmatched, ["Dana Example", "Martin"]);
});

test("an event without attendees falls back to the people named in its title", () => {
  const r = prep.matchEventPeople({ title: "1:1 with Anna and Ben Carter", attendees: null }, PEOPLE, "Alex");
  assert.deepEqual(r.people.map((p) => p.id).sort(), [1, 2]);
  // With attendees the title is not read: the list is what counts.
  const listed = prep.matchEventPeople({ title: "Sync with Anna", attendees: "Ben" }, PEOPLE, "Alex");
  assert.deepEqual(listed.people.map((p) => p.id), [2]);
  // A word that only contains a name is not a mention.
  assert.deepEqual(prep.matchEventPeople({ title: "Bench planning", attendees: "" }, PEOPLE).people, []);
});

test("excerpt keeps the first two lines as plain text", () => {
  assert.equal(prep.excerpt("- **Decided** on B\n- Ship Friday\n- Third"), "Decided on B · Ship Friday");
  assert.equal(prep.excerpt(""), null);
  assert.equal(prep.excerpt(null), null);
});

// ---------- against a database ----------

const today = localDate();
db.upsertProject({ slug: "website", name: "Website" });
db.pushContext({ kind: "meeting", title: "Design review", body: "- Agreed on the new nav\n- Anna sends the icons", people: ["Anna Novak", "Ben Carter"], project: "website", ts: "2026-11-02T10:00:00Z", source_ref: "meet-1" });
db.pushContext({ kind: "slack", title: "Ben: staging is down", people: ["Ben Carter"], ts: "2026-11-05T09:00:00Z", source_ref: "chat-1" });
db.pushContext({ kind: "commit", title: "website: nav", people: ["Ben Carter"], ts: "2026-11-06T09:00:00Z", source_ref: "commit-1" });
db.pushContext({ kind: "decision", title: "Icons as SVG sprites", people: ["Anna Novak"], ts: "2026-11-04T09:00:00Z", source_ref: "meet-1#decision-1" });
db.pushContext({ kind: "meeting", title: "Budget", people: ["Dora Example"], ts: "2026-11-07T09:00:00Z", source_ref: "meet-2" });
for (let i = 0; i < 3; i++) db.pushContext({ kind: "session", title: `Old session ${i}`, people: ["Ben Carter"], ts: `2026-10-0${i + 1}T09:00:00Z`, source_ref: `old-${i}` });

const fromMeeting = db.createTask({ title: "Send the icon list", project: "website", source: "meeting Design review", source_ref: "meet-1", created_by: "me" }).task;
const mentions = db.createTask({ title: "Ask Ben about staging", created_by: "me", due: "2026-11-10" }).task;
const waits = db.createTask({ title: "Review of the nav", waiting_on: "Ben", created_by: "me" }).task;
db.createTask({ title: "Waiting on someone else", waiting_on: "Dora Example", created_by: "me" });
db.createTask({ title: "Unrelated task", created_by: "me" });
const done = db.createTask({ title: "Thank Ben for the review", created_by: "me" }).task;
db.updateTask(done.id, { status: "done" });

const [standup, solo, unknown] = db.setEvents(today, [
  { start: "09:00", end: "09:30", title: "Design sync", attendees: ["Alex", "Ben", "Anna Novak"] },
  { start: "11:00", end: "11:30", title: "Focus: Ben's review", attendees: [] },
  { start: "13:00", end: "13:30", title: "Vendor call", attendees: ["Someone New"] },
]);

test("prep lists the people, the latest items with them and what is open on both sides", () => {
  const p = prep.getMeetingPrep(standup.id)!;
  assert.deepEqual(p.people.map((x) => x.name), ["Ben Carter", "Anna Novak"]);
  assert.deepEqual(p.unmatched, []);
  // Newest first, three at most; the commit and the meeting with someone else are left out.
  assert.deepEqual(p.lastTime.map((x) => x.title), ["Ben: staging is down", "Icons as SVG sprites", "Design review"]);
  assert.deepEqual(p.lastTime[2].people, ["Ben Carter", "Anna Novak"]);
  assert.equal(p.lastTime[2].excerpt, "Agreed on the new nav · Anna sends the icons");
  assert.equal(p.lastTime[0].source_ref, "chat-1");
  // Mine: a task that names one of them, and one that came from a meeting with them.
  assert.deepEqual(p.mine.map((t) => t.id), [mentions.id, fromMeeting.id]);
  assert.deepEqual(p.waiting.map((t) => t.id), [waits.id]);
  assert.deepEqual(p.more, { mine: 0, waiting: 0 });
});

test("a meeting with no attendees uses its title; an unknown attendee gives no prep", () => {
  const p = prep.getMeetingPrep(solo.id)!;
  assert.deepEqual(p.people.map((x) => x.name), ["Ben Carter"]);
  const none = prep.getMeetingPrep(unknown.id)!;
  assert.deepEqual(none.people, []);
  assert.deepEqual(none.unmatched, ["Someone New"]);
  assert.deepEqual([none.lastTime, none.mine, none.waiting], [[], [], []]);
  assert.equal(prep.hasPrep(none), false);
  assert.equal(prep.getMeetingPrep(999999), null);
});

test("getDayPreps keeps only the meetings with someone the cockpit knows", () => {
  const preps = prep.getDayPreps(db.listEvents(today));
  assert.deepEqual(Object.keys(preps).map(Number).sort(), [standup.id, solo.id].sort());
});

test("next: the running or next meeting today, else the first of a later day", () => {
  assert.equal(prep.nextEvent(today, "08:00")?.id, standup.id);
  assert.equal(prep.nextEvent(today, "09:10")?.id, standup.id, "a running meeting is still the next one");
  assert.equal(prep.nextEvent(today, "09:30")?.id, solo.id);
  assert.equal(prep.nextEvent(today, "20:00"), null);
  const [tomorrow] = db.setEvents("2999-01-01", [{ start: "10:00", title: "Later", attendees: ["Ben"] }]);
  assert.equal(prep.nextEvent(today, "20:00")?.id, tomorrow.id);
});

test("prep changes nothing in the database", () => {
  const before = db.changeStamp();
  prep.getMeetingPrep(standup.id);
  prep.getMeetingPrep("next");
  prep.getDayPreps(db.listEvents(today));
  assert.equal(db.changeStamp(), before);
});

test("a first name in a task title counts only as a name: capitalised, a whole word, not the first word", () => {
  const people = [person(1, "Mark Example"), person(2, "Grace Example"), person(3, "Ben Carter")];
  const event = { id: 1, date: today, start: "10:00", end: "10:30", title: "Sync", attendees: "Mark Example\nGrace Example\nBen Carter", location: null, source_ref: null } as never;
  const task = (id: number, title: string) => ({ id, title, project: null, status: "todo", priority: 2, due: null, waiting_on: null, source_ref: null, updated_at: "" }) as never;
  const titles = [
    "Mark the invoice as paid", // a verb at the start
    "Send Mark the invoice",
    "Check the mark on the page", // lower case
    "Grace period ends Friday", // first word
    "Ask Grace about the period",
    "Mark Example needs the numbers", // the full name counts anywhere
    "Benchmark the nav", // part of a word
    "Reply to ben", // not written as a name
    "Mark this done, then tell Mark", // the second one is the name
  ];
  const p = prep.assemblePrep({ event, people, unmatched: [], allPeople: people, items: [], taggedRefs: [], tasks: titles.map((t, i) => task(i + 1, t)) });
  assert.deepEqual(p.mine.map((t) => t.title), ["Send Mark the invoice", "Ask Grace about the period", "Mark Example needs the numbers", "Mark this done, then tell Mark"]);
});

test("prep shows nothing from a project the config excludes", () => {
  db.upsertProject({ slug: "private-side", name: "Private side" });
  db.pushContext({ kind: "meeting", title: "Private matter", people: ["Ben Carter"], project: "private-side", ts: "2026-11-30T09:00:00Z", source_ref: "priv-1" });
  const hiddenTask = db.createTask({ title: "Ask Ben about the private thing", project: "private-side", created_by: "me" }).task;
  const fromHidden = db.createTask({ title: "Follow up", source_ref: "priv-1", created_by: "me" }).task;
  assert.equal(prep.getMeetingPrep(standup.id)!.lastTime[0].title, "Private matter");
  try {
    setConfig({ exclude: ["Private Side"] });
    const p = prep.getMeetingPrep(standup.id)!;
    assert.ok(!p.lastTime.some((i) => i.project === "private-side"));
    assert.deepEqual(p.lastTime.map((x) => x.title), ["Ben: staging is down", "Icons as SVG sprites", "Design review"]);
    assert.ok(![...p.mine, ...p.waiting].some((t) => t.id === hiddenTask.id || t.id === fromHidden.id));
  } finally {
    setConfig({});
    db.updateTask(hiddenTask.id, { status: "dropped" });
    db.updateTask(fromHidden.id, { status: "dropped" });
  }
});

test("time edges: no end means 30 minutes, an end before the start means the next day", () => {
  assert.deepEqual(ev.eventWindow({ start: "10:00", end: null }), { start: 600, end: 630 });
  assert.deepEqual(ev.eventWindow({ start: "23:30", end: "00:15" }), { start: 1410, end: 1455 });
  assert.deepEqual(ev.eventWindow({ start: "09:00", end: "09:45" }), { start: 540, end: 585 });
  assert.equal(ev.eventWindow({ start: null, end: "10:00" }), null);
  assert.equal(ev.toMin("25:00"), null);
  const [open, late] = db.setEvents("2999-03-01", [
    { start: "10:00", title: "No end", attendees: ["Ben"] },
    { start: "23:30", end: "00:15", title: "Past midnight", attendees: ["Ben"] },
  ]);
  assert.equal(prep.nextEvent("2999-03-01", "10:20")?.id, open.id, "still running 20 minutes in");
  assert.equal(prep.nextEvent("2999-03-01", "10:30")?.id, late.id, "over after 30 minutes");
  assert.equal(prep.nextEvent("2999-03-01", "23:50")?.id, late.id, "runs past midnight");
  db.setEvents("2999-03-01", []);
});

test("2,000 people: matching a day of meetings and tasks stays fast", () => {
  const firsts = Array.from({ length: 400 }, (_, i) => `Name${i}`);
  const crowd = Array.from({ length: 2000 }, (_, i) => person(i + 1, `${firsts[i % 400]} Family${i}`, i % 3 ? null : `n${i}@example.com`));
  crowd.push(person(5001, "Zoe Unique"));
  const events = Array.from({ length: 12 }, (_, i) => ({
    id: i + 1, date: today, start: "10:00", end: "10:30", location: null, source_ref: null,
    title: i % 2 ? "Sync with Zoe" : "Review",
    attendees: i % 2 ? null : `Name${i} Family${i}\nn${i * 3}@example.com\nstranger${i}@example.com`,
  }));
  const tasks = Array.from({ length: 300 }, (_, i) => ({ id: i + 1, title: `Ask Zoe about item ${i}`, project: null, status: i % 5 ? "todo" : "waiting", priority: 2, due: null, waiting_on: i % 5 ? null : "Zoe Unique", source_ref: null, updated_at: "" }));
  const t0 = performance.now();
  let found = 0;
  for (const e of events) {
    const m = prep.matchEventPeople(e as never, crowd, "Alex");
    found += m.people.length;
    prep.assemblePrep({ event: e as never, people: m.people, unmatched: m.unmatched, allPeople: crowd, items: [], taggedRefs: [], tasks: tasks as never });
  }
  const ms = performance.now() - t0;
  assert.ok(found >= 12, `people found: ${found}`);
  assert.ok(ms < 500, `took ${Math.round(ms)} ms`);
});
