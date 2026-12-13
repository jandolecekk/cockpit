// The data audit: read-only checks for clutter and loose ends in the cockpit's data (likely
// duplicate people and topics, people and topics nobody mentions any more, quiet active projects,
// old undated tasks, waiting tasks nobody followed up, links to projects that no longer exist,
// context without a source). Every finding names what it is about and a fix Claude may PROPOSE;
// nothing here changes the database (the connection is put in query_only mode while it runs).
// Used by `npm run audit:data` (scripts/audit.ts), the MCP tool get_audit and the /audit skill.
import type { DatabaseSync } from "node:sqlite";
import { getDb, slugify, visibleContext, type EntityKind, type Task } from "./db.ts";
import { getConfig, localDate } from "./config.ts";
import { daysApart, idleSince } from "./stale.ts";
import { staleTasks } from "./stale-tasks.ts";

/** A person or topic not mentioned in this many days is quiet. */
export const ENTITY_QUIET_DAYS = 90;
/** An active project with no context, task change or session in this many days is quiet. */
export const PROJECT_QUIET_DAYS = 30;
/** An open task without a due date, untouched for more than this many days, is old (the rule of lib/stale.ts with a longer span). */
export const OLD_UNDATED_DAYS = 60;
/** A waiting task with no follow-up date ahead and untouched for this many days or more has been forgotten. */
export const WAITING_QUIET_DAYS = 14;
/** Two names of the same kind this similar (0–1, edit distance of their folded forms) may be one. */
export const SIMILAR_NAME_MIN = 0.85;
/** Folded names shorter than this are not compared for similarity: short names differ by a letter too easily. */
export const SIMILAR_NAME_MIN_LENGTH = 5;
/** How many findings of each kind a report lists by default (the counts always cover all). */
export const AUDIT_LIMIT = 50;
/** Most items one finding lists (a missing project can have hundreds of context items); `item_count` has them all. */
export const AUDIT_MAX_ITEMS = 20;

export const FINDING_KINDS = [
  "duplicate_entity",
  "entity_never_mentioned",
  "entity_quiet",
  "project_quiet",
  "task_old_undated",
  "task_waiting_stale",
  "task_missing_project",
  "context_missing_project",
  "context_no_source",
] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];

/**
 * Why two people or topics look like one: the same folded name, one answers to the other's name,
 * a bare first name, or a near spelling ("similar": the weakest; each such merge needs its own yes).
 */
export type DuplicateReason = "same_name" | "alias" | "first_name" | "similar";

/** What a finding is about. `kind`: an entity's kind (person, topic) or a context item's kind; `project`: a task's project; `waiting_on`: who a waiting task waits on. */
export type AuditRef = { type: "entity" | "project" | "task" | "context"; id: number | string; name: string; kind?: string; project?: string; waiting_on?: string };

/**
 * A fix to propose. `tool` is the MCP tool that applies it (null: nothing to apply, only to look
 * at); `args` are its arguments. A drop carries no evidence here: the skill adds it, and
 * user_confirmed, only after the user said yes.
 */
export type AuditAction = {
  tool: "merge_entities" | "upsert_project" | "update_task" | null;
  args?: Record<string, unknown>;
  note: string;
};

export type Finding = {
  kind: FindingKind;
  /** At most AUDIT_MAX_ITEMS. */
  items: AuditRef[];
  /** How many items the finding is about in all, when `items` were cut or can be many (context_missing_project). */
  item_count?: number;
  reason?: DuplicateReason;
  /** Mentions of each entity in `items` (duplicates and quiet entities). */
  mentions?: number[];
  /** Whole days since the last mention, activity, change or creation the finding is about. */
  days?: number;
  /** The local date that `days` counts from. */
  since?: string;
  /** project_quiet: the project never had any activity; `since` is the day it was last edited. */
  never_active?: boolean;
  action: AuditAction;
};

export type AuditReport = {
  today: string;
  thresholds: {
    entity_quiet_days: number;
    project_quiet_days: number;
    old_undated_days: number;
    waiting_quiet_days: number;
    similar_name_min: number;
  };
  /** Findings of each kind, all of them (the lists may be cut to `limit`). */
  counts: Record<FindingKind, number>;
  total: number;
  /** Most findings listed per kind; null = all. */
  limit: number | null;
  findings: Finding[];
};

const plainAll = <T>(rows: unknown[]): T[] => rows.map((r) => ({ ...(r as object) }) as T);
const dayOf = (iso: string) => localDate(new Date(iso));

/** The config's `exclude` as project slugs, lower case (a folder name and its slug both count), as meeting prep reads it. */
function excludedProjects(): Set<string> {
  const list: unknown = getConfig().exclude;
  return new Set(
    (Array.isArray(list) ? list : []).filter((x): x is string => typeof x === "string" && !!x.trim()).flatMap((x) => [x.trim().toLowerCase(), slugify(x)]),
  );
}

// ---------- names ----------

/**
 * Levenshtein distance, or `max + 1` as soon as it must exceed `max` (only the band |i - j| <= max
 * is computed, and a row whose every cell is over `max` stops it).
 */
function editDistance(a: string, b: string, max = Math.max(a.length, b.length)): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const big = max + 1;
  let prev = new Array<number>(b.length + 1);
  let cur = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j <= max ? j : big;
  for (let i = 1; i <= a.length; i++) {
    const lo = Math.max(1, i - max);
    const hi = Math.min(b.length, i + max);
    cur.fill(big);
    cur[0] = i <= max ? i : big;
    let rowMin = cur[0];
    for (let j = lo; j <= hi; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur[j] = v > big ? big : v;
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return big;
    [prev, cur] = [cur, prev];
  }
  return Math.min(prev[b.length], big);
}

/** How alike two names are, 0–1, on their folded forms (case, accents and punctuation ignored, as slugify does). */
export function nameSimilarity(a: string, b: string): number {
  const x = slugify(a);
  const y = slugify(b);
  const len = Math.max(x.length, y.length);
  if (!len) return 0;
  return 1 - editDistance(x, y) / len;
}

/** Edits a pair of folded names of which the longer has `len` characters may differ by and still be "similar". */
const allowedEdits = (len: number) => Math.floor(len * (1 - SIMILAR_NAME_MIN) + 1e-9);

type EntityRow = { id: number; kind: EntityKind; slug: string; name: string; aliases: string | null; created_at: string; mentions: number; last_seen: string | null };

/** An entity with its name forms worked out once. */
type Prepared = EntityRow & {
  /** The name folded as slugify does. */
  folded: string;
  /** Every form it answers to: stored slug, folded name, folded aliases. */
  forms: string[];
  tokens: string[];
  /** The folded tokens in order, for "same words in another order". */
  sorted: string;
  /** The digit runs of the name ("q4", "v2", "2026"): names with different numbers are never similar. */
  digits: string;
  /** A bare first name as findEntity reads it: one word. */
  bare: boolean;
};

function prepare(e: EntityRow): Prepared {
  const folded = slugify(e.name);
  const aliases = (e.aliases || "").split(",").map((a) => a.trim()).filter(Boolean);
  const tokens = folded.split("-").filter(Boolean);
  return {
    ...e,
    folded,
    forms: [...new Set([e.slug, folded, ...aliases.map(slugify)].filter(Boolean))],
    tokens,
    sorted: [...tokens].sort().join(" "),
    digits: (folded.match(/\d+/g) || []).join(","),
    bare: e.name.trim().split(/\s+/).length === 1,
  };
}

/**
 * Two names that differ only by typos, word by word: the same number of words, and each pair of
 * words equal or one edit apart. For people, a word that only extends the other does not count
 * ("Jon"/"John" yes; "Jan"/"Jana", "Martin"/"Martina", "Novak"/"Novakova" no: usually other
 * people); for topics it does ("benchmark"/"benchmarks"). Topics that differ by a whole word
 * ("pricing review"/"hiring review") are other topics.
 */
function tokensClose(a: Prepared, b: Prepared): boolean {
  if (a.tokens.length !== b.tokens.length) return false;
  return a.tokens.every((x, i) => {
    const y = b.tokens[i];
    if (x === y) return true;
    if (a.kind === "person" && (x.startsWith(y) || y.startsWith(x))) return false;
    return editDistance(x, y, 1) <= 1;
  });
}

/** A near spelling of the same name: the same numbers, close enough overall and word by word. */
function similarSpelling(a: Prepared, b: Prepared): boolean {
  if (a.digits !== b.digits) return false;
  if (!tokensClose(a, b)) return false;
  const len = Math.max(a.folded.length, b.folded.length);
  return editDistance(a.folded, b.folded, allowedEdits(len)) <= allowedEdits(len) && nameSimilarity(a.name, b.name) >= SIMILAR_NAME_MIN;
}

/** A word and every form of it with one letter left out: two words one edit apart share at least one. */
function oneDeletions(w: string): string[] {
  const out = new Set([w]);
  for (let i = 0; i < w.length; i++) out.add(w.slice(0, i) + w.slice(i + 1));
  return [...out];
}

const pairKey = (a: Prepared, b: Prepared) => (a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`);

/** Every pair within each group, once. */
function pairsIn<T>(groups: Iterable<T[]>, add: (a: T, b: T) => void) {
  for (const g of groups) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) add(g[i], g[j]);
}

function groupBy<T>(list: T[], keys: (x: T) => string[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of list) {
    for (const k of keys(x)) {
      const g = m.get(k);
      if (g) g.push(x);
      else m.set(k, [x]);
    }
  }
  return m;
}

/**
 * The likely duplicate pairs among entities of one kind, each with its strongest reason. Same
 * folded name and shared forms come from maps (linear); a bare first name pairs with the only
 * full name it would resolve to (as findEntity in lib/db.ts does); "similar" is a near spelling
 * (names sorted by length, compared only while the lengths are close enough) or the same words
 * in another order (both names of several words).
 */
function duplicatePairs(list: Prepared[]): { a: Prepared; b: Prepared; reason: DuplicateReason }[] {
  const found = new Map<string, { a: Prepared; b: Prepared; reason: DuplicateReason }>();
  const add = (reason: DuplicateReason) => (a: Prepared, b: Prepared) => {
    if (a.id === b.id) return;
    const key = pairKey(a, b);
    if (!found.has(key)) found.set(key, { a, b, reason });
  };
  pairsIn(groupBy(list, (e) => [e.folded]).values(), add("same_name"));
  pairsIn(groupBy(list, (e) => e.forms).values(), add("alias"));
  if (list[0]?.kind === "person") {
    const fullByFirst = groupBy(
      list.filter((e) => !e.bare && e.tokens.length),
      (e) => [e.tokens[0]],
    );
    for (const bare of list.filter((e) => e.bare && e.tokens.length)) {
      const full = (fullByFirst.get(bare.tokens[0]) ?? []).filter((e) => e.id !== bare.id);
      if (full.length === 1) add("first_name")(bare, full[0]);
    }
  }
  pairsIn(groupBy(list.filter((e) => e.tokens.length > 1), (e) => [e.sorted]).values(), (a, b) => {
    if (a.folded !== b.folded) add("similar")(a, b);
  });
  // A near spelling has the same number of words and a first word at most one edit away, so only
  // names that share a one-deletion form of their first word are compared.
  const blocks = groupBy(
    list.filter((e) => e.folded.length >= SIMILAR_NAME_MIN_LENGTH && e.tokens.length),
    (e) => oneDeletions(e.tokens[0]).map((d) => `${e.tokens.length}:${d}`),
  ).values();
  for (const block of blocks) {
    const byLength = [...block].sort((x, y) => x.folded.length - y.folded.length);
    for (let i = 0; i < byLength.length; i++) {
      const a = byLength[i];
      for (let j = i + 1; j < byLength.length; j++) {
        const b = byLength[j];
        // Lengths only grow from here, and the gap grows faster than the edits allowed: stop.
        if (b.folded.length - a.folded.length > allowedEdits(b.folded.length)) break;
        if (found.has(pairKey(a, b))) continue;
        if (similarSpelling(a, b)) add("similar")(a, b);
      }
    }
  }
  return [...found.values()];
}

/** The pair's survivor: for a bare first name the full name; otherwise more mentions, then the fuller name, then the older entry. */
function mergeOrder(a: Prepared, b: Prepared, reason: DuplicateReason): [from: Prepared, into: Prepared] {
  if (reason !== "first_name" && a.mentions !== b.mentions) return a.mentions > b.mentions ? [b, a] : [a, b];
  if (a.tokens.length !== b.tokens.length) return a.tokens.length > b.tokens.length ? [b, a] : [a, b];
  if (a.mentions !== b.mentions) return a.mentions > b.mentions ? [b, a] : [a, b];
  return a.id < b.id ? [b, a] : [a, b];
}

const entityRef = (e: EntityRow): AuditRef => ({ type: "entity", id: e.id, name: e.name, kind: e.kind });

function entityFindings(db: DatabaseSync, today: string): Finding[] {
  const rows = plainAll<EntityRow>(
    db
      .prepare(
        `SELECT e.id, e.kind, e.slug, e.name, e.aliases, e.created_at,
           COUNT(c.id) AS mentions, MAX(c.ts) AS last_seen
         FROM entities e
         LEFT JOIN context_entities ce ON ce.entity_id = e.id
         LEFT JOIN context_items c ON c.id = ce.context_id AND ${visibleContext("c")}
         GROUP BY e.id ORDER BY e.kind, e.id`,
      )
      .all(),
  ).map((r) => prepare({ ...r, mentions: Number(r.mentions) }));

  const out: Finding[] = [];
  const reasonRank: Record<DuplicateReason, number> = { same_name: 0, alias: 1, first_name: 2, similar: 3 };
  const pairs = (["person", "topic"] as EntityKind[])
    .flatMap((kind) => duplicatePairs(rows.filter((r) => r.kind === kind)))
    .map(({ a, b, reason }) => {
      const [from, into] = mergeOrder(a, b, reason);
      return { from, into, reason };
    })
    .sort((x, y) => reasonRank[x.reason] - reasonRank[y.reason] || x.into.id - y.into.id || x.from.id - y.from.id);
  for (const { from, into, reason } of pairs) {
    out.push({
      kind: "duplicate_entity",
      items: [entityRef(from), entityRef(into)],
      reason,
      mentions: [from.mentions, into.mentions],
      action: {
        tool: "merge_entities",
        args: { from_id: from.id, into_id: into.id },
        note:
          `Merge "${from.name}" into "${into.name}" only if they are the same ${from.kind}: its mentions move over and "${from.name}" stays findable as another name.` +
          (reason === "similar" ? " Only a similar spelling: ask about this pair on its own." : ""),
      },
    });
  }

  for (const e of rows.filter((r) => r.mentions === 0)) {
    out.push({
      kind: "entity_never_mentioned",
      items: [entityRef(e)],
      mentions: [0],
      days: daysApart(dayOf(e.created_at), today),
      since: dayOf(e.created_at),
      action: {
        tool: null,
        note: `No context item mentions "${e.name}". If it is a duplicate, merge it; otherwise it can stay (nothing is deleted).`,
      },
    });
  }

  const quiet = rows
    .filter((r) => r.mentions > 0 && r.last_seen)
    .map((r) => ({ e: r, since: dayOf(r.last_seen!) }))
    .map((x) => ({ ...x, days: daysApart(x.since, today) }))
    .filter((x) => x.days > ENTITY_QUIET_DAYS)
    .sort((a, b) => b.days - a.days || a.e.id - b.e.id);
  for (const { e, since, days } of quiet) {
    out.push({
      kind: "entity_quiet",
      items: [entityRef(e)],
      mentions: [e.mentions],
      days,
      since,
      action: { tool: null, note: `Not mentioned for ${days} days. Nothing to fix; worth knowing (left the team, a finished topic).` },
    });
  }
  return out;
}

// ---------- projects ----------

function projectFindings(db: DatabaseSync, today: string, excluded: Set<string>): Finding[] {
  const rows = plainAll<{ slug: string; name: string; updated_at: string; last_activity: string | null; ctx: string | null; task: string | null; session: string | null }>(
    db
      .prepare(
        `SELECT p.slug, p.name, p.updated_at, p.last_activity,
           (SELECT MAX(c.ts) FROM context_items c
              WHERE ${visibleContext("c")} AND (c.project = p.slug OR c.id IN (SELECT cp.context_id FROM context_projects cp WHERE cp.project = p.slug))) AS ctx,
           (SELECT MAX(MAX(t.created_at, t.updated_at, COALESCE(t.done_at, ''))) FROM tasks t WHERE t.project = p.slug) AS task,
           (SELECT MAX(s.updated_at) FROM sessions s WHERE s.project = p.slug) AS session
         FROM projects p WHERE p.status = 'active' ORDER BY p.slug`,
      )
      .all(),
  );
  const out: Finding[] = [];
  for (const p of rows) {
    // A project the config keeps out of the cockpit is not ours to pause.
    if (excluded.has(p.slug.toLowerCase())) continue;
    const seen = [p.last_activity, p.ctx, p.task, p.session].filter((v): v is string => !!v).map(dayOf);
    // A project with no activity at all counts from when it was last written (created or edited).
    const since = seen.length ? seen.sort().at(-1)! : dayOf(p.updated_at);
    const days = daysApart(since, today);
    if (days <= PROJECT_QUIET_DAYS) continue;
    out.push({
      kind: "project_quiet",
      items: [{ type: "project", id: p.slug, name: p.name }],
      days,
      since,
      ...(seen.length ? {} : { never_active: true }),
      action: {
        tool: "upsert_project",
        args: { slug: p.slug, status: "paused" },
        note: `Active, but nothing happened for ${days} days. Pause it (or set status "done" if it is finished); its history stays.`,
      },
    });
  }
  return out.sort((a, b) => b.days! - a.days!);
}

/** Re-create a missing project (`note` says so), unless the config excludes it: then nothing to apply. */
function recreate(slug: string, excluded: Set<string>, note: string): AuditAction {
  if (excluded.has(slug.toLowerCase())) {
    return { tool: null, note: `Project "${slug}" does not exist and is on the config's exclude list: do not re-create it. Leave it, or move what points at it.` };
  }
  return { tool: "upsert_project", args: { slug, name: slug }, note };
}

// ---------- tasks ----------

const taskRef = (t: Pick<Task, "id" | "title" | "project">): AuditRef => ({ type: "task", id: t.id, name: t.title, ...(t.project ? { project: t.project } : {}) });

function taskFindings(db: DatabaseSync, today: string, excluded: Set<string>): Finding[] {
  const out: Finding[] = [];
  for (const t of staleTasks(today, OLD_UNDATED_DAYS, db)) {
    out.push({
      kind: "task_old_undated",
      items: [taskRef(t)],
      days: t.age,
      since: localDate(new Date(t.updated_at > t.created_at ? t.updated_at : t.created_at)),
      action: {
        tool: "update_task",
        args: { id: t.id, status: "dropped" },
        note: `Open, no due date, untouched for ${t.age} days. Give it a due date if it still matters, or drop it.`,
      },
    });
  }

  // Waiting with no follow-up date ahead (none, or one that passed) and untouched for a while:
  // a nudge or a reply would have changed it (lib/waiting.ts), so nobody followed it up.
  const waiting = plainAll<Task>(db.prepare("SELECT * FROM tasks WHERE status = 'waiting' AND (due IS NULL OR due < ?) ORDER BY id").all(today));
  const stale = waiting
    .map((t) => {
      const since = idleSince(dayOf(t.created_at), t.updated_at ? dayOf(t.updated_at) : null);
      return { t, since, days: daysApart(since, today) };
    })
    .filter((x) => x.days >= WAITING_QUIET_DAYS)
    .sort((a, b) => b.days - a.days || a.t.id - b.t.id);
  for (const { t, since, days } of stale) {
    out.push({
      kind: "task_waiting_stale",
      items: [{ ...taskRef(t), ...(t.waiting_on ? { waiting_on: t.waiting_on } : {}) }],
      days,
      since,
      action: {
        tool: "update_task",
        args: { id: t.id, status: "dropped" },
        note: `Waiting${t.waiting_on ? ` on ${t.waiting_on}` : ""} for ${days} days with no follow-up. Nudge again (set a new follow-up date), mark the reply, or give up (drop).`,
      },
    });
  }

  const orphans = plainAll<Task>(
    db.prepare("SELECT * FROM tasks WHERE project IS NOT NULL AND project != '' AND project NOT IN (SELECT slug FROM projects) ORDER BY id").all(),
  );
  for (const t of orphans) {
    out.push({
      kind: "task_missing_project",
      items: [{ type: "task", id: t.id, name: t.title }, { type: "project", id: t.project!, name: t.project! }],
      action: recreate(t.project!, excluded, `Task #${t.id} points at project "${t.project}", which does not exist. Re-create the project, or move the task to another project with update_task.`),
    });
  }
  return out;
}

// ---------- context ----------

function contextFindings(db: DatabaseSync, excluded: Set<string>): Finding[] {
  const out: Finding[] = [];
  const orphans = plainAll<{ id: number; title: string; project: string }>(
    db
      .prepare(
        `SELECT id, title, project FROM context_items WHERE ${visibleContext()} AND project IS NOT NULL AND project != '' AND project NOT IN (SELECT slug FROM projects)
         UNION
         SELECT c.id, c.title, cp.project FROM context_projects cp JOIN context_items c ON c.id = cp.context_id
           WHERE ${visibleContext("c")} AND cp.project NOT IN (SELECT slug FROM projects)
         ORDER BY project, id`,
      )
      .all(),
  );
  // One finding per missing project, with the items that point at it (the first AUDIT_MAX_ITEMS - 1, and the count).
  const byProject = new Map<string, Map<number, string>>();
  for (const r of orphans) {
    const items = byProject.get(r.project) ?? new Map<number, string>();
    items.set(r.id, r.title);
    byProject.set(r.project, items);
  }
  for (const [slug, items] of byProject) {
    out.push({
      kind: "context_missing_project",
      items: [
        { type: "project", id: slug, name: slug },
        ...[...items].slice(0, AUDIT_MAX_ITEMS - 1).map(([id, title]) => ({ type: "context" as const, id, name: title })),
      ],
      item_count: items.size + 1,
      action: recreate(slug, excluded, `${items.size} context item(s) point at project "${slug}", which does not exist. Re-creating the project brings them back to its timeline.`),
    });
  }

  const unsourced = plainAll<{ id: number; title: string; project: string | null; kind: string; ts: string }>(
    db
      .prepare(
        `SELECT id, title, project, kind, ts FROM context_items
         WHERE ${visibleContext()} AND (source_ref IS NULL OR TRIM(source_ref) = '') AND (url IS NULL OR TRIM(url) = '')
         ORDER BY ts DESC, id DESC`,
      )
      .all(),
  );
  for (const c of unsourced) {
    out.push({
      kind: "context_no_source",
      items: [{ type: "context", id: c.id, name: c.title, kind: c.kind }],
      since: dayOf(c.ts),
      action: {
        tool: null,
        note: `Context item #${c.id} has no source (no source_ref, no link). Every item should carry one; never invent it. Ask where it came from, or leave it.`,
      },
    });
  }
  return out;
}

// ---------- the report ----------

/**
 * Run every check and return the findings, grouped in FINDING_KINDS order. `limit` cuts each
 * kind's list (default AUDIT_LIMIT, null = all; counts still cover all). `db` defaults to the
 * shared connection; scripts/audit.ts passes one opened read-only. Read-only either way: the
 * connection is taken once and switched to query_only while the checks run (and back, also when
 * one throws), so a write by mistake fails instead of changing data.
 */
export function runAudit(opts: { today?: string; limit?: number | null; db?: DatabaseSync } = {}): AuditReport {
  const today = opts.today ?? localDate();
  const limit = opts.limit === undefined ? AUDIT_LIMIT : opts.limit === null ? null : Math.max(0, Math.floor(opts.limit));
  const db = opts.db ?? getDb();
  const excluded = excludedProjects();
  const was = Number((db.prepare("PRAGMA query_only").get() as { query_only: number }).query_only);
  if (!was) db.exec("PRAGMA query_only = ON");
  let all: Finding[];
  try {
    all = [...entityFindings(db, today), ...projectFindings(db, today, excluded), ...taskFindings(db, today, excluded), ...contextFindings(db, excluded)];
  } finally {
    if (!was) db.exec("PRAGMA query_only = OFF");
  }
  const counts = Object.fromEntries(FINDING_KINDS.map((k) => [k, 0])) as Record<FindingKind, number>;
  for (const f of all) counts[f.kind]++;
  const findings = FINDING_KINDS.flatMap((k) => all.filter((f) => f.kind === k).slice(0, limit ?? undefined));
  return {
    today,
    thresholds: {
      entity_quiet_days: ENTITY_QUIET_DAYS,
      project_quiet_days: PROJECT_QUIET_DAYS,
      old_undated_days: OLD_UNDATED_DAYS,
      waiting_quiet_days: WAITING_QUIET_DAYS,
      similar_name_min: SIMILAR_NAME_MIN,
    },
    counts,
    total: all.length,
    limit,
    findings,
  };
}
