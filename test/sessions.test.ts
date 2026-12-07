// The Stop hook (scripts/session-stop.ts), the sessions table and how a new session sees the previous one.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { REPO, tempCockpit } from "./helpers.ts";

const { dir } = tempCockpit({ exclude: ["secret-stuff"] });
const db = await import("../lib/db.ts");
const { isCockpitRun } = await import("../lib/sessions.ts");
const root = path.join(dir, "projects");

/** A project folder that is a git repo with one commit and one uncommitted file. */
function gitProject(name: string) {
  const p = path.join(root, name);
  fs.mkdirSync(p, { recursive: true });
  const git = (...a: string[]) => spawnSync("git", a, { cwd: p, env: { ...process.env, GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@example.com" } });
  git("init", "-q", "-b", "main");
  fs.writeFileSync(path.join(p, "a.txt"), "a\n");
  git("add", "a.txt");
  git("commit", "-q", "--no-verify", "-m", "first");
  fs.writeFileSync(path.join(p, "b.txt"), "work in progress\n");
  return p;
}

function transcript(first: string) {
  const f = path.join(dir, `t-${Math.random().toString(36).slice(2)}.jsonl`);
  fs.writeFileSync(f, JSON.stringify({ type: "user", message: { content: first }, timestamp: new Date().toISOString() }) + "\n");
  return f;
}

function stop(input: Record<string, unknown>) {
  return spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "session-stop.ts")], {
    input: JSON.stringify(input),
    encoding: "utf8",
    env: process.env,
  });
}

test("the Stop hook saves the session's last reply and git state, once per session", () => {
  const cwd = gitProject("alpha");
  const id = "11111111-2222-3333-4444-555555555555";
  const t = transcript("Fix the login page");
  assert.equal(stop({ session_id: id, cwd, transcript_path: t, last_assistant_message: "First answer" }).status, 0);
  assert.equal(stop({ session_id: id, cwd, transcript_path: t, last_assistant_message: "Done: the form validates. Next: tests." }).status, 0);
  const [s] = db.listSessions({ project: "alpha" });
  assert.equal(s.id, id);
  assert.equal(s.turns, 2);
  assert.equal(s.branch, "main");
  assert.equal(s.dirty_files, 1);
  assert.equal(s.unpushed, null); // no upstream
  assert.match(s.last_message!, /Next: tests/);
  assert.equal(db.resumeCommand(id), `cd '${cwd}' && claude --resume ${id}`);
  db.recordSessionTurn({ id: "s-tilde", project: "tilde-test", cwd: "~/projects/it's here" });
  assert.equal(db.resumeCommand("s-tilde"), `cd ~/'projects/it'\\''s here' && claude --resume s-tilde`);
});

test("excluded folders and cockpit's own sync runs are not saved", () => {
  stop({ session_id: "aaaaaaaa-0000-0000-0000-000000000001", cwd: gitProject("secret-stuff"), transcript_path: transcript("Hello"), last_assistant_message: "x" });
  stop({ session_id: "aaaaaaaa-0000-0000-0000-000000000002", cwd: gitProject("beta"), transcript_path: transcript("/sync"), last_assistant_message: "x" });
  stop({ session_id: "aaaaaaaa-0000-0000-0000-000000000003", cwd: path.join(root, "beta"), transcript_path: transcript("Run the cockpit morning sync.\n\nWork in the folder"), last_assistant_message: "x" });
  assert.equal(db.listSessions({ project: "secret-stuff" }).length, 0);
  assert.equal(db.listSessions({ project: "beta" }).length, 0);
  assert.equal(isCockpitRun("/backfill 2026-11-01 2026-11-08"), true);
  assert.equal(isCockpitRun("Sync the calendar widget"), false);
});

test("bad input never fails: the hook exits 0 and saves nothing", () => {
  const before = db.listSessions({ limit: 100 }).length;
  assert.equal(spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "session-stop.ts")], { input: "not json", env: process.env }).status, 0);
  assert.equal(stop({ cwd: root }).status, 0);
  assert.equal(db.listSessions({ limit: 100 }).length, before);
});

test("a new session in the project is told how the previous one ended", () => {
  db.upsertProject({ slug: "alpha", name: "Alpha" });
  const r = spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "session-context.ts")], {
    input: JSON.stringify({ cwd: path.join(root, "alpha"), session_id: "99999999-0000-0000-0000-000000000000" }),
    encoding: "utf8",
    env: process.env,
  });
  const ctx = JSON.parse(r.stdout).hookSpecificOutput.additionalContext as string;
  assert.match(ctx, /Last session here ended .*1 uncommitted file\(s\)/);
  assert.match(ctx, /claude --resume 11111111-2222-3333-4444-555555555555/);
  assert.match(ctx, /It ended with Claude saying: Done: the form validates/);
  // The session itself is not shown its own end.
  const self = spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "session-context.ts")], {
    input: JSON.stringify({ cwd: path.join(root, "alpha"), session_id: "11111111-2222-3333-4444-555555555555" }),
    encoding: "utf8",
    env: process.env,
  });
  assert.doesNotMatch(JSON.parse(self.stdout).hookSpecificOutput.additionalContext, /Last session here/);
});

test("latest session per project", () => {
  db.recordSessionTurn({ id: "s-old", project: "gamma", cwd: "/x", at: "2026-12-01T10:00:00.000Z" });
  db.recordSessionTurn({ id: "s-new", project: "gamma", cwd: "/x", dirty_files: 3, at: "2026-12-02T10:00:00.000Z" });
  const latest = db.listSessions({ latestPerProject: true, limit: 50 }).filter((s) => s.project === "gamma");
  assert.deepEqual(latest.map((s) => s.id), ["s-new"]);
});
