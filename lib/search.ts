// Full-text search. Everything that is specific to SQLite FTS5 lives in this file: the index
// tables, the triggers that keep them in step, the MATCH expressions and the ranking. The rest of
// the code asks through four functions (ensureSearchIndex, contextSearchWhere, searchRanked,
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

/** Is FTS5 compiled into this SQLite? Node's own build has it; one linked to a system SQLite may not. */
export function fts5Available(db: DatabaseSync): boolean {
  // COCKPIT_NO_FTS=1 behaves as a build without FTS5: for the tests, and as a switch if the index ever misbehaves.
  if (process.env.COCKPIT_NO_FTS === "1") return false;
  try {
    return !!db.prepare("SELECT 1 FROM pragma_module_list WHERE name = 'fts5'").get();
  } catch {
    return false;
  }
}

const ready = new WeakMap<DatabaseSync, boolean>();

/**
 * Called once when the database is opened. Creates the index tables and their triggers when one
 * is missing and indexes the rows already there (the first open after an upgrade), in a single
 * write transaction: an interrupted run leaves nothing behind and the next open starts over, and
 * of two processes opening at once the second finds the work done. Nothing happens when all is
 * in place. Returns whether full-text search is on.
 *
 * Without FTS5 the search falls back to LIKE. Triggers left by a build that had FTS5 are removed
 * then, because they would fail every write; once FTS5 is back they are created again and, as
 * they were missing, the index is rebuilt.
 */
export function ensureSearchIndex(db: DatabaseSync): boolean {
  if (!fts5Available(db)) {
    const stale = DEFS.flatMap(triggersOf).filter((t) => existing(db).has(t));
    if (stale.length) immediate(db, () => db.exec(stale.map((t) => `DROP TRIGGER IF EXISTS ${t};`).join("\n")));
    ready.set(db, false);
    return false;
  }
  const complete = (have: Set<string>, d: IndexDef) => [d.fts, ...triggersOf(d)].every((name) => have.has(name));
  const before = existing(db);
  if (!DEFS.every((d) => complete(before, d))) {
    immediate(db, () => {
      const have = existing(db); // again under the write lock: another process may have just done it
      for (const d of DEFS) {
        if (complete(have, d)) continue;
        db.exec(ddl(d));
        rebuild(db, d);
      }
    });
  }
  ready.set(db, true);
  return true;
}

/** Whether this connection searches with the full-text index (false: LIKE). */
export function searchIndexed(db: DatabaseSync): boolean {
  return ready.get(db) ?? ensureSearchIndex(db);
}

const MAX_CHARS = 500;
const MAX_TERMS = 12;
const MAX_TERM_CHARS = 64;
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
  for (const word of searchWords((q || "").normalize("NFC"))) {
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
 */
export function contextSearchWhere(db: DatabaseSync, q: string, c = "context_items"): { where: string[]; params: string[] } {
  const where: string[] = [];
  const params: string[] = [];
  const like = (word: string) => {
    where.push(`(${c}.title LIKE ? OR ${c}.body LIKE ? OR ${c}.people LIKE ?)`);
    params.push(`%${word}%`, `%${word}%`, `%${word}%`);
  };
  const parsed = searchIndexed(db) ? parseQuery(q) : null;
  if (!parsed?.match) {
    for (const word of searchWords(q)) like(word);
    return { where, params };
  }
  const d = INDEXES.context;
  where.push(`${c}.${d.key} IN (SELECT rowid FROM ${d.fts} WHERE ${d.fts} MATCH ?)`);
  params.push(parsed.match);
  for (const word of parsed.rest) like(word);
  return { where, params };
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
 * no FTS5, or a query with a word the index cannot take (only symbols or punctuation).
 *
 * Each query joins the index to its base table, so conditions on the row itself sit in the WHERE
 * next to MATCH: tasks are limited to `taskStatuses` there, and a condition that hides context
 * items belongs in the last query, on `c`.
 */
export function searchRanked(db: DatabaseSync, q: string, opts: { taskStatuses: string[]; limit?: number; contextLimit?: number }): RankedSearch | null {
  const parsed = searchIndexed(db) ? parseQuery(q) : null;
  if (!parsed?.match || parsed.rest.length) return null;
  const match = parsed.match;
  const limit = Math.max(1, Math.min(opts.limit ?? 20, 200));
  const contextLimit = Math.max(0, Math.min(opts.contextLimit ?? limit, 200));
  const { tasks, projects, entities, context } = INDEXES;
  const all = (sql: string, ...params: (string | number)[]) => db.prepare(sql).all(...params).map((r) => ({ ...r }));
  return {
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
           WHERE ${context.fts} MATCH ?
           ORDER BY ${bm25(context)}, c.ts DESC, c.id DESC LIMIT ${contextLimit}`,
          match,
        )
      : [],
  };
}

export type SearchIndexStatus = { table: string; rows: number; indexed: number; inStep: boolean };

/**
 * A cheap check for `npm run doctor`: does every index hold as many rows as its table? Null
 * without FTS5. A difference means writes happened while the triggers were away.
 */
export function searchIndexStatus(db: DatabaseSync): SearchIndexStatus[] | null {
  if (!searchIndexed(db)) return null;
  const count = (table: string) => Number((db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
  return DEFS.map((d) => {
    const rows = count(d.table);
    const indexed = count(`${d.fts}_docsize`); // one row per indexed document; COUNT on the index itself would read the base table
    return { table: d.table, rows, indexed, inStep: rows === indexed };
  });
}

/** Build every index again from its table, in one transaction. Only the index is rewritten. */
export function rebuildSearchIndex(db: DatabaseSync): boolean {
  if (!searchIndexed(db)) return false;
  immediate(db, () => {
    for (const d of DEFS) rebuild(db, d);
  });
  return true;
}
