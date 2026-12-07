// The read-only collector against a fake home folder with Claude Code transcripts and git repos.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { REPO, tempCockpit } from "./helpers.ts";

const { dir, db, cfg } = tempCockpit({ exclude: ["secret"] });
const home = path.join(dir, "home");
const projects = path.join(dir, "projects");
const now = Date.now();
const ts = (minAgo: number) => new Date(now - minAgo * 60e3).toISOString();

function transcript(name: string, cwd: string, lines: object[]) {
  const d = path.join(home, ".claude", "projects", cwd.replace(/\//g, "-"));
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${name}.jsonl`), lines.map((l) => JSON.stringify(l)).join("\n") + "\nnot json\n");
}
const user = (cwd: string, t: number, content: unknown, extra = {}) => ({ type: "user", cwd, timestamp: ts(t), message: { content }, ...extra });
const assistant = (cwd: string, t: number, text: string) => ({ type: "assistant", cwd, timestamp: ts(t), message: { content: [{ type: "text", text }] } });

for (const p of ["alpha", "beta", "secret"]) fs.mkdirSync(path.join(projects, p), { recursive: true });
const alpha = path.join(projects, "alpha");
transcript("s1", alpha, [
  user(alpha, 30, "Add a pricing toggle to the calculator"),
  user(alpha, 29, [{ type: "tool_result", content: "lots of tool output" }]),
  assistant(alpha, 28, "Added the toggle and two tests."),
  user(alpha, 60 * 30, "An old prompt outside the window"),
]);
transcript("s2", alpha, [user(alpha, 20, "/sync"), assistant(alpha, 19, "Synced.")]);
transcript("s3", path.join(projects, "secret"), [user(path.join(projects, "secret"), 10, "private work")]);

const git = (...a: string[]) => execFileSync("git", ["-C", alpha, ...a], { stdio: "pipe" });
git("init", "-q");
git("config", "user.email", "me@example.com");
git("config", "user.name", "Me");
fs.writeFileSync(path.join(alpha, "a.txt"), "x");
git("add", ".");
git("commit", "-q", "-m", "Pricing toggle");

const out = JSON.parse(
  execFileSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "collect.ts"), "--since", ts(120), "--json"], {
    env: { ...process.env, HOME: home, COCKPIT_DB: db, COCKPIT_CONFIG: cfg },
    encoding: "utf8",
  }),
);

test("sessions are mapped to the project folder they ran in", () => {
  assert.ok(out.projects.alpha, JSON.stringify(Object.keys(out.projects)));
  assert.equal(out.projects.alpha.sessions.length, 1);
});

test("only the user's prompts and Claude's replies in the window are read", () => {
  const s = out.projects.alpha.sessions[0];
  assert.deepEqual(s.prompts.map((p: any) => p.text), ["Add a pricing toggle to the calculator"]);
  assert.deepEqual(s.replies, ["Added the toggle and two tests."]);
});

test("cockpit's own /sync runs are skipped", () => {
  assert.ok(!out.projects.alpha.sessions.some((s: any) => s.id === "s2"));
});

test("excluded folders never show up", () => {
  assert.equal(out.projects.secret, undefined);
});

test("the user's git commits in the window are included", () => {
  assert.ok(out.projects.alpha.commits.some((c: string) => c.includes("Pricing toggle")));
});
