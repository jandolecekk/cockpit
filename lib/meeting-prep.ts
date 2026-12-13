// Meeting prep: for a calendar event, who it is with, what was last discussed with these people
// and what is open on both sides. Computed from what the cockpit already holds (no model call),
// read-only. The matching and assembling are pure functions; getMeetingPrep runs the queries.
import { getConfig, localDate, localHm } from "./config.ts";
import { getDb, listTasks, resumeFor, slugify, type CalEvent, type ContextItem, type Entity, type Task } from "./db.ts";
import { sourceUrl } from "./links.ts";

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
};

type Person = Pick<Entity, "id" | "name" | "aliases" | "notes">;

const tokens = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const firstToken = (s: string) => slugify(s).split("-")[0] || "";
const aliasesOf = (p: Person) => (p.aliases || "").split(",").map((a) => a.trim()).filter(Boolean);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The text as a whole word or phrase (letters and digits around it do not count). */
const wordRe = (s: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(s)}($|[^\\p{L}\\p{N}])`, "iu");

/** "Anna Novak, ben@example.com; Chloe" → the separate attendees. */
export function splitAttendees(attendees: string | null | undefined): string[] {
  return (attendees || "")
    .split(/[,;\n]/)
    .map((a) => a.trim())
    .filter(Boolean);
}

/**
 * The names one attendee string may stand for: "Anna Novak <anna.novak@example.com>" gives the
 * name, the address and the address read as a name ("anna novak").
 */
export function attendeeCandidates(raw: string): string[] {
  const out: string[] = [];
  const angle = raw.match(/^(.*?)<([^>]+)>\s*$/);
  const name = (angle ? angle[1] : raw).replace(/["']/g, "").trim();
  const mail = (angle ? angle[2] : raw).trim();
  if (name && !name.includes("@")) out.push(name);
  if (/^[^@\s]+@[^@\s]+$/.test(mail)) {
    out.push(mail);
    const local = mail.split("@")[0].replace(/\+.*$/, "").replace(/[._-]+/g, " ").replace(/\d+/g, "").trim();
    if (local) out.push(local);
  }
  return out.length ? out : [raw.trim()];
}

/**
 * The person a name stands for: the full name, an alias (an e-mail address kept as an alias
 * matches too), or a first name when exactly one person has it. Two full names that differ are
 * two people. Null when nobody or more than one person fits.
 */
export function matchPerson<P extends Person>(name: string, people: P[]): P | null {
  const slug = slugify(name);
  if (!slug) return null;
  const exact = people.find((p) => slugify(p.name) === slug) || people.find((p) => aliasesOf(p).some((a) => slugify(a) === slug));
  if (exact) return exact;
  const first = firstToken(name);
  const same = people.filter((p) => firstToken(p.name) === first && (tokens(name).length === 1 || tokens(p.name).length === 1));
  return same.length === 1 ? same[0] : null;
}

/** People named in a text (a meeting title): full names and aliases, and first names only one person has. */
export function peopleInText<P extends Person>(text: string, people: P[]): P[] {
  return people.filter((p) => personPatterns(p, people).some((re) => re.test(text)));
}

function personPatterns(p: Person, all: Person[]): RegExp[] {
  const names = [p.name, ...aliasesOf(p).filter((a) => !a.includes("@"))];
  const first = tokens(p.name)[0];
  if (first && first.length >= 3 && all.filter((o) => firstToken(o.name) === firstToken(first)).length === 1) names.push(first);
  return [...new Set(names)].filter((nm) => nm.length >= 3).map(wordRe);
}

/**
 * Who a meeting is with. Attendees are matched to people; the user's own name is left out. An
 * event without attendees falls back to the people named in its title ("1:1 with Anna").
 */
export function matchEventPeople<P extends Person>(
  event: Pick<CalEvent, "title" | "attendees">,
  people: P[],
  userName?: string,
): { people: P[]; unmatched: string[] } {
  const self = userName ? slugify(userName) : "";
  const found = new Map<number, P>();
  const unmatched: string[] = [];
  const attendees = splitAttendees(event.attendees);
  for (const raw of attendees) {
    const candidates = attendeeCandidates(raw);
    if (self && candidates.some((c) => slugify(c) === self)) continue;
    const hit = candidates.map((c) => matchPerson(c, people)).find(Boolean);
    if (hit) found.set(hit.id, hit);
    else unmatched.push(candidates[0]);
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
  const patterns = people.flatMap((p) => personPatterns(p, allPeople));
  const fromThem = (t: Task) => !!t.source_ref && (refs.has(t.source_ref) || refs.has(t.source_ref.split("#")[0]));
  const waitsOnThem = (t: Task) => {
    if (t.status !== "waiting" || !t.waiting_on) return false;
    const who = matchPerson(t.waiting_on, allPeople);
    return who ? ids.has(who.id) : patterns.some((re) => re.test(t.waiting_on!));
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
  const mine = open.filter((t) => !waitsOnThem(t) && (patterns.some((re) => re.test(t.title)) || fromThem(t))).sort(byDue);
  return {
    event,
    people: people.map((p) => ({ id: p.id, name: p.name, notes: p.notes })),
    unmatched: input.unmatched,
    lastTime,
    mine: mine.slice(0, TASKS_SHOWN).map(slim),
    waiting: waiting.slice(0, TASKS_SHOWN).map(slim),
    more: { mine: Math.max(0, mine.length - TASKS_SHOWN), waiting: Math.max(0, waiting.length - TASKS_SHOWN) },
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

function prepFor(event: CalEvent, persons: Entity[], tasks: Task[]): MeetingPrep {
  const db = getDb();
  const { people, unmatched } = matchEventPeople(event, persons, getConfig().userName);
  let items: (ContextItem & { entity_ids: number[] })[] = [];
  let taggedRefs: string[] = [];
  if (people.length) {
    const marks = people.map(() => "?").join(",");
    const ids = people.map((p) => p.id);
    items = db
      .prepare(
        `SELECT c.*, GROUP_CONCAT(ce.entity_id) AS entity_ids FROM context_items c
         JOIN context_entities ce ON ce.context_id = c.id
         WHERE ce.entity_id IN (${marks}) AND c.kind IN (${PREP_KINDS.map(() => "?").join(",")})
         GROUP BY c.id ORDER BY c.ts DESC LIMIT 20`,
      )
      .all(...ids, ...PREP_KINDS)
      .map((r) => {
        const row = plain<ContextItem & { entity_ids: string }>(r);
        return { ...row, entity_ids: String(row.entity_ids).split(",").map(Number) };
      });
    taggedRefs = (
      db
        .prepare(
          `SELECT DISTINCT c.source_ref FROM context_items c JOIN context_entities ce ON ce.context_id = c.id
           WHERE ce.entity_id IN (${marks}) AND c.source_ref IS NOT NULL`,
        )
        .all(...ids) as { source_ref: string }[]
    ).map((r) => r.source_ref);
  }
  const prep = assemblePrep({ event, people, unmatched, allPeople: persons, items, taggedRefs, tasks });
  for (const item of prep.lastTime) item.resume = item.kind === "session" ? resumeFor(item.source_ref, item.project) : null;
  return prep;
}

export function getEvent(id: number): CalEvent | null {
  const row = getDb().prepare("SELECT * FROM events WHERE id = ?").get(id);
  return row ? plain<CalEvent>(row) : null;
}

/** The meeting that is running or comes next: today's first that has not ended, else the first of a later day. */
export function nextEvent(date: string = localDate(), hm: string = localHm()): CalEvent | null {
  const row = getDb()
    .prepare(
      `SELECT * FROM events
       WHERE date > ? OR (date = ? AND start IS NOT NULL AND COALESCE("end", start) > ?)
       ORDER BY date, COALESCE(start, '') LIMIT 1`,
    )
    .get(date, date, hm);
  return row ? plain<CalEvent>(row) : null;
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
