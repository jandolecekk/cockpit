// The data audit's harder edges: names that look alike but are other people or topics, the cap
// on items per finding, the config's exclude list, query_only after a failing check, and scale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { tempCockpit } from "./helpers.ts";

tempCockpit({ exclude: ["Secret Lab"] });
const db = await import("../lib/db.ts");
const audit = await import("../lib/audit.ts");

const sql = db.getDb();
const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
let n = 0;
const insertEntity = (kind: string, name: string) =>
  Number(sql.prepare("INSERT INTO entities (kind, slug, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(kind, `e-${++n}`, name, ago(1), ago(1)).lastInsertRowid);

const duplicates = () => audit.runAudit({ limit: null }).findings.filter((f) => f.kind === "duplicate_entity");
const pairOf = (a: string, b: string) => duplicates().find((f) => [f.items[0].name, f.items[1].name].sort().join("|") === [a, b].sort().join("|"));

test("names that only look alike are never proposed as one", () => {
  const pairs: [string, string, string][] = [
    ["person", "Jana Novak", "Jan Novak"],
    ["person", "Martina Kral", "Martin Kral"],
    ["person", "Petra Novakova", "Petra Novak"],
    ["topic", "Q4 planning", "Q3 planning"],
    ["topic", "Pricing v3", "Pricing v2"],
    ["topic", "Release 2025", "Release 2026"],
    ["topic", "Testing", "A/B testing"],
    ["topic", "Pricing review", "Hiring review"],
  ];
  for (const [kind, a, b] of pairs) {
    insertEntity(kind, a);
    insertEntity(kind, b);
  }
  for (const [, a, b] of pairs) assert.equal(pairOf(a, b), undefined, `${a} / ${b}`);
});

test("real near spellings and reordered words are still found, as `similar`", () => {
  insertEntity("person", "Kofi Exampleton");
  insertEntity("person", "Kofi Examplton");
  insertEntity("person", "Jon Fictional");
  insertEntity("person", "John Fictional");
  insertEntity("topic", "Pricing benchmark");
  insertEntity("topic", "Pricing benchmarks");
  insertEntity("topic", "Onboarding emails");
  insertEntity("topic", "Emails onboarding");
  for (const [a, b] of [["Pricing benchmark", "Pricing benchmarks"], ["Kofi Exampleton", "Kofi Examplton"], ["Jon Fictional", "John Fictional"], ["Onboarding emails", "Emails onboarding"]]) {
    assert.equal(pairOf(a, b)?.reason, "similar", `${a} / ${b}`);
    assert.match(pairOf(a, b)!.action.note, /on its own/);
  }
});

test("a finding lists at most 20 items and counts the rest", () => {
  for (let i = 0; i < 30; i++) db.pushContext({ project: "faded", kind: "note", title: `Faded note ${i}`, source_ref: `faded-${i}` });
  sql.prepare("DELETE FROM projects WHERE slug = 'faded'").run();
  const f = audit.runAudit().findings.find((x) => x.kind === "context_missing_project" && x.items[0].id === "faded")!;
  assert.equal(f.items.length, audit.AUDIT_MAX_ITEMS);
  assert.equal(f.item_count, 31);
  assert.equal(f.items[0].type, "project");
});

test("projects on the config's exclude list are never proposed for re-creation or pausing", () => {
  db.upsertProject({ slug: "secret-lab", name: "Secret Lab", status: "active", last_activity: ago(100) });
  sql.prepare("UPDATE projects SET updated_at = ? WHERE slug = 'secret-lab'").run(ago(100));
  const r1 = audit.runAudit({ limit: null });
  assert.ok(!r1.findings.some((f) => f.kind === "project_quiet" && f.items[0].id === "secret-lab"));
  const { task } = db.createTask({ title: "Lab notes", project: "secret-lab", created_by: "me" });
  sql.prepare("DELETE FROM projects WHERE slug = 'secret-lab'").run();
  const f = audit.runAudit({ limit: null }).findings.find((x) => x.kind === "task_missing_project" && x.items[0].id === task.id)!;
  assert.equal(f.action.tool, null);
  assert.equal(f.action.args, undefined);
  assert.match(f.action.note, /exclude list/);
});

test("query_only is switched back off when a check throws", () => {
  const empty = new DatabaseSync(":memory:");
  assert.throws(() => audit.runAudit({ db: empty }), /no such table/);
  assert.equal((empty.prepare("PRAGMA query_only").get() as { query_only: number }).query_only, 0);
  empty.exec("CREATE TABLE t (x)"); // still writable
  empty.close();
});

test("thousands of people and topics: the duplicate check stays fast enough to finish", () => {
  const first = ["Ada", "Bea", "Cyril", "Dana", "Emil", "Fiona", "Gustav", "Hedda", "Ivo", "Jolana", "Kamil", "Lenka", "Milos", "Nora", "Otto", "Pavla", "Quido", "Radka", "Sven", "Tereza"];
  // Last names two or more letters apart from each other: no near spellings among them.
  const letters = "abcdefghijklmnopqrstuvwxyz";
  const last = Array.from({ length: 200 }, (_, i) => {
    const pair = letters[i % 26] + letters[Math.floor(i / 26)];
    return `Ex${pair}am${pair}ple`;
  });
  const [a, b, c] = [
    ["pricing", "billing", "roadmap", "pilot", "migration", "renewal", "hiring", "security", "analytics", "support", "partner", "launch", "budget"],
    ["review", "backlog", "rollout", "dashboard", "contract", "survey", "workshop", "handbook", "forecast", "audit", "pipeline", "sprint", "playbook"],
    ["north", "south", "east", "west", "alpha", "delta", "gamma", "omega", "spring", "summer", "autumn", "winter", "central"],
  ];
  const ins = sql.prepare("INSERT INTO entities (kind, slug, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)");
  sql.exec("BEGIN");
  for (const f of first) for (const l of last) ins.run("person", `bulk-${++n}`, `${f} ${l}`, ago(1), ago(1));
  for (let i = 0; i < 2000; i++) ins.run("topic", `bulk-${++n}`, `${a[i % 13]} ${b[Math.floor(i / 13) % 13]} ${c[Math.floor(i / 169) % 13]}`, ago(1), ago(1));
  sql.exec("COMMIT");
  const report = audit.runAudit({ limit: 5 });
  assert.ok(report.counts.entity_never_mentioned >= 6000);
  const bulk = /Ex\w+ple|north|south|east|west|alpha|delta|gamma|omega|spring|summer|autumn|winter|central/;
  assert.deepEqual(duplicates().filter((f) => f.items.every((i) => bulk.test(i.name))).map((f) => f.items.map((i) => i.name)), []);
});
