// Full-text search. Everything that is specific to SQLite FTS5 lives in this file: the index
// tables, the triggers that keep them in step, the MATCH expressions and the ranking. The rest of
// the code asks through a few functions (ensureSearchIndex, contextSearchWhere, searchRanked,
// searchIndexStatus / rebuildSearchIndex) and never names an FTS table.
//
// Postgres equivalent, should the schema move there: a generated `tsvector` column per table
// (setweight(to_tsvector('simple', unaccent(title)), 'A') || setweight(…body…, 'B')) with a GIN
// index instead of the FTS tables and triggers; `to_tsquery('simple', unaccent('term') || ':*')`
// joined with `&` instead of buildMatch; `ts_rank_cd` instead of bm25; `ts_headline` instead of
// snippet(). The `unaccent` extension does what `remove_diacritics 2` does here.
//
// Plain erasable TypeScript only (runs under Node's type stripping too).
import type { DatabaseSync } from "node:sqlite";

/** Case and diacritics are folded, so "schuzka" finds "Schůzka" and the other way round. */
const TOKENIZE = "unicode61 remove_diacritics 2";
/** Prefix indexes for the two- and three-letter prefixes typed first; longer ones are fast anyway. */
const PREFIX = "2 3";

type IndexDef = {
  /** The FTS5 table. Its shadow tables and triggers start with the same name. */
  fts: string;
  /** The table it indexes. */
  table: string;
  /** The indexed columns, most important first, with their bm25 weights. */
  cols: string[];
  weights: number[];
  /**
   * external: the index holds no copy of the text and points at the row by its integer id
   * (content='…'). keyed: the index keeps its own copy and finds the row by `key`, for a table
   * without an integer primary key, whose rowids a restore from a backup (VACUUM) may renumber.
   */
  kind: "external" | "keyed";
  key: string;
};

const INDEXES = {
  tasks: { fts: "tasks_fts", table: "tasks", cols: ["title", "notes", "waiting_on"], weights: [10, 2, 4], kind: "external", key: "id" },
  context: { fts: "context_fts", table: "context_items", cols: ["title", "body", "people"], weights: [10, 1, 4], kind: "external", key: "id" },
  entities: { fts: "entities_fts", table: "entities", cols: ["name", "aliases"], weights: [10, 5], kind: "external", key: "id" },
  projects: { fts: "projects_fts", table: "projects", cols: ["name", "slug", "summary", "left_off", "next_step"], weights: [10, 6, 2, 2, 2], kind: "keyed", key: "slug" },
} as const satisfies Record<string, IndexDef>;

const DEFS: IndexDef[] = Object.values(INDEXES);
const triggersOf = (d: IndexDef) => [`${d.fts}_ai`, `${d.fts}_ad`, `${d.fts}_au`];
const bm25 = (d: IndexDef) => `bm25(${d.fts}, ${d.weights.join(", ")})`;

/**
 * The triggers follow every INSERT, UPDATE and DELETE on the base tables. One statement they do
 * not follow is INSERT OR REPLACE over an existing row: SQLite removes the old row without firing
 * the delete trigger (recursive_triggers is off), which would leave its words in an
 * external-content index. No code here uses REPLACE on an indexed table (upserts are ON CONFLICT
 * DO UPDATE, which fires the update trigger); keep it that way. The doctor's deep check finds it.
 */
function ddl(d: IndexDef): string {
  const cols = d.cols.join(", ");
  const vals = (row: "new" | "old") => d.cols.map((c) => `${row}.${c}`).join(", ");
  const [ai, ad, au] = triggersOf(d);
  if (d.kind === "external") {
    const add = `INSERT INTO ${d.fts}(rowid, ${cols}) VALUES (new.${d.key}, ${vals("new")});`;
    // An external-content index is told what to forget with the old text, exactly as it was indexed.
    const remove = `INSERT INTO ${d.fts}(${d.fts}, rowid, ${cols}) VALUES ('delete', old.${d.key}, ${vals("old")});`;
    return `
      CREATE VIRTUAL TABLE IF NOT EXISTS ${d.fts} USING fts5(${cols}, content='${d.table}', content_rowid='${d.key}', tokenize='${TOKENIZE}', prefix='${PREFIX}');
      CREATE TRIGGER IF NOT EXISTS ${ai} AFTER INSERT ON ${d.table} BEGIN ${add} END;
      CREATE TRIGGER IF NOT EXISTS ${ad} AFTER DELETE ON ${d.table} BEGIN ${remove} END;
      CREATE TRIGGER IF NOT EXISTS ${au} AFTER UPDATE OF ${d.key}, ${cols} ON ${d.table} BEGIN ${remove} ${add} END;`;
  }
  const add = `INSERT INTO ${d.fts}(${cols}) VALUES (${vals("new")});`;
  const remove = `DELETE FROM ${d.fts} WHERE ${d.key} = old.${d.key};`;
  return `
    CREATE VIRTUAL TABLE IF NOT EXISTS ${d.fts} USING fts5(${cols}, tokenize='${TOKENIZE}', prefix='${PREFIX}');
    CREATE TRIGGER IF NOT EXISTS ${ai} AFTER INSERT ON ${d.table} BEGIN ${add} END;
    CREATE TRIGGER IF NOT EXISTS ${ad} AFTER DELETE ON ${d.table} BEGIN ${remove} END;
    CREATE TRIGGER IF NOT EXISTS ${au} AFTER UPDATE OF ${cols} ON ${d.table} BEGIN ${remove} ${add} END;`;
}

/** Index every row of the base table again. The base table is only read. */
function rebuild(db: DatabaseSync, d: IndexDef) {
  if (d.kind === "external") db.exec(`INSERT INTO ${d.fts}(${d.fts}) VALUES ('rebuild')`);
  else db.exec(`DELETE FROM ${d.fts}; INSERT INTO ${d.fts}(${d.cols.join(", ")}) SELECT ${d.cols.join(", ")} FROM ${d.table}`);
}

function existing(db: DatabaseSync): Set<string> {
  const names = DEFS.flatMap((d) => [d.fts, ...triggersOf(d)]);
  const rows = db.prepare(`SELECT name FROM sqlite_master WHERE name IN (${names.map(() => "?").join(",")})`).all(...names) as { name: string }[];
  return new Set(rows.map((r) => r.name));
}

function immediate<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

const hasModule = new WeakMap<DatabaseSync, boolean>();

/** Is the fts5 module in this SQLite? Node's own build has it; one linked to a system SQLite may not. */
export function fts5Available(db: DatabaseSync): boolean {
  let has = hasModule.get(db);
  if (has === undefined) {
    // COCKPIT_TEST_NO_FTS_MODULE=1 lets the tests take the path of a build without the module.
    if (process.env.COCKPIT_TEST_NO_FTS_MODULE === "1") has = false;
    else {
      try {
        has = !!db.prepare("SELECT 1 FROM pragma_module_list WHERE name = 'fts5'").get();
      } catch {
        has = false;
      }
    }
    hasModule.set(db, has);
  }
  return has;
}

/**
 * COCKPIT_NO_FTS=1: this process searches with LIKE. Nothing else changes: it neither creates nor
 * removes the index, and the triggers (the module is there) keep indexing its writes.
 */
const likeOnly = () => process.env.COCKPIT_NO_FTS === "1";

const complete = (have: Set<string>, d: IndexDef) => [d.fts, ...triggersOf(d)].every((name) => have.has(name));

/**
 * For a connection whose SQLite has no fts5 module: remove the index triggers, which would fail
 * every write there. A no-op for everyone else. Called at open and again whenever the connection
 * is handed out (getDb), because a process with FTS5 puts the triggers back when it next searches.
 */
export function keepWritableWithoutFts(db: DatabaseSync) {
  if (fts5Available(db)) return;
  const have = existing(db);
  const stale = DEFS.flatMap(triggersOf).filter((t) => have.has(t));
  if (stale.length) immediate(db, () => db.exec(stale.map((t) => `DROP TRIGGER IF EXISTS ${t};`).join("\n")));
}

/**
 * Makes sure the index is there and maintained; returns whether this connection may search it.
 * Called when the database is opened and again before every search, so nothing is taken on trust:
 * with everything in place it is one read of sqlite_master. When an index table or one of its
 * triggers is missing (the first open after an upgrade, or a process without the fts5 module
 * removed the triggers and may have written since), the missing parts are created and that index
 * is built again from its table, in a single write transaction: an interrupted run leaves nothing
 * behind, and of two processes doing it at once the second finds the work done.
 *
 * Without the module the search falls back to LIKE and the triggers are removed (see
 * keepWritableWithoutFts). With COCKPIT_NO_FTS=1 it falls back to LIKE and touches nothing.
 */
export function ensureSearchIndex(db: DatabaseSync): boolean {
  if (!fts5Available(db)) {
    keepWritableWithoutFts(db);
    return false;
  }
  if (likeOnly()) return false;
  if (!DEFS.every((d) => complete(existing(db), d))) {
    immediate(db, () => {
      const have = existing(db); // again under the write lock: another process may have just done it
      for (const d of DEFS) {
        if (complete(have, d)) continue;
        db.exec(ddl(d));
        rebuild(db, d);
      }
    });
  }
  return true;
}

/**
 * Whether this search may use the index (false: LIKE). When the index cannot be repaired right
 * now (the database is busy), the answer is false for this call and the next one tries again.
 */
export function searchIndexed(db: DatabaseSync): boolean {
  try {
    return ensureSearchIndex(db);
  } catch {
    return false;
  }
}

const MAX_CHARS = 500;
const MAX_TERMS = 12;
const MAX_TERM_CHARS = 64;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** The query as it can be put in a link: trimmed, without halves of a surrogate pair (encodeURIComponent throws on those). */
export function cleanQuery(q: string): string {
  return (q || "").replace(LONE_SURROGATE, "").trim();
}
/**
 * A word goes to the index only when it has a letter or a digit. What the tokenizer does with
 * other characters depends on its Unicode tables (some emoji are words to it, most are not), so
 * a word made only of symbols or punctuation is looked up with LIKE instead, as before.
 */
const WORD_CHAR = /[\p{L}\p{N}]/u;

/** The words of a query, cut to a sane size. */
export function searchWords(q: string): string[] {
  return (q || "").slice(0, MAX_CHARS).split(/\s+/).filter(Boolean);
}

/**
 * What a user typed, split for the index: `match` is the FTS5 MATCH expression (null when no word
 * can be looked up there) and `rest` the words left for LIKE.
 * User text never reaches the query language: every word becomes a quoted string (inside one only
 * the double quote is special, and it is removed), so AND, OR, NOT, NEAR, `*`, `:`, `-`, `^` and
 * parentheses are just text for the tokenizer. Each word is a prefix ("sch" finds "schůzka") and
 * all words must match; a word with punctuation inside ("follow-up") is a phrase.
 */
export function parseQuery(q: string): { match: string | null; rest: string[] } {
  const terms: string[] = [];
  const rest: string[] = [];
  for (const word of searchWords((q || "").replace(LONE_SURROGATE, "").normalize("NFC"))) {
    // Whole code points, so a cut never leaves half an emoji behind.
    const term = Array.from(word.replace(/["\p{C}]/gu, "")).slice(0, MAX_TERM_CHARS).join("");
    if (!WORD_CHAR.test(term)) rest.push(word);
    else if (terms.length < MAX_TERMS) terms.push(`"${term}"*`);
  }
  return { match: terms.length ? terms.join(" ") : null, rest };
}

/** The MATCH expression alone (see parseQuery). */
export function buildMatch(q: string): string | null {
  return parseQuery(q).match;
}

/**
 * The WHERE conditions (and their parameters) that keep the context items matching `q`, written
 * against the base table: `c` is context_items or its alias. The caller keeps its own FROM, ORDER
 * BY and paging, so any other condition on the base table (a project, a kind, a flag) goes next
 * to these. Without FTS5 it is the LIKE search, and so it is for the words the index cannot take.
 * `indexed` says which it was: a caller whose query then fails runs it again with `like: true`.
 */
export function contextSearchWhere(
  db: DatabaseSync,
  q: string,
  c = "context_items",
  opts: { like?: boolean } = {},
): { where: string[]; params: string[]; indexed: boolean } {
  const where: string[] = [];
  const params: string[] = [];
  const like = (word: string) => {
    where.push(`(${c}.title LIKE ? OR ${c}.body LIKE ? OR ${c}.people LIKE ?)`);
    params.push(`%${word}%`, `%${word}%`, `%${word}%`);
  };
  const parsed = !opts.like && searchIndexed(db) ? parseQuery(q) : null;
  if (!parsed?.match) {
    for (const word of searchWords(q)) like(word);
    return { where, params, indexed: false };
  }
  const d = INDEXES.context;
  where.push(`${c}.${d.key} IN (SELECT rowid FROM ${d.fts} WHERE ${d.fts} MATCH ?)`);
  params.push(parsed.match);
  for (const word of parsed.rest) like(word);
  return { where, params, indexed: true };
}

export type RankedSearch = {
  /** Rows of the base tables (tasks, projects, entities, context_items), best match first. */
  tasks: unknown[];
  projects: unknown[];
  entities: unknown[];
  /** Context rows carry `snippet`: plain text from the body around the match, never markup. */
  context: unknown[];
};

/**
 * Everything matching `q`, per table, ranked by bm25 with the title (name) weighted above the
 * rest, the more recent row first on a tie. Null when the caller should use its LIKE search:
 * no FTS5, a query with a word the index cannot take (only symbols or punctuation), or an index
 * that fails when it is read.
 *
 * Each query joins the index to its base table, so conditions on the row itself sit in the WHERE
 * next to MATCH: tasks are limited to `taskStatuses` there, and a condition that hides context
 * items is passed as `contextWhere` and lands in the last query, on `c`.
 */
export function searchRanked(
  db: DatabaseSync,
  q: string,
  opts: { taskStatuses: string[]; limit?: number; contextLimit?: number; /** A further SQL condition on the context row, alias `c`. */ contextWhere?: string },
): RankedSearch | null {
  const parsed = searchIndexed(db) ? parseQuery(q) : null;
  if (!parsed?.match || parsed.rest.length) return null;
  const match = parsed.match;
  const limit = Math.max(1, Math.min(opts.limit ?? 20, 200));
  const contextLimit = Math.max(0, Math.min(opts.contextLimit ?? limit, 200));
  const { tasks, projects, entities, context } = INDEXES;
  const all = (sql: string, ...params: (string | number)[]) => db.prepare(sql).all(...params).map((r) => ({ ...r }));
  const ranked = (): RankedSearch => ({
    tasks: opts.taskStatuses.length
      ? all(
          `SELECT t.* FROM ${tasks.fts} JOIN tasks t ON t.id = ${tasks.fts}.rowid
           WHERE ${tasks.fts} MATCH ? AND t.status IN (${opts.taskStatuses.map(() => "?").join(",")})
           ORDER BY ${bm25(tasks)}, t.updated_at DESC, t.id DESC LIMIT ${limit}`,
          match,
          ...opts.taskStatuses,
        )
      : [],
    projects: all(
      `SELECT p.* FROM ${projects.fts} JOIN projects p ON p.slug = ${projects.fts}.slug
       WHERE ${projects.fts} MATCH ?
       ORDER BY ${bm25(projects)}, COALESCE(p.last_activity, p.updated_at) DESC, p.slug LIMIT ${limit}`,
      match,
    ),
    entities: all(
      `SELECT e.* FROM ${entities.fts} JOIN entities e ON e.id = ${entities.fts}.rowid
       WHERE ${entities.fts} MATCH ?
       ORDER BY ${bm25(entities)}, e.updated_at DESC, e.id DESC LIMIT ${limit}`,
      match,
    ),
    context: contextLimit
      ? all(
          `SELECT c.*, snippet(${context.fts}, 1, '', '', '…', 16) AS snippet
           FROM ${context.fts} JOIN context_items c ON c.id = ${context.fts}.rowid
           WHERE ${context.fts} MATCH ? AND ${opts.contextWhere || "1 = 1"}
           ORDER BY ${bm25(context)}, c.ts DESC, c.id DESC LIMIT ${contextLimit}`,
          match,
        )
      : [],
  });
  try {
    return ranked();
  } catch {
    return null; // an index that cannot be read: the caller's LIKE search answers this call
  }
}

export type SearchIndexStatus = {
  table: string;
  rows: number;
  indexed: number;
  inStep: boolean;
  /** What is wrong: the row counts differ, or (deep check) the indexed words differ from the table. */
  problem?: "count" | "content";
  /** The deep check ran on this index and passed. False when it was not asked for, skipped (too many rows) or could not run. */
  verified: boolean;
};

/** Above this many rows the deep check of an index is skipped: it reads every row. */
export const DEEP_CHECK_ROWS = 200_000;

/**
 * For `npm run doctor`: does every index hold as many rows as its table? With `deep`, an index
 * whose count agrees is also compared with the text of its table (FTS5's integrity-check against
 * the content table; the small keyed index row by row), unless the table has more than
 * `deepLimit` rows. Null when there is no index to check (no fts5 module, or never built).
 */
export function searchIndexStatus(db: DatabaseSync, opts: { deep?: boolean; deepLimit?: number } = {}): SearchIndexStatus[] | null {
  if (!fts5Available(db)) return null;
  const have = existing(db);
  if (!DEFS.every((d) => have.has(d.fts))) return null;
  const count = (table: string) => Number((db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
  const limit = opts.deepLimit ?? DEEP_CHECK_ROWS;
  return DEFS.map((d): SearchIndexStatus => {
    const rows = count(d.table);
    const indexed = count(`${d.fts}_docsize`); // one row per indexed document; COUNT on the index itself would read the base table
    if (rows !== indexed) return { table: d.table, rows, indexed, inStep: false, problem: "count", verified: false };
    if (!opts.deep || rows > limit) return { table: d.table, rows, indexed, inStep: true, verified: false };
    try {
      if (d.kind === "external") db.exec(`INSERT INTO ${d.fts}(${d.fts}, rank) VALUES ('integrity-check', 1)`);
      else {
        const text = (t: string) => JSON.stringify(db.prepare(`SELECT ${d.cols.join(", ")} FROM ${t} ORDER BY ${d.key}`).all());
        if (text(d.fts) !== text(d.table)) return { table: d.table, rows, indexed, inStep: false, problem: "content", verified: false };
      }
    } catch (e) {
      // SQLITE_CORRUPT_VTAB (267) is the check's verdict; anything else (a busy database) means it could not run.
      const corrupt = (e as { errcode?: number }).errcode === 267 || /malformed|corrupt/i.test(String((e as Error).message));
      return corrupt ? { table: d.table, rows, indexed, inStep: false, problem: "content", verified: false } : { table: d.table, rows, indexed, inStep: true, verified: false };
    }
    return { table: d.table, rows, indexed, inStep: true, verified: true };
  });
}

/** Build every index again from its table, in one transaction. Only the index is rewritten. */
export function rebuildSearchIndex(db: DatabaseSync): boolean {
  if (!fts5Available(db)) return false;
  const have = existing(db);
  if (!DEFS.every((d) => have.has(d.fts))) return false;
  immediate(db, () => {
    for (const d of DEFS) rebuild(db, d);
  });
  return true;
}
