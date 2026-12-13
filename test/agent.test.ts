// "Work on it": the command that opens the agent on a task must be safe to paste into a shell
// whatever the task or the folder holds, and a session opened by it is linked to its task.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { REPO, tempCockpit } from "./helpers.ts";

const { dir, db: dbFile, cfg } = tempCockpit();
const { agentCommand, shellDir, shellQuote, taskIdOfPrompt, taskPrompt } = await import("../lib/agent.ts");

/** Run a command line in a real shell and return what it printed. */
const sh = (cmd: string, cwd = dir) => {
  const r = spawnSync("/bin/sh", ["-c", cmd], { cwd, encoding: "utf8", env: { ...process.env, HOME: dir } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

const NASTY = [
  `it's "quoted"`,
  "back`touch pwned-backtick`ticks",
  "sub $(touch pwned-subshell) shell",
  "var $HOME ${HOME} $& $' $`",
  "semi; touch pwned-semi && echo x | cat > pwned-pipe",
  "line one\nline two\n\n'; touch pwned-newline; '",
  "-n --help \\ trailing backslash\\",
  "ends with a quote'",
];

test("a quoted prompt reaches the program unchanged and runs nothing, whatever it holds", () => {
  for (const text of NASTY) {
    // printf %s prints its one argument as it got it.
    assert.equal(sh(agentCommand("printf %s {prompt}", text)), text);
    assert.equal(sh(`printf %s ${shellQuote(text)}`), text);
  }
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith("pwned")), []);
});

test("the folder is quoted too; a leading ~ still expands", () => {
  const odd = path.join(dir, "it's $(touch pwned-dir) `x` here");
  fs.mkdirSync(odd);
  assert.equal(sh(agentCommand("pwd -P; printf %s {prompt}", "hi", odd)).trim(), `${fs.realpathSync(odd)}\nhi`);
  fs.mkdirSync(path.join(dir, "projects", "web site"), { recursive: true });
  assert.equal(agentCommand("claude {prompt}", "hi", "~/projects/web site"), `cd ~/'projects/web site' && claude 'hi'`);
  assert.equal(sh(`cd ${shellDir("~/projects/web site")} && pwd -P`).trim(), fs.realpathSync(path.join(dir, "projects", "web site")));
  assert.equal(shellDir("-rf"), `'./-rf'`);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith("pwned")), []);
});

test("the template: default, another agent, {prompt} more than once or missing", () => {
  assert.equal(agentCommand(undefined, "do it"), `claude 'do it'`);
  assert.equal(agentCommand("  ", "do it"), `claude 'do it'`);
  assert.equal(agentCommand("codex --full-auto {prompt}", "do it", "/work/site"), `cd '/work/site' && codex --full-auto 'do it'`);
  assert.equal(agentCommand("echo {prompt} | agent --stdin # {prompt}", "a"), `echo 'a' | agent --stdin # 'a'`);
  assert.equal(agentCommand("aider --message", "a"), `aider --message 'a'`);
});

test("the prompt carries the task, why it is here, the project's state and the cockpit id", () => {
  const p = taskPrompt(
    { id: 42, title: "Ship the pricing page", notes: "Tiers come from the calculator.\r\nCheck mobile.", source: "meeting Pricing review", source_ref: "https://example.com/m/1", created_by: "claude" },
    { name: "Website", left_off: "Pricing page reads the tiers.", next_step: "Wire the price IDs." },
  );
  assert.match(p, /^Work with me on this task: Ship the pricing page\n/);
  assert.match(p, /Notes:\nTiers come from the calculator\.\nCheck mobile\./);
  assert.match(p, /Why it is here: created by Claude from meeting Pricing review \(https:\/\/example\.com\/m\/1\)/);
  assert.match(p, /Project Website:\nWhere I left off: Pricing page reads the tiers\.\nNext step: Wire the price IDs\./);
  assert.match(p, /This is cockpit task #42\./);
  assert.equal(taskIdOfPrompt(p), 42);
  // Bare task: no empty sections. Control characters never reach the terminal.
  const bare = taskPrompt({ id: 7, title: "Tidy\u001b[31m up\u0007\nnow", notes: null, source: null, source_ref: null, created_by: "me" });
  assert.equal(bare, "Work with me on this task: Tidy[31m up now\n\nThis is cockpit task #7. If the cockpit tools are available, set it to doing now, and when the work is finished close it with evidence.");
  assert.equal(taskPrompt({ id: 1, title: "x", notes: "n".repeat(5000), source: null, source_ref: null, created_by: "me" }).length < 1800, true);
});

test("a task id is read only from the cockpit's own wording", () => {
  assert.equal(taskIdOfPrompt("Fix it. This is cockpit task #12."), 12);
  assert.equal(taskIdOfPrompt("see issue #12 and task 13"), null);
  assert.equal(taskIdOfPrompt(null), null);
});

// ---------- with a database ----------

const db = await import("../lib/db.ts");
const { reloadConfig } = await import("../lib/config.ts");

test("work command of a task: project folder, config template, and no cd without a folder", () => {
  db.upsertProject({ slug: "website", name: "Website", folder: "~/projects/web site", left_off: "Hero is done." });
  const { task } = db.createTask({ title: "Ship `it` $(now)", project: "website", created_by: "me" });
  const w = db.workCommand(task);
  assert.equal(w.hasFolder, true);
  assert.equal(w.agent, "Claude");
  assert.ok(w.command.startsWith(`cd ~/'projects/web site' && claude 'Work with me on this task: Ship \`it\` $(now)\n`));
  assert.match(w.command, /Where I left off: Hero is done\./);
  assert.ok(w.command.endsWith(`close it with evidence.'`));
  assert.deepEqual(db.getTaskDetail(task.id)!.work, w);

  const loose = db.createTask({ title: "No project here", created_by: "me" }).task;
  assert.deepEqual([db.workCommand(loose).hasFolder, db.workCommand(loose).command.startsWith("claude '")], [false, true]);

  fs.writeFileSync(cfg, JSON.stringify({ ...JSON.parse(fs.readFileSync(cfg, "utf8")), agent: { command: "myagent run {prompt}", name: "My agent" } }));
  reloadConfig();
  const other = db.workCommand(loose);
  assert.ok(other.command.startsWith("myagent run 'Work with me"));
  assert.equal(other.agent, "My agent");
});

test("the Stop hook links a session to the task its opening prompt names; the link survives later turns", () => {
  const { task } = db.createTask({ title: "Linked work", project: "website", created_by: "me" });
  const cwd = path.join(dir, "projects", "website");
  fs.mkdirSync(cwd, { recursive: true });
  const transcript = (first: string) => {
    const f = path.join(dir, `t-${Math.random().toString(36).slice(2)}.jsonl`);
    fs.writeFileSync(f, JSON.stringify({ type: "user", message: { content: first } }) + "\n");
    return f;
  };
  const stop = (input: Record<string, unknown>) =>
    spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "session-stop.ts")], { input: JSON.stringify(input), encoding: "utf8", env: process.env });
  const opening = transcript(taskPrompt(task));
  assert.equal(stop({ session_id: "s-linked", cwd, transcript_path: opening, last_assistant_message: "Started on it." }).status, 0);
  assert.equal(stop({ session_id: "s-linked", cwd, transcript_path: opening, last_assistant_message: "Half way." }).status, 0);
  stop({ session_id: "s-plain", cwd, transcript_path: transcript("Something else"), last_assistant_message: "x" });
  stop({ session_id: "s-ghost", cwd, transcript_path: transcript("This is cockpit task #999999."), last_assistant_message: "x" });

  const [s] = db.listSessions({ task: task.id });
  assert.deepEqual([s.id, s.task_id, s.turns, s.last_message], ["s-linked", task.id, 2, "Half way."]);
  // A turn recorded without the task (e.g. by older code) keeps the link.
  db.recordSessionTurn({ id: "s-linked", project: "website", cwd });
  assert.equal(db.listSessions({ task: task.id })[0].task_id, task.id);
  assert.equal(db.listSessions({ project: "website", limit: 50 }).find((x) => x.id === "s-plain")!.task_id, null);
  assert.equal(db.listSessions({ project: "website", limit: 50 }).find((x) => x.id === "s-ghost")!.task_id, null); // no such task

  const detail = db.getTaskDetail(task.id)!;
  assert.deepEqual(detail.sessions.map((x) => [x.id, x.resume]), [["s-linked", `cd '${cwd}' && claude --resume s-linked`]]);
  assert.equal(db.latestTaskSessions([task.id, 999])[task.id].id, "s-linked");
  assert.deepEqual(db.latestTaskSessions([]), {});
});

test("starting work moves the task to doing with a history line; closed tasks stay closed", () => {
  const start = (id: number) => db.changeTask(id, (t) => (["done", "dropped", "doing"].includes(t.status) ? null : { status: "doing", reviewed: 1 }));
  const { task } = db.createTask({ title: "Start me", created_by: "me" });
  assert.equal(start(task.id)!.status, "doing");
  assert.deepEqual(db.listTaskEvents(task.id).map((e) => `${e.kind}:${e.new_value}`), ["status:doing", "created:todo"]);
  start(task.id);
  assert.equal(db.listTaskEvents(task.id).length, 2);
  db.updateTask(task.id, { status: "done" });
  assert.equal(start(task.id)!.status, "done");
});

test("a database from before the link gets sessions.task_id; its sessions are kept", () => {
  const reopen = () => {
    const g = globalThis as unknown as { __cockpitDb?: DatabaseSync };
    g.__cockpitDb?.close();
    delete g.__cockpitDb;
  };
  reopen();
  // Rebuild the sessions table as 0.4.0 had it, with a row in it.
  const raw = new DatabaseSync(dbFile);
  raw.exec(`DROP INDEX IF EXISTS sessions_task;
    ALTER TABLE sessions RENAME TO sessions_new;
    CREATE TABLE sessions (id TEXT PRIMARY KEY, project TEXT, cwd TEXT NOT NULL, branch TEXT, dirty_files INTEGER, unpushed INTEGER,
      last_message TEXT, turns INTEGER NOT NULL DEFAULT 0, started_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    INSERT INTO sessions SELECT id, project, cwd, branch, dirty_files, unpushed, last_message, turns, started_at, updated_at FROM sessions_new;
    DROP TABLE sessions_new;`);
  const before = Number((raw.prepare("SELECT COUNT(*) AS c FROM sessions").get() as { c: number }).c);
  const tasksBefore = Number((raw.prepare("SELECT COUNT(*) AS c FROM tasks").get() as { c: number }).c);
  raw.close();
  assert.ok(before >= 3);

  const all = db.listSessions({ limit: 100 }); // opens the database again: migrates
  assert.equal(all.length, before);
  assert.ok(all.every((s) => s.task_id === null));
  assert.equal(all.find((s) => s.id === "s-linked")!.last_message, "Half way.");
  assert.equal(Number((db.getDb().prepare("SELECT COUNT(*) AS c FROM tasks").get() as { c: number }).c), tasksBefore);
  // Opening once more changes nothing, and the column works.
  reopen();
  const { task } = db.createTask({ title: "After the migration", created_by: "me" });
  assert.equal(db.recordSessionTurn({ id: "s-after", project: "website", cwd: dir, task_id: task.id }).task_id, task.id);
});
