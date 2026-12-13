// Where the git guard reads the user's names from: the cockpit database and config file.
// In a linked git worktree neither is in the working tree (both are git-ignored), so they are
// read from the main checkout, found through git's common dir. Shared by guard.ts and doctor.ts.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

/** Where a file was found: the main checkout, this working tree, or COCKPIT_DB / COCKPIT_CONFIG. */
export type GuardPlace = "main" | "here" | "env";
export type GuardFile = {
  file: string;
  from: GuardPlace;
  /**
   * False for a linked worktree's own file. It is still read for names to block, but it cannot
   * vouch that names were checked (an empty database a dev server left there), and its
   * guard.allow is ignored: only the main checkout's files and the ones the environment names can.
   */
  trusted: boolean;
};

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
  /**
   * Candidates that git tracks, and so are not read at all: a branch that is checked out could
   * carry its own cockpit.config.json (with guard.allow) or an empty database.
   */
  tracked: string[];
};

/** Does git track this file, in whichever repository its folder belongs to? */
export function isTracked(file: string): boolean {
  // Hooks run with GIT_DIR and GIT_INDEX_FILE set for the repository being committed to; the
  // file may live in another working tree, so git finds the repository from the folder.
  const env = { ...process.env };
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_PREFIX", "GIT_COMMON_DIR"]) delete env[k];
  const r = spawnSync("git", ["ls-files", "--error-unmatch", "--", path.basename(file)], { cwd: path.dirname(file), env, stdio: "ignore" });
  return r.status === 0;
}

/** `git config cockpit.requireDatabase`: refuse a commit or push when no usable database is found. */
export function requiresDatabase(repo: string): boolean {
  const get = (...args: string[]) => spawnSync("git", ["config", ...args, "--get", "cockpit.requireDatabase"], { cwd: repo, encoding: "utf8" });
  let r = get("--type=bool");
  // Git before 2.18 has no --type; an unset key is exit 1 with either form.
  if (r.status !== 0 && r.status !== 1) r = get();
  return r.status === 0 && /^(true|yes|on|1)$/i.test(r.stdout.trim());
}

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
  const linked = main !== repo;
  const tracked: string[] = [];
  const collect = (rel: string[], fromEnv: string | undefined) => {
    const candidates: GuardFile[] = [];
    if (linked) candidates.push({ file: path.join(main, ...rel), from: "main", trusted: true });
    candidates.push({ file: path.join(repo, ...rel), from: "here", trusted: !linked });
    // A relative path is relative to where the command runs, as everywhere else in cockpit. One
    // that names the worktree's own file is that file (found above), with no more trust.
    if (fromEnv) candidates.push({ file: path.resolve(fromEnv), from: "env", trusted: true });
    const seen = new Set<string>();
    const found: GuardFile[] = [];
    const places: string[] = [];
    for (const c of candidates) {
      if (!places.includes(c.file)) places.push(c.file);
      if (!fs.existsSync(c.file)) continue;
      const real = fs.realpathSync(c.file);
      if (seen.has(real)) continue;
      seen.add(real);
      if (isTracked(real)) {
        tracked.push(c.file);
        continue;
      }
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
    tracked,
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
