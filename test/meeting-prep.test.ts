// Meeting prep: attendee matching (pure) and the prep computed from a temporary cockpit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit({ userName: "Alex" });
const db = await import("../lib/db.ts");
const prep = await import("../lib/meeting-prep.ts");
const { localDate } = await import("../lib/config.ts");

const person = (id: number, name: string, aliases: string | null = null) => ({ id, name, aliases, notes: null });
const PEOPLE = [
  person(1, "Anna Novak", "anna.n@example.com, Annie"),
  person(2, "Ben Carter"),
  person(3, "Martin Novak"),
  person(4, "Martin Svoboda"),
  person(5, "Chloe"),
];

test("attendees are split on commas, semicolons and new lines", () => {
  assert.deepEqual(prep.splitAttendees("Anna, Ben;  Chloe\nDavid"), ["Anna", "Ben", "Chloe", "David"]);
  assert.deepEqual(prep.splitAttendees(null), []);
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
