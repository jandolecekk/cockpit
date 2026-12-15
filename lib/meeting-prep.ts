// Meeting prep: for a calendar event, who it is with, what was last discussed with these people
// and what is open on both sides. Computed from what the cockpit already holds (no model call),
// read-only. The matching and assembling are pure functions; getMeetingPrep runs the queries.
import { getConfig, localDate, localHm } from "./config.ts";
import { eventWindow, splitAttendees, toMin } from "./events.ts";
import { getDb, listTasks, resumeFor, slugify, visibleContext, type CalEvent, type ContextItem, type Entity, type Task } from "./db.ts";
import { sourceUrl } from "./links.ts";
import { carryFor, type FromLastTime } from "./meeting-carry.ts";

/** Context kinds that say what was discussed with someone (commits and notes do not). */
export const PREP_KINDS = ["meeting", "slack", "email", "session", "decision"];
const LAST_TIME = 3;
const TASKS_SHOWN = 5;

export type PrepPerson = { id: number; name: string; notes: string | null };
export type PrepItem = {
  id: number;
  ts: string;
  kind: string;
  title: string;
  /** The first lines of the item's body, plain text. */
  excerpt: string | null;
  project: string | null;
  source_ref: string | null;
  /** A safe http(s) link to the source, when the item has one. */
  url: string | null;
  /** For a session item: the command that resumes it. */
  resume?: string | null;
  /** Which of the meeting's people the item is tagged with. */
  people: string[];
};
export type PrepTask = Pick<Task, "id" | "title" | "project" | "status" | "priority" | "due" | "waiting_on" | "updated_at">;
export type MeetingPrep = {
  event: CalEvent;
  /** Attendees the cockpit knows as people. */
  people: PrepPerson[];
  /** Attendees it does not know (shown as plain names). */
  unmatched: string[];
  /** The most recent context items with these people, newest first. */
  lastTime: PrepItem[];
  /** My open tasks that involve them. */
  mine: PrepTask[];
  /** Tasks where I wait on one of them. */
  waiting: PrepTask[];
  /** Tasks beyond the ones listed. */
  more: { mine: number; waiting: number };
  /** The previous occurrence of this meeting and the tasks that came out of it (lib/meeting-carry.ts); null when none is found. */
  fromLastTime: FromLastTime | null;
};

type Person = Pick<Entity, "id" | "name" | "aliases" | "notes">;

const tokens = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const firstToken = (s: string) => slugify(s).split("-")[0] || "";
const aliasesOf = (p: Person) => (p.aliases || "").split(",").map((a) => a.trim()).filter(Boolean);
/** The words of a text: runs of letters and digits, as written. */
const wordsOf = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** A text as " word word word ", lower case: a phrase is in it as a whole word when " phrase " is. */
const padded = (words: string[]) => ` ${words.join(" ").toLowerCase()} `;
const isMail = (s: string) => /^[^@\s]+@[^@\s]+$/.test(s);

export { splitAttendees };

// ---------- an index over the people, built once ----------

type Index<P extends Person> = {
  /** Slug of a full name → the person (the first with that name). */
  byName: Map<string, P>;
  /** Slug of an alias that is not an address → the person. */
  byAlias: Map<string, P>;
  /** Lower-cased e-mail alias → the person. */
  byMail: Map<string, P>;
  /** First-name slug → everyone with that first name. */
  byFirst: Map<string, P[]>;
  patterns: Map<number, { full: string[]; first: string | null }>;
};
const indexes = new WeakMap<object, Index<Person>>();

/**
 * Lookup tables over a list of people. Kept per list, so a page that prepares several meetings
 * (and matches every task) walks the people once instead of once per person and event.
 */
function indexOf<P extends Person>(people: P[]): Index<P> {
  const hit = indexes.get(people);
  if (hit) return hit as unknown as Index<P>;
  const ix: Index<P> = { byName: new Map(), byAlias: new Map(), byMail: new Map(), byFirst: new Map(), patterns: new Map() };
  for (const p of people) {
    const name = slugify(p.name);
    if (name && !ix.byName.has(name)) ix.byName.set(name, p);
    for (const a of aliasesOf(p)) {
      if (a.includes("@")) {
        if (!ix.byMail.has(a.toLowerCase())) ix.byMail.set(a.toLowerCase(), p);
      } else {
        const slug = slugify(a);
        if (slug && !ix.byAlias.has(slug)) ix.byAlias.set(slug, p);
      }
    }
    const first = firstToken(p.name);
    if (first) ix.byFirst.set(first, [...(ix.byFirst.get(first) || []), p]);
  }
  indexes.set(people, ix as unknown as Index<Person>);
  return ix;
}

/**
 * The names one attendee string may stand for: "Anna Novak <anna.novak@example.com>" gives the
 * name, the address and the address read as a name ("anna novak").
 */
export function attendeeCandidates(raw: string): string[] {
  const { name, mail, local } = parseAttendee(raw);
  const out = [name, mail, local].filter((x): x is string => !!x);
  return out.length ? out : [raw.trim()];
}

function parseAttendee(raw: string): { name: string | null; mail: string | null; local: string | null } {
  const angle = raw.match(/^(.*?)<([^>]+)>\s*$/);
  const name = (angle ? angle[1] : raw).replace(/["']/g, "").trim();
  const mail = (angle ? angle[2] : raw).trim();
  const isAddress = isMail(mail);
  const local = isAddress ? mail.split("@")[0].replace(/\+.*$/, "").replace(/[._-]+/g, " ").replace(/\d+/g, "").trim() : "";
  return { name: name && !name.includes("@") ? name : null, mail: isAddress ? mail : null, local: local || null };
}

/**
 * The person a name stands for: the full name, an alias, or a first name when exactly one person
 * has it. Two full names that differ are two people. An e-mail address matches only a person who
 * has exactly that address as an alias: an address says nothing about a first name
 * ("anna.svoboda@…" is not the one Anna the cockpit knows). `exact` switches the first-name
 * reading off for any name. Null when nobody or more than one person fits.
 */
export function matchPerson<P extends Person>(name: string, people: P[], opts: { exact?: boolean } = {}): P | null {
  const ix = indexOf(people);
  const text = name.trim();
  if (text.includes("@")) return ix.byMail.get(text.toLowerCase()) ?? null;
  const slug = slugify(text);
  if (!slug) return null;
  const exact = ix.byName.get(slug) || ix.byAlias.get(slug);
  if (exact || opts.exact) return exact ?? null;
  const same = (ix.byFirst.get(firstToken(text)) || []).filter((p) => tokens(text).length === 1 || tokens(p.name).length === 1);
  return same.length === 1 ? same[0] : null;
}

/** People named in a text (a meeting title): full names and aliases, and first names only one person has. */
export function peopleInText<P extends Person>(text: string, people: P[]): P[] {
  return people.filter((p) => mentions(text, p, people));
}

function patternsOf<P extends Person>(p: P, all: P[]) {
  const ix = indexOf(all);
  let pat = ix.patterns.get(p.id);
  if (!pat) {
    const names = [p.name, ...aliasesOf(p).filter((a) => !a.includes("@"))];
    const first = tokens(p.name)[0];
    const unique = !!first && first.length >= 3 && (ix.byFirst.get(firstToken(first)) || []).length === 1;
    pat = {
      full: [...new Set(names)].filter((nm) => nm.length >= 3).map((nm) => padded(wordsOf(nm))).filter((x) => x.trim()),
      first: unique && tokens(p.name).length > 1 ? first : null,
    };
    ix.patterns.set(p.id, pat);
  }
  return pat;
}

/**
 * Does the text name this person? A full name or an alias counts as a whole word in any case. A
 * first name that only this person has counts too; with `strict` (task titles, where "Mark the
 * invoice as paid" must not find Mark) it has to be written as the name is, capital included, and
 * not be the first word of the text.
 */
function mentions<P extends Person>(text: string, p: P, all: P[], strict = false): boolean {
  const pat = patternsOf(p, all);
  const { words, line } = readText(text);
  if (pat.full.some((phrase) => line.includes(phrase))) return true;
  if (!pat.first) return false;
  if (!strict) return line.includes(` ${pat.first.toLowerCase()} `);
  return words.some((w, i) => i > 0 && w === pat.first);
}

// The text being matched is read once, not once per person.
let lastText: { text: string; words: string[]; line: string } | null = null;
function readText(text: string) {
  if (lastText?.text !== text) {
    const words = wordsOf(text);
    lastText = { text, words, line: padded(words) };
  }
  return lastText;
}

/** Who the user is, to leave them out of their own meetings. */
export type Self = { name?: string; emails?: string[] };

function isSelf(a: ReturnType<typeof parseAttendee>, raw: string, self: Self): boolean {
  const full = self.name ? slugify(self.name) : "";
  const first = self.name ? firstToken(self.name) : "";
  const mine = (self.emails || []).map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (a.mail && mine.includes(a.mail.toLowerCase())) return true;
  if (!full) return false;
  if (slugify(a.name ?? (a.mail ? "" : raw)) === full) return true;
  // An address with no display name: the part before @ is the user's name or first name.
  const local = a.local ? slugify(a.local) : "";
  return !!local && !a.name && (local === full || local === first);
}

/** Whether anyone but the user is on an event: a meeting with others, not a block the user put in their own calendar. */
export function hasOthers(attendees: string | null | undefined, self: Self = {}): boolean {
  return splitAttendees(attendees).some((raw) => !isSelf(parseAttendee(raw), raw, self));
}

/**
 * Who a meeting is with. Each attendee is matched by display name first, then by address (an
 * exact alias), then by the address read as a full name; the user is left out. An event without
 * attendees falls back to the people named in its title ("1:1 with Anna").
 */
export function matchEventPeople<P extends Person>(
  event: Pick<CalEvent, "title" | "attendees">,
  people: P[],
  self?: string | Self,
): { people: P[]; unmatched: string[] } {
  const me: Self = typeof self === "string" ? { name: self } : (self ?? {});
  const found = new Map<number, P>();
  const unmatched: string[] = [];
  const attendees = splitAttendees(event.attendees);
  for (const raw of attendees) {
    const a = parseAttendee(raw);
    if (isSelf(a, raw, me)) continue;
    const hit =
      (a.name ? matchPerson(a.name, people) : null) ||
      (a.mail ? matchPerson(a.mail, people) : null) ||
      (a.local ? matchPerson(a.local, people, { exact: true }) : null) ||
      (!a.name && !a.mail ? matchPerson(raw, people) : null);
    if (hit) found.set(hit.id, hit);
    else unmatched.push(a.name || a.mail || raw.trim());
  }
  if (!attendees.length) for (const p of peopleInText(event.title, people)) found.set(p.id, p);
  return { people: [...found.values()], unmatched: [...new Set(unmatched)] };
}

/** The first lines of a markdown body as one plain line. */
export function excerpt(body: string | null | undefined, max = 180): string | null {
  const lines = (body || "")
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").replace(/^#+\s*/, "").replace(/\*\*|__|`/g, "").trim())
    .filter(Boolean)
    .slice(0, 2);
  if (!lines.length) return null;
  const text = lines.join(" · ");
  return text.length > max ? text.slice(0, max).replace(/\s+\S*$/, "") + "…" : text;
}

/**
 * Put the prep together. `items` are context items with the ids of the people they are tagged
 * with; `taggedRefs` are the source_refs of every context item tagged with one of the meeting's
 * people (a task that came from such an item involves them); `tasks` are the open tasks.
 */
export function assemblePrep(input: {
  event: CalEvent;
  people: Person[];
  unmatched: string[];
  allPeople: Person[];
  items: (ContextItem & { entity_ids: number[] })[];
  taggedRefs: Iterable<string>;
  tasks: Task[];
}): MeetingPrep {
  const { event, people, allPeople } = input;
  const ids = new Set(people.map((p) => p.id));
  const lastTime: PrepItem[] = input.items
    .filter((c) => PREP_KINDS.includes(c.kind) && c.entity_ids.some((id) => ids.has(id)))
    .sort((a, b) => b.ts.localeCompare(a.ts))
    .slice(0, LAST_TIME)
    .map((c) => ({
      id: c.id,
      ts: c.ts,
      kind: c.kind,
      title: c.title,
      excerpt: excerpt(c.body),
      project: c.project,
      source_ref: c.source_ref,
      url: sourceUrl(c),
      people: people.filter((p) => c.entity_ids.includes(p.id)).map((p) => p.name),
    }));

  const refs = new Set(input.taggedRefs);
  const named = (text: string, strict = false) => people.some((p) => mentions(text, p, allPeople, strict));
  const fromThem = (t: Task) => !!t.source_ref && (refs.has(t.source_ref) || refs.has(t.source_ref.split("#")[0]));
  const waitsOnThem = (t: Task) => {
    if (t.status !== "waiting" || !t.waiting_on) return false;
    const who = matchPerson(t.waiting_on, allPeople);
    return who ? ids.has(who.id) : named(t.waiting_on);
  };
  const byDue = (a: Task, b: Task) => (a.due || "9999").localeCompare(b.due || "9999") || a.priority - b.priority || a.id - b.id;
  const slim = (t: Task): PrepTask => ({
    id: t.id,
    title: t.title,
    project: t.project,
    status: t.status,
    priority: t.priority,
    due: t.due,
    waiting_on: t.waiting_on,
    updated_at: t.updated_at,
  });
  const open = people.length ? input.tasks.filter((t) => t.status === "todo" || t.status === "doing" || t.status === "waiting") : [];
  const waiting = open.filter(waitsOnThem).sort(byDue);
  const mine = open.filter((t) => !waitsOnThem(t) && (named(t.title, true) || fromThem(t))).sort(byDue);
  return {
    event,
    people: people.map((p) => ({ id: p.id, name: p.name, notes: p.notes })),
    unmatched: input.unmatched,
    lastTime,
    mine: mine.slice(0, TASKS_SHOWN).map(slim),
    waiting: waiting.slice(0, TASKS_SHOWN).map(slim),
    more: { mine: Math.max(0, mine.length - TASKS_SHOWN), waiting: Math.max(0, waiting.length - TASKS_SHOWN) },
    fromLastTime: null,
  };
}

/** Is there anything to prepare with: at least one known person. */
export function hasPrep(p: MeetingPrep | null | undefined): p is MeetingPrep {
  return !!p && p.people.length > 0;
}

// ---------- queries (read-only) ----------

const plain = <T>(row: unknown): T => ({ ...(row as object) }) as T;

function allPeople(): Entity[] {
  return getDb().prepare("SELECT * FROM entities WHERE kind = 'person'").all().map((r) => plain<Entity>(r));
}

/** The config's `exclude` as project slugs, lower case (a folder name and its slug both count). */
function excludedProjects(): string[] {
  const list = getConfig().exclude;
  return [...new Set((Array.isArray(list) ? list : []).filter((x) => typeof x === "string" && x.trim()).flatMap((x) => [x.trim().toLowerCase(), slugify(x)]))].filter(Boolean);
}

function prepFor(event: CalEvent, persons: Entity[], tasks: Task[]): MeetingPrep {
  const db = getDb();
  const cfg = getConfig();
  const { people, unmatched } = matchEventPeople(event, persons, { name: cfg.userName, emails: cfg.userEmails });
  // Projects (folders) the config keeps out of the cockpit never show in a prep either.
  const hidden = excludedProjects();
  const notHidden = hidden.length ? ` AND (c.project IS NULL OR LOWER(c.project) NOT IN (${hidden.map(() => "?").join(",")}))` : "";
  let items: (ContextItem & { entity_ids: number[] })[] = [];
  let taggedRefs: string[] = [];
  if (people.length) {
    const marks = people.map(() => "?").join(",");
    const ids = people.map((p) => p.id);
    items = db
      .prepare(
        `SELECT c.*, GROUP_CONCAT(ce.entity_id) AS entity_ids FROM context_items c
         JOIN context_entities ce ON ce.context_id = c.id
         WHERE ce.entity_id IN (${marks}) AND ${visibleContext("c")} AND c.kind IN (${PREP_KINDS.map(() => "?").join(",")})${notHidden}
         GROUP BY c.id ORDER BY c.ts DESC LIMIT 20`,
      )
      .all(...ids, ...PREP_KINDS, ...hidden)
      .map((r) => {
        const row = plain<ContextItem & { entity_ids: string }>(r);
        return { ...row, entity_ids: String(row.entity_ids).split(",").map(Number) };
      });
    taggedRefs = (
      db
        .prepare(
          `SELECT DISTINCT c.source_ref FROM context_items c JOIN context_entities ce ON ce.context_id = c.id
           WHERE ce.entity_id IN (${marks}) AND ${visibleContext("c")} AND c.source_ref IS NOT NULL${notHidden}`,
        )
        .all(...ids, ...hidden) as { source_ref: string }[]
    ).map((r) => r.source_ref);
  }
  const shown = hidden.length ? tasks.filter((t) => !t.project || !hidden.includes(t.project.toLowerCase())) : tasks;
  const prep = assemblePrep({ event, people, unmatched, allPeople: persons, items, taggedRefs, tasks: shown });
  prep.fromLastTime = carryFor(event, people, unmatched.length, shown, hidden);
  for (const item of prep.lastTime) item.resume = item.kind === "session" ? resumeFor(item.source_ref, item.project) : null;
  return prep;
}

export function getEvent(id: number): CalEvent | null {
  const row = getDb().prepare("SELECT * FROM events WHERE id = ?").get(id);
  return row ? plain<CalEvent>(row) : null;
}

/**
 * The meeting that is running or comes next: today's first that has not ended, else the first of a
 * later day. An event without an end lasts 30 minutes and one that ends "before" it starts runs
 * past midnight, as on Today (lib/events.ts).
 */
export function nextEvent(date: string = localDate(), hm: string = localHm()): CalEvent | null {
  const db = getDb();
  const now = toMin(hm) ?? 0;
  const today = db.prepare(`SELECT * FROM events WHERE date = ? AND start IS NOT NULL ORDER BY start, id`).all(date).map((r) => plain<CalEvent>(r));
  const open = today.find((e) => {
    const w = eventWindow(e);
    return !!w && w.end > now;
  });
  if (open) return open;
  const later = db.prepare(`SELECT * FROM events WHERE date > ? ORDER BY date, COALESCE(start, ''), id LIMIT 1`).get(date);
  return later ? plain<CalEvent>(later) : null;
}

/** Prep for one event, by id or "next". Null when there is no such event. */
export function getMeetingPrep(which: number | "next"): MeetingPrep | null {
  const event = which === "next" ? nextEvent() : getEvent(which);
  return event ? prepFor(event, allPeople(), listTasks()) : null;
}

/** Prep for every event of a day that has someone the cockpit knows, keyed by event id. */
export function getDayPreps(events: CalEvent[]): Record<number, MeetingPrep> {
  if (!events.length) return {};
  const persons = allPeople();
  if (!persons.length) return {};
  const tasks = listTasks();
  const out: Record<number, MeetingPrep> = {};
  for (const e of events) {
    const prep = prepFor(e, persons, tasks);
    if (hasPrep(prep)) out[e.id] = prep;
  }
  return out;
}
