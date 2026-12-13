// "From the last meeting": for an upcoming event, the previous occurrence(s) of the same meeting
// (their notes are context items of kind `meeting`) and the tasks that came out of them: what the
// user still owes, what the others still owe, what was done since. Computed on read from what the
// cockpit holds, no model call. The matching is pure and strict: when it is not clear that two
// meetings are the same one, nothing is shown.
import { getConfig } from "./config.ts";
import { eventWindow, toMin } from "./events.ts";
import { getDb, slugify, type CalEvent, type ContextItem, type Task } from "./db.ts";
import { sourceUrl } from "./links.ts";

/** Earlier occurrences whose open tasks are carried over. */
const OCCURRENCES = 4;
const SHOWN = 5;
/** How many of the latest meeting notes with these people are looked at. */
const CANDIDATES = 60;

export type CarryMatch = "series" | "title" | "people";
export type CarryTask = Pick<Task, "id" | "title" | "project" | "status" | "priority" | "due" | "waiting_on" | "updated_at" | "done_at"> & {
  /** The meeting notes the task came from: the context item's id and local date. */
  from: { id: number; date: string };
};
export type FromLastTime = {
  /** The latest earlier occurrence: its notes item, local date and a safe link when it has one. */
  previous: { id: number; ts: string; date: string; title: string; project: string | null; source_ref: string | null; url: string | null };
  /** Why it counts as the same meeting. */
  match: CarryMatch;
  /** Open tasks from the last occurrences that are the user's to do. */
  youOwe: CarryTask[];
  /** Tasks from the last occurrences where the user waits on someone. */
  theyOwe: CarryTask[];
  /** Tasks from the latest occurrence completed since. */
  doneSince: CarryTask[];
  /** How many there are in all; the lists hold the first five. */
  counts: { youOwe: number; theyOwe: number; doneSince: number };
};

// ---------- titles ----------

/** Words that say how often a meeting is held: not part of what it is called. */
const NOISE = new Set(
  `weekly biweekly daily monthly quarterly fortnightly recurring regular series
   tydenni mesicni denni pravidelny pravidelna pravidelne`.split(/\s+/),
);
/** Words that name no particular meeting: a title made only of these says nothing about which one it is. */
const GENERIC = new Set(
  `oneonone sync meeting meet call catch up catchup check in checkin stand standup status update updates chat touch base touchpoint
   team intro quick follow followup coffee session talk discussion with and the a s x vs
   schuzka schuzky porada hovor synchronizace stav kava`.split(/\s+/),
);

const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DAY_NO = "\\d{1,2}(?:st|nd|rd|th)?";
/** A date: 2026-12-01, "1.12." or "1. 12. 2026" (not a version such as 1.2.3), "3 Dec", "December 3rd 2026". A month name alone is a word. */
const DATES = new RegExp(
  `\\b\\d{4}-\\d{1,2}-\\d{1,2}\\b|\\b\\d{1,2}\\.\\s?\\d{1,2}\\.(?:\\s?\\d{4}\\b|(?!\\s?\\d))|\\b(?:${DAY_NO}\\s+(?:${MONTH})|(?:${MONTH})\\s+${DAY_NO})\\b(?:,?\\s+\\d{4}\\b)?`,
  "g",
);
/** A counter at the end of a title: "#12", "week 49", a number standing on its own (not the "1" of "5.1"). */
const COUNTER = /(?:#\s*\d+|(?:^|[^\p{L}\p{N}])(?:week|wk|w|kw|cw|tyden)\s*\d+|(?:^|[^\p{L}\p{N}.])\d+)$/u;

/** The words of a lower-case text without dates, the counters at its end and recurrence words. */
function nameWords(text: string): string {
  let s = text.replace(/\b1\s*(?:[:\-/]|on|to|x)\s*1\b/g, " oneonone ").replace(DATES, " ");
  for (;;) {
    const cut = s.replace(/[^\p{L}\p{N}]+$/u, "");
    const next = cut.replace(COUNTER, "");
    if (next === s) break;
    s = next;
  }
  return s
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !NOISE.has(w))
    .join(" ");
}

/**
 * A meeting title reduced to what it is called: lower case, without accents, dates, recurrence
 * words ("weekly") and the counter at its end ("#12", "week 49", a trailing "12"). Text in
 * brackets is read the same way, so "(weekly)" and "(#12)" go and "(Acme)" stays. Numbers inside
 * a title stay: "Phase 1 kickoff" is not "Phase 2 kickoff". "1:1", "1-1" and "1 on 1" read the
 * same. Two occurrences of one meeting give the same key.
 */
export function titleKey(title: string): string {
  const s = title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[([{]([^)\]}]*)[)\]}]/g, (_, inner: string) => ` ${nameWords(inner)} `);
  return nameWords(s);
}

/** A key that names no particular meeting ("sync", "1:1", "weekly catch-up", nothing at all). */
export function isGenericKey(key: string): boolean {
  return key.split(" ").every((w) => !w || GENERIC.has(w));
}

// ---------- matching ----------

export type CarryEvent = {
  /** The event's title key. */
  key: string;
  /** The known people in the event (the user left out). */
  people: Set<number>;
  /** Attendees the cockpit does not know: they count as people the earlier meeting did not have. */
  unknown: number;
  /** Earlier events of the same series: the day and the time each was held. */
  series: { date: string; start: string | null; end: string | null }[];
  /** How many of `people` are certainly not the user (default: all of them). */
  others?: number;
  /** The group the `people` rule needs (default 2; one more when the cockpit cannot tell who the user is). */
  minOthers?: number;
};

/** Notes count as an event's own when they start within this many minutes of its start..end. */
const SERIES_MARGIN_MIN = 15;

/** How much two attendee sets are the same: shared people over everyone in either (0–1). */
export function attendeeOverlap(event: Pick<CarryEvent, "people" | "unknown">, itemPeople: number[]): number {
  const theirs = new Set(itemPeople);
  let shared = 0;
  for (const id of theirs) if (event.people.has(id)) shared++;
  const union = event.people.size + event.unknown + (theirs.size - shared);
  return union ? shared / union : 0;
}

/**
 * Is this earlier meeting an occurrence of the event's meeting, and on what ground?
 * - `series`: an earlier event of the same series was held that day, and the notes are its own:
 *   they have the same title, or they start during that event (15 minutes either side) with at
 *   least half of the same people. Another meeting on the same day is not part of the series.
 * - `title`: the same title key and at least half of the same people; a generic title ("Sync",
 *   "1:1") needs nearly the same people (0.8).
 * - `people`: exactly the same people, when the titles do not say otherwise: both are generic
 *   ("1:1" and "Catch-up"), or one is and the group is two or more others. Two meetings with
 *   different real names are two meetings, whoever is in them, and one person alone is too thin
 *   a ground to tie a named meeting to a generic one.
 * Without a shared person it is never the same meeting.
 */
export function matchOccurrence(event: CarryEvent, item: { key: string; people: number[]; date: string; hm: string }): CarryMatch | null {
  const overlap = attendeeOverlap(event, item.people);
  if (overlap === 0) return null;
  const sameTitle = !!event.key && event.key === item.key;
  const at = toMin(item.hm);
  const inSeries = event.series.some((o) => {
    if (o.date !== item.date) return false;
    if (sameTitle) return true;
    const w = eventWindow(o);
    return !!w && at !== null && overlap >= 0.5 && at >= w.start - SERIES_MARGIN_MIN && at <= w.end + SERIES_MARGIN_MIN;
  });
  if (inSeries) return "series";
  const generic = isGenericKey(event.key);
  if (event.key === item.key && overlap >= (generic ? 0.8 : 0.5)) return "title";
  const itemGeneric = isGenericKey(item.key);
  const group = (event.others ?? event.people.size) >= (event.minOthers ?? 2);
  if (overlap === 1 && ((generic && itemGeneric) || ((generic || itemGeneric) && group))) return "people";
  return null;
}

const RANK: Record<CarryMatch, number> = { series: 0, title: 1, people: 2 };

export type CarryCandidate = Pick<ContextItem, "id" | "ts" | "title" | "project" | "source_ref" | "url"> & {
  /** Ids of the people the notes are tagged with. */
  people: number[];
  /** Local date and time of the meeting. */
  date: string;
  hm: string;
};

/**
 * The earlier occurrences of the event's meeting among the candidates, newest first. Only the
 * strongest ground found counts (a series beats a title, a title beats the same people), so a
 * different meeting with the same people does not get in the way of the real previous one.
 */
export function previousOccurrences(
  event: CarryEvent & { date: string; start: string | null },
  candidates: CarryCandidate[],
): { match: CarryMatch; items: CarryCandidate[] } | null {
  const before = `${event.date}T${event.start || "00:00"}`;
  const hits = candidates
    .filter((c) => `${c.date}T${c.hm}` < before)
    .map((c) => ({ c, match: matchOccurrence(event, { key: titleKey(c.title), people: c.people, date: c.date, hm: c.hm }) }))
    .filter((x): x is { c: CarryCandidate; match: CarryMatch } => !!x.match);
  if (!hits.length) return null;
  const best = hits.reduce((m, x) => (RANK[x.match] < RANK[m] ? x.match : m), hits[0].match);
  const items = hits
    .filter((x) => x.match === best)
    .map((x) => x.c)
    .sort((a, b) => b.ts.localeCompare(a.ts) || b.id - a.id)
    .slice(0, OCCURRENCES);
  return { match: best, items };
}

/** The meeting a task came from: its source_ref is the notes' own, or that plus "#…" (one action item). */
const refOf = (t: Pick<Task, "source_ref">) => (t.source_ref ? [t.source_ref, t.source_ref.split("#")[0]] : []);

/**
 * Put "from the last meeting" together. `tasks` are the tasks whose source is one of the
 * occurrences (any status; others are ignored). Dropped tasks are left out; a waiting task is
 * the others' to deliver, any other open task is the user's.
 */
export function assembleCarry(found: { match: CarryMatch; items: CarryCandidate[] }, tasks: Task[]): FromLastTime {
  const [latest] = found.items;
  const byRef = new Map<string, CarryCandidate>();
  // Newest first: when two occurrences share a ref, the task belongs to the later one.
  for (const c of [...found.items].reverse()) if (c.source_ref) byRef.set(c.source_ref, c);
  const youOwe: CarryTask[] = [];
  const theyOwe: CarryTask[] = [];
  const doneSince: CarryTask[] = [];
  for (const t of tasks) {
    const from = refOf(t).map((r) => byRef.get(r)).find(Boolean);
    if (!from) continue;
    const row: CarryTask = {
      id: t.id,
      title: t.title,
      project: t.project,
      status: t.status,
      priority: t.priority,
      due: t.due,
      waiting_on: t.waiting_on,
      updated_at: t.updated_at,
      done_at: t.done_at,
      from: { id: from.id, date: from.date },
    };
    if (t.status === "waiting") theyOwe.push(row);
    else if (t.status === "todo" || t.status === "doing") youOwe.push(row);
    else if (t.status === "done" && from.id === latest.id && (!t.done_at || t.done_at >= latest.ts)) doneSince.push(row);
  }
  const byDue = (a: CarryTask, b: CarryTask) => (a.due || "9999").localeCompare(b.due || "9999") || a.priority - b.priority || a.id - b.id;
  youOwe.sort(byDue);
  theyOwe.sort(byDue);
  doneSince.sort((a, b) => (b.done_at || "").localeCompare(a.done_at || "") || b.id - a.id);
  return {
    previous: { id: latest.id, ts: latest.ts, date: latest.date, title: latest.title, project: latest.project, source_ref: latest.source_ref, url: sourceUrl(latest) },
    match: found.match,
    youOwe: youOwe.slice(0, SHOWN),
    theyOwe: theyOwe.slice(0, SHOWN),
    doneSince: doneSince.slice(0, SHOWN),
    counts: { youOwe: youOwe.length, theyOwe: theyOwe.length, doneSince: doneSince.length },
  };
}

/** Is there a task to show (otherwise only the link to the last notes is worth a line). */
export function hasCarryTasks(c: FromLastTime | null | undefined): boolean {
  return !!c && c.counts.youOwe + c.counts.theyOwe + c.counts.doneSince > 0;
}

// ---------- queries (read-only) ----------

const plain = <T>(row: unknown): T => ({ ...(row as object) }) as T;
const marks = (list: unknown[]) => list.map(() => "?").join(",");
const likeEscape = (s: string) => s.replace(/[\\%_]/g, "\\$&");

/**
 * Which of these people is the user's own entry: named as the config's `userName` (or by that
 * first name, when the config holds only a first name) or carrying one of `userEmails`.
 */
function isUser(p: { name?: string; aliases?: string | null }, name: string, mails: string[]): boolean {
  const mine = slugify(name);
  const theirs = slugify(p.name || "");
  if (mine && theirs && (theirs === mine || (!mine.includes("-") && theirs.split("-")[0] === mine))) return true;
  const aliases = (p.aliases || "").split(",").map((a) => a.trim().toLowerCase());
  return mails.some((m) => aliases.includes(m));
}

/**
 * "From the last meeting" for one event: three small queries at most (the latest meeting notes
 * with these people, the other events with the same reference, the finished tasks of the last
 * occurrence), whatever the number of attendees or tasks. `openTasks` are the open tasks the prep
 * already loaded; `hidden` are the project slugs the config excludes, which never show.
 */
export function carryFor(
  event: CalEvent,
  people: { id: number; name?: string; aliases?: string | null }[],
  unknown: number,
  openTasks: Task[],
  hidden: string[],
): FromLastTime | null {
  if (!people.length) return null;
  const db = getDb();
  const cfg = getConfig();
  const tz = cfg.timezone;
  const ids = people.map((p) => p.id);
  // Which context items may be a previous occurrence. Every condition on context_items (alias c)
  // goes in this list: one more line here keeps a whole class of items out (e.g. hidden ones).
  const where = ["c.kind = 'meeting'", `c.id IN (SELECT context_id FROM context_entities WHERE entity_id IN (${marks(ids)}))`];
  const params: (string | number)[] = [...ids];
  if (hidden.length) {
    where.push(`(c.project IS NULL OR LOWER(c.project) NOT IN (${marks(hidden)}))`);
    params.push(...hidden);
  }
  const rows = db
    .prepare(
      `SELECT c.id, c.ts, c.title, c.project, c.source_ref, c.url,
              (SELECT GROUP_CONCAT(ce.entity_id) FROM context_entities ce JOIN entities e ON e.id = ce.entity_id
                WHERE ce.context_id = c.id AND e.kind = 'person') AS person_ids
       FROM context_items c
       WHERE ${where.join(" AND ")}
       ORDER BY c.ts DESC LIMIT ${CANDIDATES}`,
    )
    .all(...params)
    .map((r) => plain<Omit<CarryCandidate, "people" | "date" | "hm"> & { person_ids: string | null }>(r));
  if (!rows.length) return null;
  const candidates: CarryCandidate[] = [];
  for (const { person_ids, ...c } of rows) {
    const at = new Date(c.ts);
    if (Number.isNaN(at.getTime())) continue;
    candidates.push({
      ...c,
      people: String(person_ids || "").split(",").filter(Boolean).map(Number),
      date: at.toLocaleDateString("sv-SE", { timeZone: tz }),
      hm: at.toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
    });
  }
  // A series: the other events that carry the same reference as this one (a calendar that gives
  // every occurrence of a recurring meeting one id). A reference that events with different
  // titles share is something else (a meeting link, a room) and is not read as a series.
  const key = titleKey(event.title);
  let series: CarryEvent["series"] = [];
  if (event.source_ref) {
    const same = (
      db.prepare(`SELECT date, start, "end", title FROM events WHERE source_ref = ? AND id != ? ORDER BY date DESC LIMIT 120`).all(event.source_ref, event.id) as {
        date: string;
        start: string | null;
        end: string | null;
        title: string;
      }[]
    ).map((r) => plain<{ date: string; start: string | null; end: string | null; title: string }>(r));
    if (same.every((e) => titleKey(e.title) === key)) series = same.filter((e) => e.date < event.date);
  }
  // The user's own entry among the people is not one of "the others"; when the config does not
  // say who the user is, any of them might be, so the group has to be one larger.
  // "there" is the config's placeholder for a missing name ("Good morning, there"), not a name.
  const userName = (cfg.userName || "").trim().replace(/^there$/i, "");
  const userMails = (cfg.userEmails || []).map((m) => m.trim().toLowerCase()).filter(Boolean);
  const others = people.filter((p) => !isUser(p, userName, userMails)).length;
  const found = previousOccurrences(
    { key, people: new Set(ids), unknown, series, others, minOthers: userName || userMails.length ? 2 : 3, date: event.date, start: event.start },
    candidates,
  );
  if (!found) return null;
  const latestRef = found.items[0].source_ref;
  let done: Task[] = [];
  if (latestRef) {
    done = db
      .prepare(`SELECT * FROM tasks WHERE status = 'done' AND (source_ref = ? OR source_ref LIKE ? ESCAPE '\\') ORDER BY done_at DESC LIMIT 200`)
      .all(latestRef, `${likeEscape(latestRef)}#%`)
      .map((r) => plain<Task>(r))
      .filter((t) => !t.project || !hidden.includes(t.project.toLowerCase()));
  }
  return assembleCarry(found, [...openTasks, ...done]);
}
