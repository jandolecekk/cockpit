// Export your data: the database as one JSON document, the tasks as CSV, or a readable Markdown
// snapshot. Used by the CLI (scripts/export.ts) and the Settings page (app/api/export/route.ts).
// Only the database is read: nothing from cockpit.config.json (secrets, hosts, guard lists) and
// no app state goes into an export. Context items hidden by an undone sync are left out, as on
// every page (visibleContext). Plain erasable TypeScript, so the CLI runs it under Node directly.
import { getDb, toIso, visibleContext, type Task } from "./db.ts";
import { localDate, localHm } from "./config.ts";
import { dictionaryOf, lang, type Dict, type Language } from "./i18n.ts";
import { PROJECT_STATUS_LABEL, isProjectStatus } from "./project-edit.ts";
import { VERSION } from "./version.ts";

export type ExportFormat = "json" | "csv" | "md";
export const EXPORT_FORMATS: ExportFormat[] = ["json", "csv", "md"];

export function isExportFormat(v: unknown): v is ExportFormat {
  return typeof v === "string" && (EXPORT_FORMATS as string[]).includes(v);
}

export type ExportOptions = {
  /** CSV and Markdown: done tasks (Markdown: those of the last 30 days). Default true. JSON always has everything. */
  includeDone?: boolean;
  /** CSV and Markdown: dropped tasks (Markdown: those of the last 30 days). Default false. */
  includeDropped?: boolean;
  /** The moment of the export; tests pin it. */
  now?: Date;
  /** Markdown headings; default the configured language. */
  language?: Language;
};

/** How far back Markdown lists done and dropped tasks. */
export const RECENT_DAYS = 30;

// ---------- JSON ----------

type Row = Record<string, unknown>;

/**
 * Each table's columns in the order they are written. Columns a later version adds come after
 * these, sorted by name, so the key order never depends on how a database was migrated.
 */
const COLUMNS = {
  projects: ["slug", "name", "status", "color", "summary", "left_off", "next_step", "folder", "former_names", "updated_at", "last_activity"],
  tasks: ["id", "title", "status", "project", "priority", "due", "waiting_on", "notes", "source", "source_ref", "created_by", "reviewed", "created_at", "updated_at", "done_at", "sync_id"],
  task_events: ["id", "task_id", "ts", "actor", "kind", "old_value", "new_value", "sync_id"],
  context_items: ["id", "ts", "kind", "project", "title", "body", "people", "url", "source_ref", "created_at", "sync_id"],
  entities: ["id", "kind", "slug", "name", "aliases", "notes", "created_at", "updated_at"],
  context_entities: ["context_id", "entity_id"],
  context_projects: ["context_id", "project"],
  events: ["id", "date", "start", "end", "title", "attendees", "location", "source_ref"],
  briefs: ["date", "markdown", "created_at"],
  sync_runs: ["id", "started_at", "window_start", "window_end", "summary", "begun_at", "finished_at", "undone_at"],
  // Already UTC ISO 8601; not in TIMESTAMPS, where "start" and "end" would also catch events' times of day.
  work_blocks: ["id", "session_id", "project", "start", "end", "prompts"],
} as const;

type Table = keyof typeof COLUMNS;

/** Columns that hold a moment in time: written as UTC ISO 8601. Dates (YYYY-MM-DD) and times of day stay as they are. */
const TIMESTAMPS = new Set(["ts", "created_at", "updated_at", "done_at", "last_activity", "started_at", "window_start", "window_end", "begun_at", "finished_at", "undone_at"]);
/** Never exported: always null on what is exported (hidden items are left out). */
const OMIT = new Set(["hidden_at"]);

/**
 * A moment as UTC ISO 8601. The app writes every timestamp with a zone, so one without a zone
 * ("2026-12-01 09:00:00") comes from SQLite's own CURRENT_TIMESTAMP or a hand edit; SQLite's is UTC,
 * so it is read as UTC here on purpose. (toIso in lib/db.ts would read it in this machine's zone,
 * and the export would then depend on where it runs.)
 */
function isoValue(v: unknown): unknown {
  if (typeof v !== "string" || /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const zoneless = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(v.trim());
  return toIso(zoneless ? `${v.trim().replace(" ", "T")}Z` : v) ?? v;
}

function shape(table: Table, row: Row): Row {
  const known: readonly string[] = COLUMNS[table];
  const extra = Object.keys(row)
    .filter((k) => !known.includes(k) && !OMIT.has(k))
    .sort();
  const out: Row = {};
  for (const k of [...known, ...extra]) {
    const v = row[k] === undefined ? null : row[k];
    out[k] = TIMESTAMPS.has(k) ? isoValue(v) : v;
  }
  return out;
}

/**
 * Run the reads of one export in one read transaction, so it is a single snapshot: a link never
 * points at an item that another process added or hid between two queries.
 */
function snapshot<T>(fn: () => T): T {
  const db = getDb();
  if ((db as unknown as { isTransaction?: boolean }).isTransaction) return fn();
  db.exec("BEGIN");
  try {
    return fn();
  } finally {
    db.exec("COMMIT");
  }
}

function rows(table: Table, sql: string): Row[] {
  return getDb()
    .prepare(sql)
    .all()
    .map((r) => shape(table, { ...(r as Row) }));
}

export type CockpitExport = {
  format: "cockpit-export";
  format_version: 1;
  version: string;
  exported_at: string;
  projects: Row[];
  tasks: Row[];
  task_events: Row[];
  context_items: Row[];
  entities: Row[];
  context_entities: Row[];
  context_projects: Row[];
  events: Row[];
  briefs: Row[];
  sync_runs: Row[];
  work_blocks: Row[];
};

/** Everything in the database a person would call their data, as plain objects in a stable order. */
export function exportData(opts: Pick<ExportOptions, "now"> = {}): CockpitExport {
  const visible = visibleContext("c");
  return snapshot(() => ({
    format: "cockpit-export",
    format_version: 1,
    version: VERSION,
    exported_at: (opts.now ?? new Date()).toISOString(),
    projects: rows("projects", "SELECT * FROM projects ORDER BY slug"),
    tasks: rows("tasks", "SELECT * FROM tasks ORDER BY id"),
    task_events: rows("task_events", "SELECT * FROM task_events ORDER BY id"),
    context_items: rows("context_items", `SELECT * FROM context_items c WHERE ${visible} ORDER BY c.id`),
    entities: rows("entities", "SELECT * FROM entities ORDER BY id"),
    context_entities: rows(
      "context_entities",
      `SELECT ce.* FROM context_entities ce JOIN context_items c ON c.id = ce.context_id WHERE ${visible} ORDER BY ce.context_id, ce.entity_id`,
    ),
    context_projects: rows(
      "context_projects",
      `SELECT cp.* FROM context_projects cp JOIN context_items c ON c.id = cp.context_id WHERE ${visible} ORDER BY cp.context_id, cp.project`,
    ),
    events: rows("events", "SELECT * FROM events ORDER BY date, start, id"),
    briefs: rows("briefs", "SELECT * FROM briefs ORDER BY date"),
    sync_runs: rows("sync_runs", "SELECT * FROM sync_runs ORDER BY id"),
    work_blocks: rows("work_blocks", "SELECT * FROM work_blocks ORDER BY start, id"),
  }));
}

export function exportJson(opts: ExportOptions = {}): string {
  return JSON.stringify(exportData(opts), null, 2) + "\n";
}

// ---------- tasks for CSV and Markdown ----------

type ExportTask = Task & { project_name: string | null };

function exportTasks(opts: ExportOptions): ExportTask[] {
  const statuses = ["todo", "doing", "waiting"];
  if (opts.includeDone !== false) statuses.push("done");
  if (opts.includeDropped) statuses.push("dropped");
  return getDb()
    .prepare(
      `SELECT t.*, p.name AS project_name FROM tasks t LEFT JOIN projects p ON p.slug = t.project
       WHERE t.status IN (${statuses.map(() => "?").join(",")}) ORDER BY t.id`,
    )
    .all(...statuses)
    .map((r) => ({ ...(r as ExportTask) }));
}

// ---------- CSV ----------

export const CSV_COLUMNS = [
  "id",
  "title",
  "status",
  "project",
  "project_name",
  "priority",
  "due",
  "waiting_on",
  "created_by",
  "created_at",
  "updated_at",
  "done_at",
  "notes",
  "source",
  "source_ref",
] as const;

/**
 * One CSV field (RFC 4180): quoted when it holds a comma, a quote or a line break, quotes doubled.
 * A text that a spreadsheet would run as a formula (starts with =, +, -, @, a tab or a CR) gets a
 * leading apostrophe, so a task title collected from a message cannot become a formula.
 */
export function csvField(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The tasks as CSV: a header row, CRLF line ends, UTF-8 with a BOM so spreadsheet apps read diacritics. */
export function exportCsv(opts: ExportOptions = {}): string {
  const lines = [CSV_COLUMNS.join(",")];
  for (const t of exportTasks(opts)) {
    const row = t as unknown as Record<string, unknown>;
    lines.push(CSV_COLUMNS.map((c) => csvField(TIMESTAMPS.has(c) ? isoValue(row[c]) : row[c])).join(","));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

// ---------- Markdown ----------

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const fill = (s: string, vars: Record<string, string>) => s.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
const PROJECT_ORDER: Record<string, number> = { active: 0, personal: 1, paused: 2, done: 3 };
const OPEN_ORDER: Record<string, number> = { doing: 0, todo: 1, waiting: 2 };

function taskLine(t: ExportTask, d: Dict, date: (iso: string | null) => string): string {
  const notes: string[] = [];
  if (t.status === "doing") notes.push(d.expMdDoing);
  if (t.status === "waiting" && t.waiting_on) notes.push(fill(d.expMdWaiting, { x: oneLine(t.waiting_on) }));
  if (t.due) notes.push(fill(d.expMdDue, { date: t.due }));
  if (t.status === "done") notes.push(fill(d.expMdDoneOn, { date: date(t.done_at ?? t.updated_at) }));
  const title = oneLine(t.title);
  const box = t.status === "done" ? "- [x] " : "- [ ] ";
  return `${box}${t.status === "dropped" ? `~~${title}~~` : title}${notes.length ? ` (${notes.join(", ")})` : ""} #${t.id}`;
}

/** "**Label:** text" for one line, or the label on its own line above a longer text. */
function field(label: string, text: string | null): string | null {
  const v = text?.trim();
  if (!v) return null;
  return v.includes("\n") ? `**${label}:**\n\n${v}` : `**${label}:** ${v}`;
}

/**
 * A readable snapshot: per project its status, where I left off and the next step, its open tasks
 * as "- [ ]" lines, then the tasks done in the last 30 days as "- [x]" (and dropped ones when
 * asked); tasks without a project at the end. Archived projects with nothing to list are left out.
 */
export function exportMarkdown(opts: ExportOptions = {}): string {
  return snapshot(() => markdown(opts));
}

function markdown(opts: ExportOptions): string {
  const now = opts.now ?? new Date();
  const d = dictionaryOf(opts.language ?? lang());
  const since = new Date(now.getTime() - RECENT_DAYS * 86_400_000).toISOString();
  const date = (iso: string | null) => (iso ? localDate(new Date(iso)) : "");
  const recent = (iso: string | null) => (toIso(iso) ?? "") >= since;

  const tasks = exportTasks(opts).filter((t) =>
    t.status === "done" ? recent(t.done_at ?? t.updated_at) : t.status === "dropped" ? recent(t.updated_at) : true,
  );
  const projects = getDb()
    .prepare("SELECT slug, name, status, left_off, next_step, last_activity, updated_at FROM projects")
    .all()
    .map((r) => ({ ...(r as { slug: string; name: string; status: string; left_off: string | null; next_step: string | null; last_activity: string | null; updated_at: string }) }));
  const known = new Set(projects.map((p) => p.slug));
  // A task may name a project that has no row (an older database): it gets a heading of its own.
  for (const slug of new Set(tasks.map((t) => t.project).filter((p): p is string => !!p && !known.has(p))))
    projects.push({ slug, name: slug, status: "active", left_off: null, next_step: null, last_activity: null, updated_at: "" });
  projects.sort(
    (a, b) =>
      (PROJECT_ORDER[a.status] ?? 4) - (PROJECT_ORDER[b.status] ?? 4) ||
      (b.last_activity ?? b.updated_at).localeCompare(a.last_activity ?? a.updated_at) ||
      a.slug.localeCompare(b.slug),
  );

  const lists = (mine: ExportTask[]): string[] => {
    const open = mine
      .filter((t) => Object.hasOwn(OPEN_ORDER, t.status))
      .sort((a, b) => OPEN_ORDER[a.status] - OPEN_ORDER[b.status] || a.priority - b.priority || (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.id - b.id);
    const done = mine.filter((t) => t.status === "done").sort((a, b) => (b.done_at ?? b.updated_at).localeCompare(a.done_at ?? a.updated_at) || b.id - a.id);
    const dropped = mine.filter((t) => t.status === "dropped").sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id);
    const out: string[] = [];
    const block = (title: string, list: ExportTask[]) => {
      if (list.length) out.push(`### ${title}`, list.map((t) => taskLine(t, d, date)).join("\n"));
    };
    block(d.openTasksTitle, open);
    block(fill(d.expMdDoneRecent, { n: String(RECENT_DAYS) }), done);
    block(d.dropped, dropped);
    return out;
  };

  const parts: string[] = [
    `# ${fill(d.expMdTitle, { date: localDate(now) })}`,
    fill(d.expMdIntro, { time: `${localDate(now)} ${localHm(now)}`, version: VERSION }),
  ];
  let any = false;
  for (const p of projects) {
    const body = lists(tasks.filter((t) => t.project === p.slug));
    if (p.status === "done" && !body.length) continue;
    any = true;
    const status = isProjectStatus(p.status) ? d[PROJECT_STATUS_LABEL[p.status]] : p.status;
    parts.push(
      `## ${oneLine(p.name) || p.slug}`,
      ...[field(d.projStatus, status), field(d.leftOff, p.left_off), field(d.nextStep, p.next_step)].filter((x): x is string => !!x),
      ...body,
    );
  }
  const loose = lists(tasks.filter((t) => !t.project));
  if (loose.length) {
    any = true;
    parts.push(`## ${d.noProject}`, ...loose);
  }
  if (!any) parts.push(d.expMdEmpty);
  return parts.join("\n\n") + "\n";
}

// ---------- files, the route and the CLI ----------

const CONTENT_TYPE: Record<ExportFormat, string> = {
  json: "application/json; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  md: "text/markdown; charset=utf-8",
};

/** cockpit-YYYY-MM-DD.json (the date in the configured timezone). */
export function exportFileName(format: ExportFormat, now: Date = new Date()): string {
  return `cockpit-${localDate(now)}.${format}`;
}

export function exportFile(format: ExportFormat, opts: ExportOptions = {}): { body: string; fileName: string; contentType: string } {
  const now = opts.now ?? new Date();
  const body = format === "json" ? exportJson({ ...opts, now }) : format === "csv" ? exportCsv({ ...opts, now }) : exportMarkdown({ ...opts, now });
  return { body, fileName: exportFileName(format, now), contentType: CONTENT_TYPE[format] };
}

/** A yes/no query parameter: "1"/"true"/"yes" or "0"/"false"/"no"; anything else keeps the default. */
function flag(v: string | null, fallback: boolean): boolean {
  if (v === null) return fallback;
  if (/^(1|true|yes)$/i.test(v)) return true;
  if (/^(0|false|no)$/i.test(v)) return false;
  return fallback;
}

/**
 * GET /api/export?format=json|csv|md[&done=0][&dropped=1]: the file as a download. The host check
 * runs before it, in proxy.ts, as for every request. Never cached: it is the whole database.
 */
export function exportResponse(url: URL, now: Date = new Date()): Response {
  const format = url.searchParams.get("format") ?? "json";
  if (!isExportFormat(format))
    return new Response(`Unknown format. Use one of: ${EXPORT_FORMATS.join(", ")}.\n`, {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  const file = exportFile(format, {
    now,
    includeDone: flag(url.searchParams.get("done"), true),
    includeDropped: flag(url.searchParams.get("dropped"), false),
  });
  return new Response(file.body, {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": `attachment; filename="${file.fileName}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export type ExportArgs = { format: ExportFormat; out: string | null; includeDone: boolean; includeDropped: boolean; help: boolean };

export const EXPORT_USAGE = `Usage: npm run export -- [--format json|csv|md] [--out file] [--no-done] [--dropped]
  --format, -f  json: everything (default); csv: tasks; md: a readable snapshot
  --out, -o     write to this file (relative to the folder you ran npm in) instead of standard output
  --no-done     csv, md: leave done tasks out
  --dropped     csv, md: include dropped tasks
`;

/** The CLI's arguments (scripts/export.ts); an error text for anything it does not know. */
export function parseExportArgs(argv: string[]): ExportArgs | { error: string } {
  const args: ExportArgs = { format: "json", out: null, includeDone: true, includeDropped: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const [name, inline] = argv[i].startsWith("--") && argv[i].includes("=") ? [argv[i].slice(0, argv[i].indexOf("=")), argv[i].slice(argv[i].indexOf("=") + 1)] : [argv[i], null];
    const value = () => inline ?? argv[++i];
    if (name === "--format" || name === "-f") {
      const v = value();
      if (!isExportFormat(v)) return { error: `--format must be one of: ${EXPORT_FORMATS.join(", ")}` };
      args.format = v;
    } else if (name === "--out" || name === "-o") {
      const v = value();
      if (!v || (inline === null && v.startsWith("-"))) return { error: "--out needs a file name" };
      args.out = v;
    } else if (name === "--no-done" && inline === null) args.includeDone = false;
    else if (name === "--dropped" && inline === null) args.includeDropped = true;
    else if ((name === "--help" || name === "-h") && inline === null) args.help = true;
    else return { error: `unknown argument: ${argv[i]}` };
  }
  return args;
}
