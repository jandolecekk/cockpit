// A database from before project colours (0.3.0) gets the column and distinct colours on the first open.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { tempCockpit } from "./helpers.ts";

const { db: dbFile } = tempCockpit();

// The projects table as 0.3.0 created it, already at user_version 1.
const old = new DatabaseSync(dbFile);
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
PRAGMA user_version = 1;`);
const ins = old.prepare("INSERT INTO projects (slug, name, status, updated_at, last_activity) VALUES (?, ?, ?, ?, ?)");
ins.run("quiet", "Quiet", "active", "2026-01-01T08:00:00.000Z", "2026-01-02T08:00:00.000Z");
ins.run("busy", "Busy", "active", "2026-01-01T08:00:00.000Z", "2026-03-01T08:00:00.000Z");
ins.run("never", "Never touched", "paused", "2026-02-01T08:00:00.000Z", null);
ins.run("shipped", "Shipped", "done", "2026-01-01T08:00:00.000Z", "2026-03-05T08:00:00.000Z");
for (let i = 0; i < 9; i++) ins.run(`more-${i}`, `More ${i}`, "active", "2025-12-01T08:00:00.000Z", `2025-12-${10 + i}T08:00:00.000Z`);
old.close();

const db = await import("../lib/db.ts");
const { PROJECT_COLORS } = await import("../lib/ui-format.ts");

const colors = () => Object.fromEntries(db.listProjects({ includeDone: true }).map((p) => [p.slug, p.color]));
function reopen() {
  const g = globalThis as unknown as { __cockpitDb?: DatabaseSync };
  g.__cockpitDb?.close();
  delete g.__cockpitDb;
}

test("the first open adds the column and gives the live projects distinct colours, most recently active first", () => {
  const c = colors();
  // Live projects by last activity (falling back to updated_at): busy, never, quiet, then the rest; archived ones last.
  assert.equal(c.busy, PROJECT_COLORS[0]);
  assert.equal(c.never, PROJECT_COLORS[1]);
  assert.equal(c.quiet, PROJECT_COLORS[2]);
  const live = db.listProjects().map((p) => p.color);
  assert.equal(live.length, 12);
  assert.ok(live.every((x) => PROJECT_COLORS.includes(x as never)));
  // Twelve live projects on a palette of ten: every colour is used, none more than twice.
  assert.equal(new Set(live).size, PROJECT_COLORS.length);
  const most = Math.max(...PROJECT_COLORS.map((x) => live.filter((y) => y === x).length));
  assert.equal(most, 2);
  assert.ok(c.shipped);
});

test("the rows keep everything else", () => {
  const p = db.getProject("busy")!;
  assert.equal(p.name, "Busy");
  assert.equal(p.last_activity, "2026-03-01T08:00:00.000Z");
  assert.equal(p.updated_at, "2026-01-01T08:00:00.000Z");
});

test("opening again changes nothing", () => {
  const before = colors();
  reopen();
  assert.deepEqual(colors(), before);
});

test("a row written without a colour (a process still on older code) gets one at the next open; the others keep theirs", () => {
  const before = colors();
  reopen();
  const raw = new DatabaseSync(dbFile);
  raw.prepare("INSERT INTO projects (slug, name, updated_at) VALUES ('late', 'Late', '2026-04-01T08:00:00.000Z')").run();
  raw.close();
  const after = colors();
  assert.ok(PROJECT_COLORS.includes(after.late as never));
  delete after.late;
  assert.deepEqual(after, before);
});

test("the column was added exactly once", () => {
  const cols = (new DatabaseSync(dbFile).prepare("PRAGMA table_info(projects)").all() as { name: string }[]).map((x) => x.name);
  assert.equal(cols.filter((x) => x === "color").length, 1);
});

test("the first open also adds the former names column, empty, and a rename fills it", () => {
  assert.equal(db.getProject("never")!.former_names, null);
  db.updateProject("never", { name: "Seldom touched" });
  assert.deepEqual(db.formerProjectNames(db.getProject("never")!), ["Never touched"]);
  reopen(); // a second open changes nothing
  assert.deepEqual(db.formerProjectNames(db.getProject("never")!), ["Never touched"]);
  // A name that only repeats the slug is not kept: the slug is blocked anyway.
  db.updateProject("busy", { name: "Busier" });
  assert.deepEqual(db.formerProjectNames(db.getProject("busy")!), []);
});
