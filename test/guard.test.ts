// The privacy guard (scripts/guard.ts check-text). Test strings are built at run time,
// so this file itself passes `npm run guard`.
// The guard reads the database next to it as well as the one COCKPIT_DB names, so every test
// runs a copy of it in a temporary folder: nothing here depends on the cockpit of whoever runs it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { REPO, tempCockpit } from "./helpers.ts";

const { db, cfg } = tempCockpit({ exclude: ["skunkworks"] });
const cockpit = await import("../lib/db.ts");
cockpit.upsertEntity({ kind: "person", name: "Zora Quillfeather" });
cockpit.upsertProject({ slug: "moonbase-pricing", name: "Moonbase pricing" });

const GUARD_FILES = ["scripts/guard.ts", "scripts/guard-source.ts", "scripts/git-hooks/allowlist.txt", "lib/config.ts"];
function copyGuard(dir: string) {
  for (const f of GUARD_FILES) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(path.join(REPO, f), path.join(dir, f));
  }
}
const GUARD_HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "guard-copy-")));
copyGuard(GUARD_HOME);
const GUARD = path.join(GUARD_HOME, "scripts", "guard.ts");
process.on("exit", () => fs.rmSync(GUARD_HOME, { recursive: true, force: true }));

function check(text: string) {
  const r = spawnSync(process.execPath, ["--no-warnings", GUARD, "check-text"], {
    input: text,
    env: { ...process.env, COCKPIT_DB: db, COCKPIT_CONFIG: cfg },
    encoding: "utf8",
  });
  return { blocked: r.status !== 0, out: r.stdout + r.stderr };
}

test("clean text passes", () => {
  assert.equal(check("Fix the heatmap tooltip on narrow screens").blocked, false);
});

test("full names and project names from the local cockpit are blocked", () => {
  assert.equal(check("Ask Zora Quillfeather about it").blocked, true);
  assert.equal(check("Notes from moonbase-pricing").blocked, true);
  assert.equal(check("Ask Zora about it").blocked, false); // a first name alone is too common to block
});

test("excluded folders are blocked", () => {
  assert.equal(check("Copied from skunkworks").blocked, true);
});

test("home paths are blocked", () => {
  assert.equal(check("see " + "/Us" + "ers/zora/notes.txt").blocked, true);
  assert.equal(check("see " + "/ho" + "me/zora/notes.txt").blocked, true);
});

test("e-mail addresses are blocked, noreply and example ones pass", () => {
  assert.equal(check("mail " + "zora" + "@" + "moonbase.io").blocked, true);
  assert.equal(check("123+zora@users.noreply.github.com").blocked, false);
  assert.equal(check("someone@example.com").blocked, false);
});

test("secrets are blocked", () => {
  assert.equal(check("key " + "sk-" + "ant-" + "api03-" + "a".repeat(40)).blocked, true);
  assert.equal(check("token " + "gh" + "p_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8").blocked, true);
  assert.equal(check("-----BEGIN " + "OPENSSH PRIVATE KEY-----").blocked, true);
});

function checkDiff(diff: string) {
  const r = spawnSync(process.execPath, ["--no-warnings", GUARD, "check-diff"], {
    input: diff,
    env: { ...process.env, COCKPIT_DB: db, COCKPIT_CONFIG: cfg },
    encoding: "utf8",
  });
  return { blocked: r.status !== 0, out: r.stdout + r.stderr };
}

const added = (file: string, body = "") =>
  `diff --git a/${file} b/${file}\nnew file mode 100644\nindex 0000000..1234567\n` +
  (body ? `--- /dev/null\n+++ b/${file}\n@@ -0,0 +1 @@\n+${body}\n` : `Binary files /dev/null and b/${file} differ\n`);

test("a database backup is blocked even as a binary file with no text lines", () => {
  const r = checkDiff(added("data/backups/cockpit-2026-12-07.db"));
  assert.equal(r.blocked, true);
  assert.match(r.out, /private file/);
});

test("config, private notes, logs and database files are blocked wherever they are", () => {
  for (const f of ["cockpit.config.json", "CLAUDE.local.md", "private/notes.md", "logs/sync_1.log", "tmp/copy.sqlite", "x/cockpit.db-wal"]) {
    assert.equal(checkDiff(added(f, "hello")).blocked, true, f);
  }
});

test("ordinary files pass, including the example config", () => {
  for (const f of ["cockpit.config.example.json", "scripts/update.ts", "docs/database.md"]) {
    assert.equal(checkDiff(added(f, "hello")).blocked, false, f);
  }
});

// history: commits that never went through the hooks, in a throwaway repo (GIT_DIR points the guard at it).
function historyOf(commits: { author: string; committer?: string; file: string }[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guard-history-"));
  const run = (args: string[], env: Record<string, string> = {}) =>
    spawnSync("git", args, { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } });
  run(["init", "-q"]);
  for (const c of commits) {
    fs.mkdirSync(path.dirname(path.join(dir, c.file)), { recursive: true });
    fs.writeFileSync(path.join(dir, c.file), "hello\n");
    run(["add", c.file]);
    run(["commit", "-q", "--no-verify", "-m", "change"], {
      GIT_AUTHOR_NAME: "A", GIT_AUTHOR_EMAIL: c.author,
      GIT_COMMITTER_NAME: "C", GIT_COMMITTER_EMAIL: c.committer ?? c.author,
    });
  }
  const r = spawnSync(process.execPath, ["--no-warnings", GUARD, "history"], {
    env: { ...process.env, COCKPIT_DB: db, COCKPIT_CONFIG: cfg, GIT_DIR: path.join(dir, ".git") },
    encoding: "utf8",
  });
  fs.rmSync(dir, { recursive: true, force: true });
  return { blocked: r.status !== 0, out: r.stdout + r.stderr };
}
const NOREPLY = "123+zora@users.noreply.github.com";

test("history passes noreply commits and merges committed by GitHub", () => {
  const r = historyOf([{ author: NOREPLY, file: "README.md" }, { author: NOREPLY, committer: "noreply@github.com", file: "a.ts" }]);
  assert.equal(r.blocked, false, r.out);
});

test("history blocks a work e-mail on any commit, e.g. a merge made on github.com", () => {
  const r = historyOf([{ author: NOREPLY, file: "README.md" }, { author: "zora" + "@" + "moonbase.io", committer: "noreply@github.com", file: "a.ts" }]);
  assert.equal(r.blocked, true);
  assert.match(r.out, /author e-mail is not a noreply address/);
});

test("history blocks a private file anywhere in the past", () => {
  const r = historyOf([{ author: NOREPLY, file: "data/backups/cockpit-2026-12-07.db" }, { author: NOREPLY, file: "README.md" }]);
  assert.equal(r.blocked, true);
  assert.match(r.out, /private file/);
});

// pre-push after a rebase: the old remote tip is not an ancestor of the new one, so only commits
// the remote does not have yet are checked, not what was merged into the base in between.
function pushRebased(newCommit: { author: string; committer?: string }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guard-push-"));
  const run = (args: string[], env: Record<string, string> = {}) =>
    spawnSync("git", args, { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } }).stdout.trim();
  const commit = (file: string, author: string, committer = author) => {
    fs.writeFileSync(path.join(dir, file), "hello\n");
    run(["add", file]);
    run(["commit", "-q", "--no-verify", "-m", "change"], {
      GIT_AUTHOR_NAME: "A", GIT_AUTHOR_EMAIL: author, GIT_COMMITTER_NAME: "C", GIT_COMMITTER_EMAIL: committer,
    });
    return run(["rev-parse", "HEAD"]);
  };
  run(["init", "-q", "-b", "main"]);
  commit("README.md", NOREPLY);
  run(["switch", "-q", "-c", "feature"]);
  const oldTip = commit("a.ts", NOREPLY);
  run(["update-ref", "refs/remotes/origin/feature", oldTip]);
  run(["switch", "-q", "main"]);
  const merged = commit("b.ts", NOREPLY, "noreply@github.com"); // a merge made on github.com
  run(["update-ref", "refs/remotes/origin/main", merged]);
  run(["switch", "-q", "-C", "feature", "main"]); // the rebased branch
  commit("a.ts", NOREPLY);
  const newTip = commit("c.ts", newCommit.author, newCommit.committer ?? newCommit.author);
  const r = spawnSync(process.execPath, ["--no-warnings", GUARD, "pre-push", "origin"], {
    input: `refs/heads/feature ${newTip} refs/heads/feature ${oldTip}\n`,
    env: { ...process.env, COCKPIT_DB: db, COCKPIT_CONFIG: cfg, GIT_DIR: path.join(dir, ".git") },
    encoding: "utf8",
  });
  fs.rmSync(dir, { recursive: true, force: true });
  return { blocked: r.status !== 0, out: r.stdout + r.stderr };
}

test("pre-push of a rebased branch skips what the remote already has", () => {
  const r = pushRebased({ author: NOREPLY });
  assert.equal(r.blocked, false, r.out);
});

test("pre-push of a rebased branch still blocks a work e-mail on a new commit", () => {
  const r = pushRebased({ author: "zora" + "@" + "moonbase.io" });
  assert.equal(r.blocked, true);
  assert.match(r.out, /author e-mail is not a noreply address/);
});

// A linked git worktree has no data/ and no config (both git-ignored): the guard reads them from
// the main checkout. A throwaway clone with its own copy of the guard, so nothing here depends on
// where the tests run.
function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const k of ["COCKPIT_DB", "COCKPIT_CONFIG", "COCKPIT_HOME", "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "CI"]) delete env[k];
  return {
    ...env,
    GIT_AUTHOR_NAME: "A", GIT_AUTHOR_EMAIL: NOREPLY, GIT_COMMITTER_NAME: "C", GIT_COMMITTER_EMAIL: NOREPLY,
    ...extra,
  };
}

function cloneWithWorktree(treeName = "side-branch") {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "guard-worktree-")));
  const main = path.join(root, "orbit-deck");
  const tree = path.join(root, "trees", treeName);
  copyGuard(main);
  fs.writeFileSync(path.join(main, ".gitignore"), "data/\ncockpit.config.json\n");
  const git = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8", env: cleanEnv() });
  git(main, "init", "-q", "-b", "main");
  git(main, "add", ".");
  git(main, "commit", "-q", "--no-verify", "-m", "start");
  git(main, "worktree", "add", "-q", "-b", "side", tree);
  const guard = (cwd: string, args: string[], input = "", env: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, ["--no-warnings", path.join(cwd, "scripts", "guard.ts"), ...args], {
      cwd, input, encoding: "utf8", env: cleanEnv(env),
    });
    return { blocked: r.status !== 0, out: r.stdout + r.stderr };
  };
  /** Give the main checkout its private data: a copy of this file's test database and config. */
  const addData = () => {
    cockpit.getDb().exec("PRAGMA wal_checkpoint(TRUNCATE)");
    fs.mkdirSync(path.join(main, "data"), { recursive: true });
    fs.copyFileSync(db, path.join(main, "data", "cockpit.db"));
    fs.copyFileSync(cfg, path.join(main, "cockpit.config.json"));
  };
  const stage = (file: string, body: string) => {
    fs.writeFileSync(path.join(tree, file), body + "\n");
    git(tree, "add", file);
  };
  /** A database file in `dir`/data: "none" = no tables, "schema" = the cockpit tables without rows, "junk" = not SQLite. */
  const addDb = (dir: string, kind: "none" | "schema" | "junk") => {
    const file = path.join(dir, "data", "cockpit.db");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.rmSync(file, { force: true });
    if (kind === "junk") return fs.writeFileSync(file, "this is not a database, ".repeat(100));
    const raw = new DatabaseSync(file);
    if (kind === "schema") raw.exec("CREATE TABLE projects (slug TEXT PRIMARY KEY, name TEXT NOT NULL, folder TEXT); CREATE TABLE entities (kind TEXT, name TEXT, slug TEXT, aliases TEXT)");
    raw.close();
  };
  return { root, main, tree, git, guard, addData, addDb, stage, done: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test("a commit from a git worktree is checked against the main checkout's database and config", () => {
  cockpit.upsertProject({ slug: "orbit-deck", name: "Orbit deck" }); // the clone's own project
  const w = cloneWithWorktree();
  try {
    w.addData();
    assert.equal(fs.existsSync(path.join(w.tree, "data")), false);
    assert.equal(w.guard(w.tree, ["check-text"], "Ask Zora Quillfeather about it").blocked, true);
    assert.equal(w.guard(w.tree, ["check-text"], "Copied from skunkworks").blocked, true); // exclude, from the config
    // The repo's own project is skipped although the worktree folder has another name.
    assert.equal(w.guard(w.tree, ["check-text"], "orbit-deck now starts faster").blocked, false);
    assert.equal(w.guard(w.main, ["check-text"], "orbit-deck now starts faster").blocked, false);

    // A dev server started in the worktree leaves an empty database there: it must not hide the real one.
    fs.mkdirSync(path.join(w.tree, "data"));
    new DatabaseSync(path.join(w.tree, "data", "cockpit.db")).close();
    fs.writeFileSync(path.join(w.tree, "cockpit.config.json"), JSON.stringify({ guard: { block: ["tidewater"] } }));
    assert.equal(w.guard(w.tree, ["check-text"], "Ask Zora Quillfeather about it").blocked, true);
    assert.equal(w.guard(w.tree, ["check-text"], "Copied from skunkworks").blocked, true);
    assert.equal(w.guard(w.tree, ["check-text"], "Copied from tidewater").blocked, true);

    w.stage("notes.md", "Notes from moonbase-pricing");
    const r = w.guard(w.tree, ["pre-commit"]);
    assert.equal(r.blocked, true, r.out);
    assert.match(r.out, /project in your cockpit/);
    assert.doesNotMatch(r.out, /NOT checked/);
  } finally {
    w.done();
  }
});

test("a commit or push without any database warns loudly that names were not checked", () => {
  const w = cloneWithWorktree();
  try {
    w.stage("notes.md", "Ask Zora Quillfeather about it");
    for (const dir of [w.tree, w.main]) {
      const commit = w.guard(dir, ["pre-commit"]);
      assert.equal(commit.blocked, false, commit.out);
      assert.match(commit.out, /⚠ cockpit guard: names and projects were NOT checked in this commit/);
    }
    assert.match(w.guard(w.tree, ["pre-push", "origin"]).out, /were NOT checked in this push/);
    // A database that COCKPIT_DB names but that is not there is no database either.
    assert.match(w.guard(w.tree, ["pre-commit"], "", { COCKPIT_DB: path.join(w.root, "missing.db") }).out, /NOT checked/);
    // CI has no database by design, and a scan is not a commit: both keep the quiet note.
    for (const r of [w.guard(w.tree, ["pre-commit"], "", { CI: "true" }), w.guard(w.tree, ["scan"])]) {
      assert.equal(r.blocked, false, r.out);
      assert.doesNotMatch(r.out, /⚠/);
      assert.match(r.out, /names and projects are not checked/);
    }
  } finally {
    w.done();
  }
});

test("a renamed project's former names stay blocked", () => {
  cockpit.upsertProject({ slug: "atlas", name: "Velvet Harbor" });
  assert.equal(cockpit.updateProject("atlas", { name: "Copper Lantern" })!.name, "Copper Lantern");
  cockpit.updateProject("atlas", { name: "Amber Quay" });
  assert.deepEqual(cockpit.formerProjectNames(cockpit.getProject("atlas")!), ["Velvet Harbor", "Copper Lantern"]);
  for (const name of ["Velvet Harbor", "Copper Lantern", "Amber Quay"]) assert.equal(check(`Slides for ${name}`).blocked, true, name);
  assert.match(check("Slides for Velvet Harbor").out, /former project name/);

  // Taking an old name back removes it from the former names; nothing is listed twice.
  cockpit.updateProject("atlas", { name: "Velvet Harbor" });
  cockpit.updateProject("atlas", { name: "Velvet Harbor" });
  assert.deepEqual(cockpit.formerProjectNames(cockpit.getProject("atlas")!), ["Copper Lantern", "Amber Quay"]);
});

test("the guard still reads a database from before former names", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guard-old-db-"));
  const old = path.join(dir, "cockpit.db");
  const raw = new DatabaseSync(old);
  raw.exec("CREATE TABLE projects (slug TEXT PRIMARY KEY, name TEXT NOT NULL, folder TEXT); CREATE TABLE entities (kind TEXT, name TEXT, slug TEXT, aliases TEXT)");
  raw.prepare("INSERT INTO projects (slug, name) VALUES (?, ?)").run("pebble", "Granite Ledger");
  raw.close();
  const r = spawnSync(process.execPath, ["--no-warnings", GUARD, "check-text"], {
    input: "Notes for Granite Ledger",
    env: { ...process.env, COCKPIT_DB: old, COCKPIT_CONFIG: cfg },
    encoding: "utf8",
  });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status !== 0, true, r.stdout + r.stderr);
});

test("only a rename by a person is recorded as a former name, not what /sync writes", () => {
  cockpit.upsertProject({ slug: "lumen", name: "Lumen Draft" });
  // /sync and the MCP tool go through upsertProject, on every run: names tried there do not pile up.
  for (const name of ["Lumen Sketch", "Lumen Outline", "Lumen Sketch"]) cockpit.upsertProject({ slug: "lumen", name });
  assert.equal(cockpit.getProject("lumen")!.name, "Lumen Sketch");
  assert.deepEqual(cockpit.formerProjectNames(cockpit.getProject("lumen")!), []);
  cockpit.updateProject("lumen", { name: "Lumen Final" });
  cockpit.upsertProject({ slug: "lumen", summary: "unchanged name" });
  assert.deepEqual(cockpit.formerProjectNames(cockpit.getProject("lumen")!), ["Lumen Sketch"]);
});

test("the product's own name passes although the cockpit has a project of that name", () => {
  cockpit.upsertProject({ slug: "cockpit", name: "Cockpit", folder: path.join(os.tmpdir(), "somewhere-else") });
  assert.equal(check("Open the cockpit app and triage").blocked, false);
});

test("a database file without the cockpit tables is no database: the loud warning, not silence", () => {
  const w = cloneWithWorktree();
  try {
    w.stage("notes.md", "Ask Zora Quillfeather about it");
    // A file with no tables at all, in the worktree, in the main checkout, or named by COCKPIT_DB.
    for (const dir of [w.tree, w.main]) {
      w.addDb(dir, "none");
      for (const from of [w.tree, w.main]) {
        const r = w.guard(from, ["pre-commit"]);
        if (from === w.main && dir === w.tree) continue; // the main checkout does not look into its worktrees
        assert.equal(r.blocked, false, r.out);
        assert.match(r.out, /⚠ cockpit guard: names and projects were NOT checked in this commit/);
        assert.match(r.out, /has no cockpit tables/);
      }
      fs.rmSync(path.join(dir, "data"), { recursive: true });
    }
    w.addDb(w.root, "none");
    assert.match(w.guard(w.tree, ["pre-push", "origin"], "", { COCKPIT_DB: path.join(w.root, "data", "cockpit.db") }).out, /were NOT checked in this push/);

    // The tables without any rows are a fresh install: quiet.
    w.addDb(w.main, "schema");
    const fresh = w.guard(w.tree, ["pre-commit"]);
    assert.equal(fresh.blocked, false, fresh.out);
    assert.doesNotMatch(fresh.out, /NOT checked|not checked/);
    // ...and an empty file next to it changes nothing.
    w.addDb(w.tree, "none");
    assert.doesNotMatch(w.guard(w.tree, ["pre-commit"]).out, /NOT checked/);
  } finally {
    w.done();
  }
});

test("COCKPIT_DB and COCKPIT_CONFIG add sources, they never hide the main checkout's", () => {
  const w = cloneWithWorktree();
  try {
    w.addData();
    w.addDb(w.tree, "schema"); // what a dev server started in the worktree leaves behind
    w.stage("notes.md", "Ask Zora Quillfeather about it");
    // Relative to the worktree, this is its own empty database.
    const r = w.guard(w.tree, ["pre-commit"], "", { COCKPIT_DB: "data/cockpit.db" });
    assert.equal(r.blocked, true, r.out);
    assert.match(r.out, /person in your cockpit/);

    // Another config is read as well as the main checkout's and the worktree's own.
    const other = path.join(w.root, "other.json");
    fs.writeFileSync(other, JSON.stringify({ guard: { block: ["tidewater"] } }));
    fs.writeFileSync(path.join(w.tree, "cockpit.config.json"), JSON.stringify({ exclude: ["driftwood"] }));
    for (const term of ["skunkworks", "tidewater", "driftwood"]) {
      assert.equal(w.guard(w.tree, ["check-text"], `Copied from ${term}`, { COCKPIT_CONFIG: other }).blocked, true, term);
    }
    // A database elsewhere adds its names too.
    const extra = path.join(w.root, "extra.db");
    const raw = new DatabaseSync(extra);
    raw.exec("CREATE TABLE projects (slug TEXT PRIMARY KEY, name TEXT NOT NULL, folder TEXT); CREATE TABLE entities (kind TEXT, name TEXT, slug TEXT, aliases TEXT)");
    raw.prepare("INSERT INTO projects (slug, name) VALUES (?, ?)").run("pebble", "Granite Ledger");
    raw.close();
    assert.equal(w.guard(w.tree, ["check-text"], "Notes for Granite Ledger", { COCKPIT_DB: extra }).blocked, true);
    assert.equal(w.guard(w.tree, ["check-text"], "Ask Zora Quillfeather about it", { COCKPIT_DB: extra }).blocked, true);
  } finally {
    w.done();
  }
});

test("cockpit.requireDatabase refuses a commit or push that cannot check names", () => {
  const w = cloneWithWorktree();
  try {
    w.stage("notes.md", "A clean line");
    const refused = /✗ cockpit guard blocked this (commit|push): names and projects could NOT be checked/;
    // Not set (a fresh clone that never ran setup): a warning only.
    assert.equal(w.guard(w.tree, ["pre-commit"]).blocked, false);

    w.git(w.main, "config", "cockpit.requireDatabase", "true"); // shared by the worktree
    for (const dir of [w.tree, w.main]) {
      for (const mode of [["pre-commit"], ["pre-push", "origin"]]) {
        const r = w.guard(dir, mode);
        assert.equal(r.blocked, true, r.out);
        assert.match(r.out, refused);
        assert.match(r.out, /cockpit\.requireDatabase/);
      }
    }
    // A file without tables is no database either; CI=true in the environment does not switch the flag off.
    w.addDb(w.main, "none");
    assert.equal(w.guard(w.tree, ["pre-commit"]).blocked, true);
    assert.equal(w.guard(w.tree, ["pre-commit"], "", { CI: "true" }).blocked, true);
    // Other modes are not gates.
    assert.equal(w.guard(w.tree, ["check-text"], "A clean line").blocked, false);

    // With a database, even an empty one, commits go through again.
    w.addDb(w.main, "schema");
    for (const mode of [["pre-commit"], ["pre-push", "origin"]]) {
      const r = w.guard(w.tree, mode);
      assert.equal(r.blocked, false, r.out);
      assert.doesNotMatch(r.out, /NOT/);
    }
    w.git(w.main, "config", "cockpit.requireDatabase", "false");
    fs.rmSync(path.join(w.main, "data"), { recursive: true });
    const off = w.guard(w.tree, ["pre-commit"]);
    assert.equal(off.blocked, false, off.out);
    assert.match(off.out, /⚠ cockpit guard: names and projects were NOT checked/);
  } finally {
    w.done();
  }
});

test("a worktree folder named after a private project does not unblock that project", () => {
  const w = cloneWithWorktree("moonbase-pricing");
  try {
    w.addData();
    w.stage("notes.md", "Notes from moonbase-pricing");
    const r = w.guard(w.tree, ["pre-commit"]);
    assert.equal(r.blocked, true, r.out);
    assert.match(r.out, /project in your cockpit/);
    assert.equal(w.guard(w.tree, ["check-text"], "Slides for Moonbase pricing").blocked, true);
    // The main checkout's own project is still skipped from there.
    assert.equal(w.guard(w.tree, ["check-text"], "orbit-deck now starts faster").blocked, false);
  } finally {
    w.done();
  }
});

test("a database that cannot be read blocks, with the guard's own message", () => {
  const w = cloneWithWorktree();
  try {
    w.stage("notes.md", "A clean line");
    w.addDb(w.main, "junk");
    for (const mode of [["pre-commit"], ["pre-push", "origin"], ["check-text"], ["scan"]]) {
      const r = w.guard(w.tree, mode, "A clean line");
      assert.equal(r.blocked, true, mode[0] + r.out);
      assert.match(r.out, /cockpit guard failed:/, mode[0]);
      assert.doesNotMatch(r.out, /\n\s+at /, mode[0]); // no stack trace
    }
    // Also next to a good database: nothing is skipped quietly.
    w.addData();
    w.addDb(w.tree, "junk");
    assert.match(w.guard(w.tree, ["pre-commit"]).out, /cockpit guard failed:/);
  } finally {
    w.done();
  }
});

test("a config file that cannot be parsed is reported loudly", () => {
  const w = cloneWithWorktree();
  try {
    w.addData();
    w.stage("notes.md", "A clean line");
    fs.writeFileSync(path.join(w.main, "cockpit.config.json"), '{ "exclude": ["skunkworks"], }');
    for (const mode of [["pre-commit"], ["check-text"]]) {
      const r = w.guard(w.tree, mode, "A clean line");
      assert.match(r.out, /⚠ cockpit guard: .*cockpit\.config\.json cannot be read as JSON/, mode[0]);
      assert.match(r.out, /"exclude" folders and "guard\.block" terms were NOT checked/);
    }
    // The database is still read.
    assert.equal(w.guard(w.tree, ["check-text"], "Ask Zora Quillfeather about it").blocked, true);
  } finally {
    w.done();
  }
});
