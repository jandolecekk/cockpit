// The privacy guard (scripts/guard.ts check-text). Test strings are built at run time,
// so this file itself passes `npm run guard`.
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

function check(text: string) {
  const r = spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "guard.ts"), "check-text"], {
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
  const r = spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "guard.ts"), "check-diff"], {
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
  const r = spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "guard.ts"), "history"], {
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
  const r = spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "guard.ts"), "pre-push", "origin"], {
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

function cloneWithWorktree() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "guard-worktree-")));
  const main = path.join(root, "orbit-deck");
  const tree = path.join(root, "trees", "side-branch");
  for (const f of ["scripts/guard.ts", "scripts/guard-source.ts", "scripts/git-hooks/allowlist.txt", "lib/config.ts"]) {
    fs.mkdirSync(path.dirname(path.join(main, f)), { recursive: true });
    fs.copyFileSync(path.join(REPO, f), path.join(main, f));
  }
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
  return { root, main, tree, guard, addData, stage, done: () => fs.rmSync(root, { recursive: true, force: true }) };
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
  cockpit.upsertProject({ slug: "atlas", name: "Amber Quay" }); // renamed over MCP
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
  const r = spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "guard.ts"), "check-text"], {
    input: "Notes for Granite Ledger",
    env: { ...process.env, COCKPIT_DB: old, COCKPIT_CONFIG: cfg },
    encoding: "utf8",
  });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status !== 0, true, r.stdout + r.stderr);
});
