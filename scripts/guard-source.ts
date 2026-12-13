// Where the git guard reads the user's names from: the cockpit database and config file.
// In a linked git worktree neither is in the working tree (both are git-ignored), so they are
// read from the main checkout, found through git's common dir. Shared by guard.ts and doctor.ts.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

export type GuardSource = {
  /** The main checkout of this repository; the working tree itself unless it is a linked worktree. */
  main: string;
  /** The database with people and projects, or null when none was found. */
  db: string | null;
  /** The config file (exclude, guard.block, guard.allow), or null when none was found. */
  config: string | null;
  /**
   * Every database and config to read. A linked worktree can have its own (a dev server started
   * there creates an empty database): the main checkout's are then read as well, never shadowed.
   */
  dbs: string[];
  configs: string[];
  /** Where the database came from: an environment variable, this working tree or the main checkout. */
  dbFrom: "env" | "here" | "main" | null;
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

/** COCKPIT_DB / COCKPIT_CONFIG win; otherwise the files in the main checkout and in this working tree. */
export function guardSource(repo: string, env: NodeJS.ProcessEnv = process.env): GuardSource {
  const main = mainCheckout(repo);
  const places = main === repo ? [repo] : [repo, main];
  const find = (...rel: string[]) => places.map((p) => path.join(p, ...rel)).filter((f) => fs.existsSync(f));

  let dbs: string[];
  let dbFrom: GuardSource["dbFrom"] = null;
  if (env.COCKPIT_DB) {
    // A relative path is relative to where the command runs, as everywhere else in cockpit.
    dbs = fs.existsSync(env.COCKPIT_DB) ? [path.resolve(env.COCKPIT_DB)] : [];
    dbFrom = dbs.length ? "env" : null;
  } else {
    // The main checkout's database first: it is the real one.
    dbs = find("data", "cockpit.db").reverse();
    dbFrom = dbs.length ? (main !== repo && dbs[0] === path.join(main, "data", "cockpit.db") ? "main" : "here") : null;
  }
  const configs = env.COCKPIT_CONFIG ? [path.resolve(env.COCKPIT_CONFIG)] : find("cockpit.config.json").reverse();
  return { main, db: dbs[0] ?? null, config: configs[0] ?? null, dbs, configs, dbFrom };
}
