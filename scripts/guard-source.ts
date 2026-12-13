// Where the git guard reads the user's names from: the cockpit database and config file.
// In a linked git worktree neither is in the working tree (both are git-ignored), so they are
// read from the main checkout, found through git's common dir. Shared by guard.ts and doctor.ts.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

/** Where a file was found: the main checkout, this working tree, or COCKPIT_DB / COCKPIT_CONFIG. */
export type GuardPlace = "main" | "here" | "env";
export type GuardFile = { file: string; from: GuardPlace };

export type GuardSource = {
  /** The main checkout of this repository; the working tree itself unless it is a linked worktree. */
  main: string;
  /**
   * Every database and config file that exists, the main checkout's first. All of them are read:
   * more sources only make the guard stricter, and none can shadow another (a dev server started
   * in a worktree leaves an empty database there; COCKPIT_DB may point at an empty one).
   */
  dbs: GuardFile[];
  configs: GuardFile[];
  /** Every place a database was looked for, found or not (for messages). */
  dbPlaces: string[];
  /** COCKPIT_DB / COCKPIT_CONFIG when set but no file is there. */
  missingEnv: { db?: string; config?: string };
};

/** The main checkout that `repo` (a working tree) belongs to; `repo` itself when it is not a linked worktree. */
export function mainCheckout(repo: string): string {
  let r = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: repo, encoding: "utf8" });
  // Git before 2.31 has no --path-format: the plain answer is relative to the working directory.
  if (r.status !== 0) r = spawnSync("git", ["rev-parse", "--git-common-dir"], { cwd: repo, encoding: "utf8" });
  const common = r.status === 0 ? r.stdout.trim() : "";
  if (!common) return repo;
  const dir = path.resolve(repo, common);
  // <main>/.git for a normal clone and its worktrees; anything else (bare repo, submodule) has no main checkout.
  return path.basename(dir) === ".git" ? path.dirname(dir) : repo;
}

/**
 * The union of the main checkout's files, this working tree's and the ones COCKPIT_DB /
 * COCKPIT_CONFIG name. The environment adds a source, it never replaces the default ones.
 */
export function guardSource(repo: string, env: NodeJS.ProcessEnv = process.env): GuardSource {
  const main = mainCheckout(repo);
  const collect = (rel: string[], fromEnv: string | undefined) => {
    const candidates: GuardFile[] = [];
    if (main !== repo) candidates.push({ file: path.join(main, ...rel), from: "main" });
    candidates.push({ file: path.join(repo, ...rel), from: "here" });
    // A relative path is relative to where the command runs, as everywhere else in cockpit.
    if (fromEnv) candidates.push({ file: path.resolve(fromEnv), from: "env" });
    const seen = new Set<string>();
    const found: GuardFile[] = [];
    const places: string[] = [];
    for (const c of candidates) {
      if (!places.includes(c.file)) places.push(c.file);
      if (!fs.existsSync(c.file)) continue;
      const real = fs.realpathSync(c.file);
      if (seen.has(real)) continue;
      seen.add(real);
      found.push(c);
    }
    return { found, places };
  };
  const dbs = collect(["data", "cockpit.db"], env.COCKPIT_DB);
  const configs = collect(["cockpit.config.json"], env.COCKPIT_CONFIG);
  const missing = (v: string | undefined) => (v && !fs.existsSync(v) ? v : undefined);
  return {
    main,
    dbs: dbs.found,
    configs: configs.found,
    dbPlaces: dbs.places,
    missingEnv: { db: missing(env.COCKPIT_DB), config: missing(env.COCKPIT_CONFIG) },
  };
}

/** Tables the guard reads names from. A file without them is not a cockpit database. */
export const GUARD_TABLES = ["entities", "projects"] as const;

/** Which of the guard's tables an open database has. */
export function guardTables(db: DatabaseSync): Set<string> {
  const rows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
  const names = new Set(rows.map((r) => r.name));
  return new Set(GUARD_TABLES.filter((t) => names.has(t)));
}

/**
 * Can the guard read names from this file? "ok" = it has the cockpit tables (zero rows is fine: a
 * fresh install); "no-tables" = an SQLite file without them (created but never set up);
 * "unreadable" = not an SQLite database, or it cannot be opened.
 */
export function inspectDatabase(file: string): "ok" | "no-tables" | "unreadable" {
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return guardTables(db).size === GUARD_TABLES.length ? "ok" : "no-tables";
    } finally {
      db.close();
    }
  } catch {
    return "unreadable";
  }
}
