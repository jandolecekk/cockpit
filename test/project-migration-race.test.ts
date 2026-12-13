// The colour migration when several processes share the file: the app, the MCP server and the hooks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { REPO, tempCockpit } from "./helpers.ts";

const { dir } = tempCockpit();

/** A database as 0.3.0 left it: no colour column, user_version 1, a few projects. */
function oldDatabase(name: string): string {
  const file = path.join(dir, name);
  const old = new DatabaseSync(file);
  old.exec(`
CREATE TABLE projects (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  summary TEXT,
  left_off TEXT,
  next_step TEXT,
  folder TEXT,
  updated_at TEXT NOT NULL,
  last_activity TEXT
);
PRAGMA journal_mode = WAL;
PRAGMA user_version = 1;`);
  const ins = old.prepare("INSERT INTO projects (slug, name, updated_at, last_activity) VALUES (?, ?, '2026-01-01T08:00:00.000Z', ?)");
  for (let i = 0; i < 6; i++) ins.run(`p${i}`, `Project ${i}`, `2026-02-0${i + 1}T08:00:00.000Z`);
  old.close();
  return file;
}

/** Run a script in its own process on `file`; resolves with its output. */
function run(file: string, script: string): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--no-warnings", "--input-type=module", "-e", script], {
      cwd: REPO,
      env: { ...process.env, COCKPIT_DB: file },
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}

const OPEN = `const db = await import("./lib/db.ts"); console.log(JSON.stringify(db.listProjects({ includeDone: true }).map((p) => [p.slug, p.color]).sort()));`;

test("processes opening an old database at the same moment all succeed and agree on the colours", async () => {
  const file = oldDatabase("race.db");
  const results = await Promise.all(Array.from({ length: 6 }, () => run(file, OPEN)));
  for (const r of results) assert.equal(r.code, 0, r.out);
  const seen = new Set(results.map((r) => r.out.trim()));
  assert.equal(seen.size, 1, [...seen].join("\n"));
  const colors = (JSON.parse([...seen][0]) as [string, string | null][]).map(([, c]) => c);
  assert.ok(colors.every(Boolean));
  assert.equal(new Set(colors).size, 6);
  const check = new DatabaseSync(file);
  const cols = (check.prepare("PRAGMA table_info(projects)").all() as { name: string }[]).filter((c) => c.name === "color");
  check.close();
  assert.equal(cols.length, 1);
});

test("an open that fails because the file is busy is not cached: the next call migrates", async () => {
  const file = oldDatabase("busy.db");
  // Another process holds the write lock for longer than the 5 s busy timeout.
  const holder = spawn(
    process.execPath,
    [
      "--no-warnings",
      "--input-type=module",
      "-e",
      `import { DatabaseSync } from "node:sqlite"; const d = new DatabaseSync(process.env.COCKPIT_DB); d.exec("BEGIN IMMEDIATE"); console.log("locked"); setTimeout(() => { d.exec("ROLLBACK"); d.close(); }, 6500);`,
    ],
    { env: { ...process.env, COCKPIT_DB: file } },
  );
  await new Promise((resolve) => holder.stdout.once("data", resolve));
  const released = new Promise((resolve) => holder.on("close", resolve));

  process.env.COCKPIT_DB = file;
  const db = await import("../lib/db.ts");
  assert.throws(() => db.getDb(), /locked|busy/i);
  assert.equal((globalThis as unknown as { __cockpitDb?: unknown }).__cockpitDb, undefined);

  await released;
  const colors = db.listProjects({ includeDone: true }).map((p) => p.color);
  assert.equal(colors.length, 6);
  assert.equal(new Set(colors).size, 6);
  assert.ok(colors.every(Boolean));
});
