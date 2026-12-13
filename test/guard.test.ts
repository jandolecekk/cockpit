// The privacy guard (scripts/guard.ts check-text). Test strings are built at run time,
// so this file itself passes `npm run guard`.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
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
