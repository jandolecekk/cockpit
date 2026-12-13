// The data audit: read-only checks for clutter and loose ends in the cockpit's data (likely
// duplicate people and topics, people and topics nobody mentions any more, quiet active projects,
// old undated tasks, waiting tasks nobody followed up, links to projects that no longer exist,
// context without a source). Every finding names what it is about and a fix Claude may PROPOSE;
// nothing here changes the database (the connection is put in query_only mode while it runs).
// Used by `npm run audit:data` (scripts/audit.ts), the MCP tool get_audit and the /audit skill.
import { getDb, slugify, titleSimilarity, visibleContext, type EntityKind, type Task } from "./db.ts";
import { localDate } from "./config.ts";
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
/** Two names of the same kind this similar (0–1, edit distance of their folded forms) are likely one. */
export const SIMILAR_NAME_MIN = 0.85;
/** Folded names shorter than this are not compared for similarity: short names differ by a letter too easily. */
export const SIMILAR_NAME_MIN_LENGTH = 5;
/** How many findings of each kind a report lists by default (the counts always cover all). */
export const AUDIT_LIMIT = 50;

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

/** Why two people or topics look like one: same folded name, one answers to the other's name, a bare first name, or a near-identical spelling. */
export type DuplicateReason = "same_name" | "alias" | "first_name" | "similar";

/** What a finding is about. `kind`: an entity's kind (person, topic) or a context item's kind; `project`: a task's project; `waiting_on`: who a waiting task waits on. */
export type AuditRef = { type: "entity" | "project" | "task" | "context"; id: number | string; name: string; kind?: string; project?: string; waiting_on?: string };

/** A fix to propose. `tool` is the MCP tool that applies it (null: nothing to apply, only to look at); `args` are its arguments. */
export type AuditAction = {
  tool: "merge_entities" | "upsert_project" | "update_task" | null;
  args?: Record<string, unknown>;
  note: string;
};

export type Finding = {
  kind: FindingKind;
  items: AuditRef[];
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

// ---------- names ----------

/** Levenshtein distance (two rows). */
function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** How alike two names are, 0–1, on their folded forms (case, accents and punctuation ignored, as slugify does). */
export function nameSimilarity(a: string, b: string): number {
  const x = slugify(a);
  const y = slugify(b);
  const len = Math.max(x.length, y.length);
  if (!len) return 0;
  return 1 - editDistance(x, y) / len;
}

type EntityRow = { id: number; kind: EntityKind; slug: string; name: string; aliases: string | null; created_at: string; mentions: number; last_seen: string | null };

const aliasesOf = (e: Pick<EntityRow, "aliases">) => (e.aliases || "").split(",").map((a) => a.trim()).filter(Boolean);
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const firstToken = (s: string) => slugify(s).split("-")[0];

/**
 * Is this pair of the same kind likely one person or topic, and why? The same folded name; one
 * answering to the other's name (its stored slug or one of its other names, e.g. a former name);
 * for people a bare first name and the one full name it would resolve to (as findEntity in
 * lib/db.ts does, so `firstNameOf` holds the unique matches); or a near-identical spelling.
 */
function duplicateReason(a: EntityRow, b: EntityRow, firstNameOf: Map<number, number>): DuplicateReason | null {
  const na = slugify(a.name);
  const nb = slugify(b.name);
  if (na === nb) return "same_name";
  const forms = (e: EntityRow) => new Set([e.slug, slugify(e.name), ...aliasesOf(e).map(slugify)].filter(Boolean));
  const fa = forms(a);
  for (const f of forms(b)) if (fa.has(f)) return "alias";
  if (firstNameOf.get(a.id) === b.id || firstNameOf.get(b.id) === a.id) return "first_name";
  if (Math.min(na.length, nb.length) >= SIMILAR_NAME_MIN_LENGTH) {
    const allowed = Math.floor(Math.max(na.length, nb.length) * (1 - SIMILAR_NAME_MIN));
    if (Math.abs(na.length - nb.length) <= allowed && nameSimilarity(a.name, b.name) >= SIMILAR_NAME_MIN) return "similar";
  }
  // The same words in another order ("Novak Anna", "benchmarks pricing").
  if (words(a.name).length > 1 && titleSimilarity(a.name, b.name) === 1) return "similar";
  return null;
}

/** The pair's survivor: more mentions; then the fuller name; then the older entry. */
function mergeOrder(a: EntityRow, b: EntityRow, reason: DuplicateReason): [from: EntityRow, into: EntityRow] {
  if (reason !== "first_name" && a.mentions !== b.mentions) return a.mentions > b.mentions ? [b, a] : [a, b];
  const wa = words(a.name).length;
  const wb = words(b.name).length;
  if (wa !== wb) return wa > wb ? [b, a] : [a, b];
  if (a.mentions !== b.mentions) return a.mentions > b.mentions ? [b, a] : [a, b];
  return a.id < b.id ? [b, a] : [a, b];
}

const entityRef = (e: EntityRow): AuditRef => ({ type: "entity", id: e.id, name: e.name, kind: e.kind });

function entityFindings(today: string): Finding[] {
  const rows = plainAll<EntityRow>(
    getDb()
      .prepare(
        `SELECT e.id, e.kind, e.slug, e.name, e.aliases, e.created_at,
           COUNT(c.id) AS mentions, MAX(c.ts) AS last_seen
         FROM entities e
         LEFT JOIN context_entities ce ON ce.entity_id = e.id
         LEFT JOIN context_items c ON c.id = ce.context_id AND ${visibleContext("c")}
         GROUP BY e.id ORDER BY e.kind, e.id`,
      )
      .all(),
  ).map((r) => ({ ...r, mentions: Number(r.mentions) }));

  const out: Finding[] = [];
  const reasonRank: Record<DuplicateReason, number> = { same_name: 0, alias: 1, first_name: 2, similar: 3 };
  const pairs: { from: EntityRow; into: EntityRow; reason: DuplicateReason }[] = [];
  for (const kind of ["person", "topic"] as EntityKind[]) {
    const list = rows.filter((r) => r.kind === kind);
    // A bare first name and the only full name that starts with it ("Anna" ↔ "Anna Novak").
    const firstNameOf = new Map<number, number>();
    if (kind === "person") {
      for (const bare of list.filter((e) => words(e.name).length === 1)) {
        const full = list.filter((e) => e.id !== bare.id && words(e.name).length > 1 && firstToken(e.name) === firstToken(bare.name));
        if (full.length === 1) firstNameOf.set(bare.id, full[0].id);
      }
    }
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const reason = duplicateReason(list[i], list[j], firstNameOf);
        if (!reason) continue;
        const [from, into] = mergeOrder(list[i], list[j], reason);
        pairs.push({ from, into, reason });
      }
    }
  }
  pairs.sort((x, y) => reasonRank[x.reason] - reasonRank[y.reason] || x.into.id - y.into.id || x.from.id - y.from.id);
  for (const { from, into, reason } of pairs) {
    out.push({
      kind: "duplicate_entity",
      items: [entityRef(from), entityRef(into)],
      reason,
      mentions: [from.mentions, into.mentions],
      action: {
        tool: "merge_entities",
        args: { from_id: from.id, into_id: into.id },
        note: `Merge "${from.name}" into "${into.name}" if they are the same ${from.kind}: its mentions move over and "${from.name}" stays findable as another name.`,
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

function projectFindings(today: string): Finding[] {
  const db = getDb();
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

// ---------- tasks ----------

const taskRef = (t: Pick<Task, "id" | "title" | "project">): AuditRef => ({ type: "task", id: t.id, name: t.title, ...(t.project ? { project: t.project } : {}) });

function taskFindings(today: string): Finding[] {
  const db = getDb();
  const out: Finding[] = [];
  for (const t of staleTasks(today, OLD_UNDATED_DAYS)) {
    out.push({
      kind: "task_old_undated",
      items: [taskRef(t)],
      days: t.age,
      since: localDate(new Date(t.updated_at > t.created_at ? t.updated_at : t.created_at)),
      action: {
        tool: "update_task",
        args: { id: t.id, status: "dropped", evidence: "user asked in this session (data audit)" },
        note: `Open, no due date, untouched for ${t.age} days. Give it a due date if it still matters, or drop it.`,
      },
    });
  }

  // Waiting with no follow-up date ahead (none, or one that passed) and untouched for a while:
  // a nudge or a reply would have changed it (lib/waiting.ts), so nobody followed it up.
  const waiting = plainAll<Task>(db.prepare("SELECT * FROM tasks WHERE status = 'waiting' AND (due IS NULL OR due <= ?) ORDER BY id").all(today));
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
        args: { id: t.id, status: "dropped", evidence: "user asked in this session (data audit): no reply" },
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
      action: {
        tool: "upsert_project",
        args: { slug: t.project, name: t.project },
        note: `Task #${t.id} points at project "${t.project}", which does not exist. Re-create the project, or move the task to another project with update_task.`,
      },
    });
  }
  return out;
}

// ---------- context ----------

function contextFindings(): Finding[] {
  const db = getDb();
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
  // One finding per missing project, with every item that points at it.
  const byProject = new Map<string, { id: number; title: string }[]>();
  for (const r of orphans) {
    const list = byProject.get(r.project) ?? [];
    if (!list.some((x) => x.id === r.id)) list.push({ id: r.id, title: r.title });
    byProject.set(r.project, list);
  }
  for (const [slug, items] of byProject) {
    out.push({
      kind: "context_missing_project",
      items: [{ type: "project", id: slug, name: slug }, ...items.map((i) => ({ type: "context" as const, id: i.id, name: i.title }))],
      action: {
        tool: "upsert_project",
        args: { slug, name: slug },
        note: `${items.length} context item(s) point at project "${slug}", which does not exist. Re-creating the project brings them back to its timeline.`,
      },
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
 * kind's list (default AUDIT_LIMIT, null = all; counts still cover all). Read-only: the shared connection is switched to
 * query_only for the duration, so a write by mistake fails instead of changing data.
 */
export function runAudit(opts: { today?: string; limit?: number | null } = {}): AuditReport {
  const today = opts.today ?? localDate();
  const limit = opts.limit === undefined ? AUDIT_LIMIT : opts.limit === null ? null : Math.max(0, Math.floor(opts.limit));
  const db = getDb();
  const was = Number((db.prepare("PRAGMA query_only").get() as { query_only: number }).query_only);
  if (!was) db.exec("PRAGMA query_only = ON");
  let all: Finding[];
  try {
    all = [...entityFindings(today), ...projectFindings(today), ...taskFindings(today), ...contextFindings()];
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
