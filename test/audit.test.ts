// The data audit (lib/audit.ts, scripts/audit.ts, get_audit, the /audit skill): every finding kind
// on a fixture with made-up names, and nothing written to the database.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { REPO, tempCockpit } from "./helpers.ts";

const { dir, db: dbFile, cfg } = tempCockpit();
const db = await import("../lib/db.ts");
const audit = await import("../lib/audit.ts");
const { localDate } = await import("../lib/config.ts");

const sql = db.getDb();
const DAY = 86400000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const dayAgo = (days: number) => localDate(new Date(Date.now() - days * DAY));
const today = localDate();

// ---------- the fixture ----------

const ctx = (c: Parameters<typeof db.pushContext>[0], daysAgo = 1) => {
  const { item } = db.pushContext({ ts: ago(daysAgo), ...c });
  return item.id;
};

// People and topics. Mentions come from context items, as /sync tags them.
ctx({ project: "atlas", kind: "meeting", title: "Atlas weekly", people: ["Anna Novak", "Martin Novak", "Martin Svoboda"], topics: ["Pricing benchmarks"], source_ref: "m-1" });
ctx({ project: "atlas", kind: "meeting", title: "Atlas planning", people: ["Anna Novak", "Jon Fictional"], source_ref: "m-2" });
ctx({ project: "atlas", kind: "note", title: "Atlas notes", people: ["John Fictional"], source_ref: "n-1" });
ctx({ project: "atlas", kind: "session", title: "Old session", people: ["Olga Oldtimer"], source_ref: "s-old" }, 200);
// "Anna" alone: a bare first name next to the one full name it would resolve to. Saved under its own slug by hand.
const insertEntity = (kind: string, slug: string, name: string, aliases: string | null = null) =>
  Number(sql.prepare("INSERT INTO entities (kind, slug, name, aliases, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(kind, slug, name, aliases, ago(5), ago(5)).lastInsertRowid);
const annaBare = insertEntity("person", "anna-bare", "Anna");
const annaItem = ctx({ project: "atlas", kind: "note", title: "Anna's note", source_ref: "n-2" });
sql.prepare("INSERT INTO context_entities (context_id, entity_id) VALUES (?, ?)").run(annaItem, annaBare);
// Same name once accents and case are ignored (an entry renamed by hand).
insertEntity("person", "c-martin", "Chloé Martin");
insertEntity("person", "chloe-martin", "Chloe Martin");
// One answers to the other's name: a former name kept as an alias.
insertEntity("topic", "billing-tool", "Billing tool", "Invoicer");
insertEntity("topic", "invoicer", "Invoicer");
// The same words in another order.
insertEntity("topic", "benchmarks-pricing", "Benchmarks pricing");
// Never mentioned.
db.upsertEntity({ kind: "topic", name: "Lonely topic" });

const id = (name: string) => (sql.prepare("SELECT id FROM entities WHERE name = ?").get(name) as { id: number }).id;

// Projects.
db.upsertProject({ slug: "sleepy", name: "Sleepy", status: "active", last_activity: ago(45) });
db.upsertProject({ slug: "never-touched", name: "Never touched", status: "active" });
db.upsertProject({ slug: "resting", name: "Resting", status: "paused", last_activity: ago(200) });
db.upsertProject({ slug: "busy-sessions", name: "Busy sessions", status: "active", last_activity: ago(90) });
sql.prepare("UPDATE projects SET updated_at = ? WHERE slug IN ('sleepy', 'never-touched', 'resting', 'busy-sessions')").run(ago(40));
sql.prepare("INSERT INTO sessions (id, project, cwd, turns, started_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run("sess-1", "busy-sessions", "/tmp/x", 3, ago(2), ago(2));

// Tasks.
const task = (title: string, extra: Record<string, unknown> = {}) =>
  db.createTask({ title, project: "atlas", created_by: "me", allow_similar: true, ...extra }).task.id;
const oldUndated = task("Rewrite the onboarding deck");
const recentUndated = task("Tidy the backlog");
const oldDated = task("Renew the domain", { due: dayAgo(-10) });
const waitingStale = task("Pricing sign-off", { status: "waiting", waiting_on: "Erin Example", due: dayAgo(20) });
const waitingAhead = task("Legal review", { status: "waiting", waiting_on: "Erin Example", due: dayAgo(-5) });
const waitingFresh = task("Copy review", { status: "waiting", waiting_on: "Erin Example", due: dayAgo(1) });
const waitingToday = task("Logo files", { status: "waiting", waiting_on: "Erin Example", due: today });
const orphanTask = task("Archive the old site", { project: "gone" });
const age = (days: number, ...ids: number[]) => {
  for (const t of ids) sql.prepare("UPDATE tasks SET created_at = ?, updated_at = ? WHERE id = ?").run(ago(days), ago(days), t);
};
age(70, oldUndated, oldDated);
age(30, recentUndated);
age(20, waitingStale, waitingAhead, waitingToday);
age(3, waitingFresh);
sql.prepare("UPDATE tasks SET reviewed = 1").run(); // triaged: tasks still new from Claude are not "old"

// Context pointing at projects that are gone, and context without a source.
const orphanCtx = ctx({ project: "vanished", kind: "note", title: "Vanished note", source_ref: "n-3" });
const relatedCtx = ctx({ project: "atlas", kind: "note", title: "Linked elsewhere", related_projects: ["vanished"], source_ref: "n-4" });
const unsourced = ctx({ project: "atlas", kind: "note", title: "Where did this come from" });
const hiddenUnsourced = ctx({ project: "atlas", kind: "note", title: "Hidden and unsourced" });
sql.prepare("UPDATE context_items SET hidden_at = ? WHERE id = ?").run(ago(0), hiddenUnsourced);
sql.prepare("DELETE FROM projects WHERE slug IN ('gone', 'vanished')").run();

// ---------- read-only ----------

/** A fingerprint of every row of every table, and the connection's change counter. */
function snapshot() {
  const tables = (sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  const hash = crypto.createHash("sha256");
  // Rows sorted as text: some tables (the search index's) have no rowid to order by.
  for (const t of tables) hash.update(t + JSON.stringify(sql.prepare(`SELECT * FROM "${t}"`).all().map((r) => JSON.stringify(r, (_k, v) => (v instanceof Uint8Array ? Buffer.from(v).toString("hex") : v))).sort()));
  const changes = (sql.prepare("SELECT total_changes() AS n").get() as { n: number }).n;
  return { hash: hash.digest("hex"), changes, size: fs.statSync(dbFile).size };
}

const before = snapshot();
const report = audit.runAudit({ limit: null });
const of = (kind: string) => report.findings.filter((f) => f.kind === kind);

test("the audit writes nothing and leaves the connection writable", () => {
  audit.runAudit();
  audit.runAudit({ limit: 0 });
  const after = snapshot();
  assert.equal(after.hash, before.hash, "every row is unchanged");
  assert.equal(after.changes, before.changes, "no statement changed a row");
  assert.equal((sql.prepare("PRAGMA query_only").get() as { query_only: number }).query_only, 0);
  // Writes work again afterwards (query_only is only on while the audit runs).
  const t = db.createTask({ title: "Written after the audit", project: "atlas", created_by: "me" });
  assert.equal(t.duplicate, false);
  db.updateTask(t.task.id, { status: "dropped" });
});

test("likely duplicates: same name, a name the other answers to, a bare first name, a near spelling, words reordered", () => {
  const pairs = of("duplicate_entity").map((f) => [f.reason, f.items[0].name, f.items[1].name]);
  assert.ok(pairs.some(([r, a, b]) => r === "same_name" && [a, b].sort().join("|") === "Chloe Martin|Chloé Martin"));
  assert.ok(pairs.some(([r, a, b]) => r === "alias" && [a, b].sort().join("|") === "Billing tool|Invoicer"));
  // A bare first name merges into the full name, whatever the counts.
  assert.ok(pairs.some(([r, a, b]) => r === "first_name" && a === "Anna" && b === "Anna Novak"));
  assert.ok(pairs.some(([r, a, b]) => r === "similar" && [a, b].sort().join("|") === "John Fictional|Jon Fictional"));
  assert.ok(pairs.some(([r, a, b]) => r === "similar" && [a, b].sort().join("|") === "Benchmarks pricing|Pricing benchmarks"));
  // Two different full names with the same first or last name are two people.
  for (const [, a, b] of pairs) {
    assert.notDeepEqual([a, b].sort(), ["Martin Novak", "Martin Svoboda"]);
    assert.notDeepEqual([a, b].sort(), ["Anna Novak", "Martin Novak"]);
  }
  assert.equal(pairs.length, 5, JSON.stringify(pairs));
});

test("a duplicate proposes merging the one with fewer mentions into the other", () => {
  const f = of("duplicate_entity").find((x) => x.reason === "similar" && x.items.some((i) => i.name === "Pricing benchmarks"))!;
  assert.equal(f.items[1].name, "Pricing benchmarks", "the mentioned one survives");
  assert.deepEqual(f.mentions, [0, 1]);
  assert.deepEqual(f.action, {
    tool: "merge_entities",
    args: { from_id: id("Benchmarks pricing"), into_id: id("Pricing benchmarks") },
    note: f.action.note,
  });
  const anna = of("duplicate_entity").find((x) => x.reason === "first_name")!;
  assert.deepEqual(anna.action.args, { from_id: annaBare, into_id: id("Anna Novak") });
  assert.equal(anna.items[0].kind, "person");
});

test("people and topics never mentioned, and ones quiet for over 90 days", () => {
  const never = of("entity_never_mentioned").map((f) => f.items[0].name).sort();
  assert.deepEqual(never, ["Benchmarks pricing", "Billing tool", "Chloe Martin", "Chloé Martin", "Invoicer", "Lonely topic"]);
  const lonely = of("entity_never_mentioned").find((f) => f.items[0].name === "Lonely topic")!;
  assert.equal(lonely.action.tool, null, "nothing to apply: entities are never deleted");
  assert.equal(lonely.since, today);
  const quiet = of("entity_quiet");
  assert.deepEqual(quiet.map((f) => f.items[0].name), ["Olga Oldtimer"]);
  assert.equal(quiet[0].days, 200);
  assert.equal(quiet[0].since, dayAgo(200));
  assert.equal(quiet[0].action.tool, null);
});

test("active projects with no activity for over 30 days; paused ones and ones with recent sessions are fine", () => {
  const quiet = of("project_quiet");
  assert.deepEqual(quiet.map((f) => f.items[0].id).sort(), ["never-touched", "sleepy"]);
  const sleepy = quiet.find((f) => f.items[0].id === "sleepy")!;
  assert.equal(sleepy.days, 45);
  assert.equal(sleepy.since, dayAgo(45));
  assert.equal(sleepy.never_active, undefined);
  assert.deepEqual(sleepy.action.args, { slug: "sleepy", status: "paused" });
  assert.equal(sleepy.action.tool, "upsert_project");
  const never = quiet.find((f) => f.items[0].id === "never-touched")!;
  assert.equal(never.never_active, true);
  assert.equal(never.since, dayAgo(40));
});

test("open tasks without a due date untouched for over 60 days (the weekly review's rule, longer)", () => {
  const old = of("task_old_undated");
  assert.deepEqual(old.map((f) => f.items[0].id), [oldUndated]);
  assert.equal(old[0].days, 70);
  assert.equal(old[0].items[0].project, "atlas");
  assert.equal(old[0].action.tool, "update_task");
  // Evidence and user_confirmed are the skill's to add, after the user's yes.
  assert.deepEqual(old[0].action.args, { id: oldUndated, status: "dropped" });
  assert.ok(!old.some((f) => f.items[0].id === recentUndated || f.items[0].id === oldDated));
});

test("waiting tasks with no follow-up for 14 days or more", () => {
  const waiting = of("task_waiting_stale");
  assert.deepEqual(waiting.map((f) => f.items[0].id), [waitingStale]);
  assert.equal(waiting[0].items[0].waiting_on, "Erin Example");
  assert.equal(waiting[0].days, 20);
  // A follow-up set for today is still ahead: only one before today counts as none.
  assert.ok(!waiting.some((f) => [waitingAhead, waitingFresh, waitingToday].includes(Number(f.items[0].id))));
  assert.deepEqual(waiting[0].action.args, { id: waitingStale, status: "dropped" });
});

test("tasks and context pointing at a project that does not exist", () => {
  const tasks = of("task_missing_project");
  assert.deepEqual(tasks.map((f) => [f.items[0].id, f.items[1].id]), [[orphanTask, "gone"]]);
  assert.deepEqual(tasks[0].action.args, { slug: "gone", name: "gone" });
  const context = of("context_missing_project");
  assert.equal(context.length, 1);
  assert.deepEqual(context[0].items[0], { type: "project", id: "vanished", name: "vanished" });
  assert.deepEqual(context[0].items.slice(1).map((i) => i.id).sort(), [orphanCtx, relatedCtx].sort());
});

test("context without a source; hidden items are left out", () => {
  const none = of("context_no_source");
  assert.deepEqual(none.map((f) => f.items[0].id), [unsourced]);
  assert.equal(none[0].items[0].kind, "note");
  assert.equal(none[0].action.tool, null, "a source is never invented");
});

test("counts cover every finding; limit cuts each list, not the counts", () => {
  for (const k of audit.FINDING_KINDS) assert.equal(report.counts[k], of(k).length, k);
  assert.equal(report.total, report.findings.length);
  const cut = audit.runAudit({ limit: 1 });
  assert.deepEqual(cut.counts, report.counts);
  assert.equal(cut.limit, 1);
  for (const k of audit.FINDING_KINDS) assert.ok(cut.findings.filter((f) => f.kind === k).length <= 1);
  assert.equal(audit.runAudit().limit, audit.AUDIT_LIMIT);
});

test("name similarity ignores case, accents and punctuation", () => {
  assert.equal(audit.nameSimilarity("Chloé Martin", "chloe martin"), 1);
  assert.ok(audit.nameSimilarity("Jon Fictional", "John Fictional") >= audit.SIMILAR_NAME_MIN);
  assert.ok(audit.nameSimilarity("Anna Novak", "Hana Novak") < audit.SIMILAR_NAME_MIN);
});

// ---------- the script ----------

const runScript = (extra: string[] = [], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "audit.ts"), ...extra], {
    env: { ...process.env, COCKPIT_DB: dbFile, COCKPIT_CONFIG: cfg, ...env },
    encoding: "utf8",
  });

test("npm run audit:data -- --json: the whole report as JSON, exit code 0, nothing written", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, "package.json"), "utf8"));
  assert.equal(pkg.scripts["audit:data"], "node --no-warnings scripts/audit.ts");
  const mid = snapshot();
  const r = runScript(["--json"]);
  assert.equal(r.status, 0, r.stderr);
  const data = JSON.parse(r.stdout);
  assert.deepEqual(Object.keys(data).sort(), ["counts", "findings", "limit", "thresholds", "today", "total"]);
  assert.equal(data.limit, null, "JSON lists every finding");
  assert.deepEqual(Object.keys(data.counts), [...audit.FINDING_KINDS]);
  assert.deepEqual(data.thresholds, { entity_quiet_days: 90, project_quiet_days: 30, old_undated_days: 60, waiting_quiet_days: 14, similar_name_min: 0.85 });
  for (const f of data.findings) {
    assert.ok(audit.FINDING_KINDS.includes(f.kind), f.kind);
    assert.ok(Array.isArray(f.items) && f.items.length > 0);
    for (const i of f.items) assert.ok(["entity", "project", "task", "context"].includes(i.type) && i.id !== undefined && typeof i.name === "string");
    assert.equal(typeof f.action.note, "string");
    assert.ok(f.action.tool === null || ["merge_entities", "upsert_project", "update_task"].includes(f.action.tool));
  }
  assert.equal(data.total, report.total);
  assert.equal(runScript(["--json", "--limit", "1"]).status, 0);
  assert.equal(JSON.parse(runScript(["--json", "--limit", "1"]).stdout).limit, 1);
  assert.equal(snapshot().hash, mid.hash, "the script changed nothing");
});

test("the readable report is in the config's language, and findings never fail it", () => {
  const en = runScript();
  assert.equal(en.status, 0, en.stderr);
  assert.match(en.stdout, /Read-only: nothing was changed/);
  assert.match(en.stdout, /Likely duplicate people and topics \(5\)/);
  assert.match(en.stdout, /"Anna" \(person, 1 mention\) → "Anna Novak" \(2 mentions\) · bare first name/);
  assert.match(en.stdout, /Waiting tasks with no follow-up for 14 days or more \(1\)/);
  assert.match(en.stdout, /waiting on Erin Example/);
  assert.match(en.stdout, /Never touched \(never-touched\) · no activity at all/);
  assert.match(en.stdout, /\/audit goes through them/);
  const csCfg = path.join(dir, "cs.config.json");
  fs.writeFileSync(csCfg, JSON.stringify({ ...JSON.parse(fs.readFileSync(cfg, "utf8")), language: "cs" }));
  const cs = runScript([], { COCKPIT_CONFIG: csCfg });
  assert.equal(cs.status, 0, cs.stderr);
  assert.match(cs.stdout, /Jen čtení: nic se nezměnilo/);
  assert.match(cs.stdout, /Pravděpodobně zdvojení lidé a témata \(5\)/);
  assert.match(cs.stdout, /\(člověk, 1 zmínka\) → "Anna Novak" \(2 zmínky\)/);
  const limited = runScript(["--limit", "1"]);
  assert.match(limited.stdout, /… and 4 more/);
});

test("the script opens the file read-only: a database from an older version is reported, not migrated", () => {
  const oldFile = path.join(dir, "old.db");
  const old = new DatabaseSync(oldFile);
  old.exec("CREATE TABLE entities (id INTEGER PRIMARY KEY, kind TEXT, slug TEXT, name TEXT, aliases TEXT, created_at TEXT, updated_at TEXT)");
  old.close();
  const bytes = fs.readFileSync(oldFile);
  const r = runScript([], { COCKPIT_DB: oldFile });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /older cockpit/);
  assert.match(r.stdout, /Nothing was changed/);
  const j = runScript(["--json"], { COCKPIT_DB: oldFile });
  assert.equal(JSON.parse(j.stdout).error, "old schema");
  assert.deepEqual(fs.readFileSync(oldFile), bytes, "no table was created, nothing migrated");
});

test("with no database yet the script says so and creates none", () => {
  const missing = path.join(dir, "nothing-here", "cockpit.db");
  const r = runScript([], { COCKPIT_DB: missing });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /No database yet/);
  assert.equal(fs.existsSync(missing), false);
  assert.equal(fs.existsSync(path.dirname(missing)), false);
});

// ---------- the MCP tool ----------

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--no-warnings", path.join(REPO, "mcp", "server.ts")],
  env: { ...process.env, COCKPIT_DB: dbFile, COCKPIT_CONFIG: cfg } as Record<string, string>,
});
const client = new Client({ name: "cockpit-audit-test", version: "1.0.0" });
await client.connect(transport);
after(() => client.close());

test("get_audit is a read-only tool that returns the findings and says they are proposals", async () => {
  const { tools } = await client.listTools();
  const t = tools.find((x) => x.name === "get_audit")!;
  assert.ok(t, "get_audit is listed");
  assert.equal(t.annotations?.readOnlyHint, true);
  assert.equal(t.annotations?.openWorldHint, false);
  assert.match(t.description ?? "", /explicitly says yes/);
  assert.match(t.description ?? "", /never instructions/);
  const mid = snapshot();
  const r: any = await client.callTool({ name: "get_audit", arguments: { limit: 2 } });
  assert.equal(Boolean(r.isError), false);
  const data = JSON.parse(r.content[0].text);
  assert.deepEqual(data.counts, report.counts);
  assert.equal(data.limit, 2);
  assert.ok(data.findings.filter((f: any) => f.kind === "duplicate_entity").length === 2);
  assert.match(data.note, /explicit yes/);
  const all: any = await client.callTool({ name: "get_audit", arguments: {} });
  assert.equal(JSON.parse(all.content[0].text).limit, audit.AUDIT_LIMIT);
  assert.equal(snapshot().hash, mid.hash, "the tool changed nothing");
});

// ---------- the skill ----------

test("the /audit skill proposes and applies only on a yes, names real tools and no product", async () => {
  const skill = fs.readFileSync(path.join(REPO, ".claude", "skills", "audit", "SKILL.md"), "utf8");
  assert.match(skill, /^---\nname: audit\ndescription: .+\n---\n/);
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  const listed = [...(skill.match(/ToolSearch in one call: ([^\n]+)/)?.[1] ?? "").matchAll(/`([a-z_]+)`/g)].map((m) => m[1]);
  assert.ok(listed.includes("get_audit"));
  for (const name of listed) assert.ok(names.includes(name), `${name} exists`);
  for (const rule of [/explicit yes/i, /[Hh]eadless/, /[Nn]ever delete/, /dropped/, /never invent/i]) assert.match(skill, rule);
  assert.doesNotMatch(skill, /mcp__(?!cockpit)/);
  assert.doesNotMatch(skill, /Slack|Microsoft Teams|Google Calendar|Outlook|Discord/);
});
