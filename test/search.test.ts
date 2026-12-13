// Full-text search (lib/search.ts): the query builder with hostile input, diacritics, prefixes,
// several words, the triggers that keep the index in step with every write path, ranking, the
// Timeline's order and paging under a search, the doctor's check, and a rough timing bound.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { tempCockpit } from "./helpers.ts";

const { dir } = tempCockpit({ userName: "Alex" });
const db = await import("../lib/db.ts");
const search = await import("../lib/search.ts");

const raw = (): DatabaseSync => db.getDb();
const titles = (q: string) => db.searchAll(q, 50).map((h) => h.title);
const timeline = (q: string) => db.listContext({ q, limit: 1000 }).map((c) => c.title);

/** The index agrees with its table, word for word (FTS5's own check against the content table). */
function assertInStep() {
  for (const t of ["tasks_fts", "context_fts", "entities_fts"]) raw().exec(`INSERT INTO ${t}(${t}, rank) VALUES ('integrity-check', 1)`);
  raw().exec("INSERT INTO projects_fts(projects_fts) VALUES ('integrity-check')");
  for (const s of search.searchIndexStatus(raw())!) assert.ok(s.inStep, `${s.table}: ${s.indexed} indexed of ${s.rows}`);
  // The keyed index holds exactly the projects' text.
  const cols = "name, slug, summary, left_off, next_step";
  const all = (t: string) => JSON.stringify(raw().prepare(`SELECT ${cols} FROM ${t} ORDER BY slug`).all());
  assert.equal(all("projects_fts"), all("projects"));
}

test("FTS5 is part of this Node's SQLite, and the index is on", () => {
  assert.equal(search.fts5Available(raw()), true, `node ${process.version}`);
  assert.equal(search.searchIndexed(raw()), true);
  const names = raw().prepare("SELECT name FROM sqlite_master WHERE name LIKE '%_fts' ORDER BY name").all().map((r) => (r as { name: string }).name);
  assert.deepEqual(names, ["context_fts", "entities_fts", "projects_fts", "tasks_fts"]);
});

test("the query builder quotes every word and lets no operator through", () => {
  const cases: [string, string | null][] = [
    ["", null],
    ["   \t\n ", null],
    ['"', null],
    ['""', null],
    ["-", null],
    ["()", null],
    ["* : ^ -", null],
    ["schůzka", '"schůzka"*'],
    ["  two   words ", '"two"* "words"*'],
    ['say "hello', '"say"* "hello"*'],
    ['"quoted phrase"', '"quoted"* "phrase"*'],
    ['a"b', '"ab"*'],
    ["AND", '"AND"*'],
    ["cats OR dogs NOT birds", '"cats"* "OR"* "dogs"* "NOT"* "birds"*'],
    ["NEAR(a b, 5)", '"NEAR(a"* "b,"* "5)"*'],
    ["title:secret", '"title:secret"*'],
    ["foo*", '"foo*"*'],
    ["-minus +plus", '"-minus"* "+plus"*'],
    ["(a) {b} [c]", '"(a)"* "{b}"* "[c]"*'],
    ["follow-up", '"follow-up"*'],
    ["x'; DROP TABLE tasks; --", `"x';"* "DROP"* "TABLE"* "tasks;"*`],
    ["🙂", null],
    ["party 🎉 ^", '"party"*'],
    ["v2.0", '"v2.0"*'],
    ["nul\u0000byte", '"nulbyte"*'],
    ["schůzka", '"schůzka"*'], // decomposed input is composed first
  ];
  for (const [input, expected] of cases) assert.equal(search.buildMatch(input), expected, JSON.stringify(input));
  // Very long input is cut: at most 12 terms, 64 characters each, and an emoji is never cut in half.
  const long = search.buildMatch(Array.from({ length: 500 }, (_, i) => `word${i}`).join(" "))!;
  assert.equal(long.split(" ").length, 12);
  assert.equal(search.buildMatch("x".repeat(100_000)), `"${"x".repeat(64)}"*`);
  assert.equal(search.buildMatch("é🙂".repeat(300)), `"${"é🙂".repeat(32)}"*`);
  assert.deepEqual(search.parseQuery("party 🎉 ^"), { match: '"party"*', rest: ["🎉", "^"] });
  assert.deepEqual(search.parseQuery("()"), { match: null, rest: ["()"] });
  assert.equal(search.buildMatch(undefined as unknown as string), null);
});

// ---------- data ----------

db.upsertProject({ slug: "website", name: "Website relaunch", summary: "New marketing site", left_off: "Hero copy needs příloha", next_step: "Book the fotograf" });
db.upsertProject({ slug: "hiring", name: "Hiring", status: "done" });
const t1 = db.createTask({ title: "Připravit schůzku s dodavatelem", notes: "Rozpočet a termíny", project: "website", created_by: "me" }).task;
const t2 = db.createTask({ title: "Send the budget", notes: "Mention the schůzka outcome", waiting_on: "Dana Novakova", created_by: "me" }).task;
const t3 = db.createTask({ title: "Old dropped schůzka idea", created_by: "me" }).task;
db.updateTask(t3.id, { status: "dropped" });
const t4 = db.createTask({ title: "Finished schůzka notes", created_by: "me" }).task;
db.updateTask(t4.id, { status: "done" });
db.upsertEntity({ kind: "person", name: "Dana Nováková", aliases: ["Danka"] });
db.upsertEntity({ kind: "topic", name: "Pricing" });
db.pushContext({ ts: "2026-11-02T10:00:00.000Z", kind: "meeting", title: "Schůzka o cenách", body: "Dohodli jsme nový ceník. Další krok: návrh do pátku.", people: ["Dana Nováková"], source_ref: "m-1", project: "website" });
db.pushContext({ ts: "2026-11-03T10:00:00.000Z", kind: "note", title: "Weekly notes", body: "Long text first. ".repeat(30) + "Then the schuzka with the supplier moved to Friday. <b>bold</b> & <script>x</script>", source_ref: "n-1" });
db.pushContext({ ts: "2026-11-04T10:00:00.000Z", kind: "slack", title: "Launch party 🎉", body: "Crème brûlée for everyone", source_ref: "s-1" });

test("diacritics do not matter, either way, nor does case", () => {
  for (const q of ["schuzka", "schůzka", "SCHŮZKA", "Schuzka", "schůzka"]) {
    assert.deepEqual(timeline(q).sort(), ["Schůzka o cenách", "Weekly notes"], q);
    assert.ok(titles(q).includes("Připravit schůzku s dodavatelem") === false, "an inflected form is another word");
    assert.ok(titles(q).includes("Send the budget"), q);
  }
  assert.deepEqual(timeline("creme brulee"), ["Launch party 🎉"]);
  assert.deepEqual(timeline("CRÈME"), ["Launch party 🎉"]);
  assert.ok(titles("novakova").includes("Dana Nováková"));
  assert.ok(titles("Nováková").includes("Send the budget"), "waiting_on stored without diacritics is found with them");
  assert.ok(titles("priloha").includes("Website relaunch"), "a project's left-off text");
});

test("a prefix finds the word as it is typed", () => {
  for (const q of ["s", "sc", "sch", "schu", "schů", "schuz", "schůzk"]) assert.ok(timeline(q).includes("Schůzka o cenách"), q);
  assert.ok(titles("sch").includes("Připravit schůzku s dodavatelem"));
  assert.ok(titles("web").includes("Website relaunch"));
  assert.ok(titles("dan").includes("Dana Nováková"));
  assert.ok(titles("pric").includes("Pricing"));
  assert.deepEqual(timeline("chuzka"), [], "the middle of a word is not a prefix");
});

test("several words must all match, in any order and any column", () => {
  assert.deepEqual(timeline("cenik schuzka"), ["Schůzka o cenách"]);
  assert.deepEqual(timeline("novakova patku"), ["Schůzka o cenách"], "people and body");
  assert.deepEqual(timeline("schuzka nowhere"), []);
  assert.deepEqual(titles("budget dana"), ["Send the budget"]);
  assert.deepEqual(titles("budget nobody"), []);
});

test("emoji and punctuation in the query", () => {
  assert.deepEqual(timeline("🎉"), ["Launch party 🎉"]);
  assert.deepEqual(timeline("party 🎉"), ["Launch party 🎉"]);
  assert.deepEqual(timeline("párty 🎉"), ["Launch party 🎉"], "the word through the index, the emoji as a substring");
  assert.deepEqual(timeline("weekly 🎉"), []);
  assert.deepEqual(titles("🎉"), [], "the palette's substring search covers tasks, projects and people only, as before");
  assert.deepEqual(timeline("launch-party"), ["Launch party 🎉"], "a hyphenated word is a phrase");
  // Only punctuation: nothing to look up in the index, so the substring search answers.
  assert.deepEqual(timeline("</"), ["Weekly notes"]);
  assert.deepEqual(timeline("& </"), ["Weekly notes"]);
});

test("hostile input never throws, in the palette or on the timeline", () => {
  const nasty = ['"', '""', "'", "*", "^", ":", "-", "()", "AND", "OR", "NOT", "NEAR", "a AND", "NOT a", "NEAR(a b)", "a:b", "title:x", "{title body}:x", "a*", "*a", '"a" OR "b"', "a - b", "(((", ")))", "\\", "%", "_", "x".repeat(50_000), "🙂".repeat(2_000), "žluťoučký kůň", "日本語 テスト", "مرحبا", "a\u0000b", "‮", "x'; DROP TABLE tasks; --", "schu\uD800", "\uDC00schu", "\uD800", "a \uDBFF b"];
  for (const q of nasty) {
    assert.doesNotThrow(() => db.searchAll(q), JSON.stringify(q.slice(0, 40)));
    assert.doesNotThrow(() => db.listContext({ q }), JSON.stringify(q.slice(0, 40)));
    assert.doesNotThrow(() => db.listContextPage({ q, before: "2026-11-03T10:00:00.000Z|2" }, 2), JSON.stringify(q.slice(0, 40)));
    assert.doesNotThrow(() => search.parseQuery(q));
    assert.doesNotThrow(() => search.contextSearchWhere(raw(), q));
    assert.doesNotThrow(() => search.searchRanked(raw(), q, { taskStatuses: ["todo"] }));
  }
  // A lone surrogate is dropped: the rest of the word is searched and the link is a valid URL.
  for (const q of ["schu\uD800", "\uDC00schu"]) {
    const ctx = db.searchAll(q).filter((h) => h.type === "context");
    assert.equal(ctx.length, 2, JSON.stringify(q));
    assert.ok(ctx.every((h) => h.href === "/timeline?q=schu"));
  }
  assert.equal(db.listTasks().length, 2, "the tasks are still there");
  // Operators are words: "NOT" excludes nothing, "OR" widens nothing.
  assert.deepEqual(timeline("schuzka NOT cenik"), []);
  assert.deepEqual(timeline("cenik OR brulee"), []);
});

test("an empty query lists as before", () => {
  assert.equal(db.listContext({ q: "" }).length, 3);
  assert.equal(db.listContext({ q: "   " }).length, 3);
  const all = db.searchAll("");
  assert.deepEqual(all.map((h) => h.type).sort(), ["person", "project", "project", "task", "task", "topic"]);
});

test("the palette keeps to open tasks; dropped and done ones stay out until reopened", () => {
  const hits = titles("schuzka");
  assert.ok(!hits.includes("Old dropped schůzka idea"));
  assert.ok(!hits.includes("Finished schůzka notes"));
  db.updateTask(t3.id, { status: "todo" });
  assert.ok(titles("schuzka").includes("Old dropped schůzka idea"));
  db.updateTask(t3.id, { status: "dropped" });
  assert.ok(!titles("schuzka").includes("Old dropped schůzka idea"));
  // Archived projects are found, as before.
  assert.ok(titles("hiring").includes("Hiring"));
});

test("palette hits keep their shape; timeline hits carry a plain-text snippet", () => {
  const hits = db.searchAll("schuzka");
  for (const h of hits) assert.deepEqual(Object.keys(h).sort().filter((k) => k !== "subtitle"), ["href", "id", "title", "type"]);
  const task = hits.find((h) => h.type === "task" && h.title === "Send the budget")!;
  assert.equal(task.href, `?task=${t2.id}`);
  const ctx = hits.filter((h) => h.type === "context");
  assert.deepEqual(ctx.map((h) => h.title).sort(), ["Schůzka o cenách", "Weekly notes"]);
  assert.ok(ctx.every((h) => h.href === "/timeline?q=schuzka"));
  // The snippet is cut around the match, not the start of a long body, and is the stored text as it is:
  // the page renders it as text, so markup in a body stays markup-looking text.
  const note = ctx.find((h) => h.title === "Weekly notes")!;
  assert.match(note.subtitle!, /schuzka with the supplier/);
  assert.ok(note.subtitle!.length <= 160);
  assert.match(db.searchAll("bold script").find((h) => h.type === "context")!.subtitle!, /<b>bold<\/b> & <script>/);
  assert.equal(db.searchAll("a/b ?&=#").length, 0);
  assert.equal(db.searchAll("crème brûlée")[0].href, `/timeline?q=${encodeURIComponent("crème brûlée")}`);
  // Timeline items come after everything else, even one whose title starts with what was typed.
  assert.deepEqual(hits.map((h) => [h.type, h.title]), [
    ["task", "Send the budget"],
    ["context", "Schůzka o cenách"],
    ["context", "Weekly notes"],
  ]);
  // Items with one title are one line.
  db.pushContext({ kind: "session", title: "Weekly notes", body: "Another schuzka", source_ref: "weekly-notes-again" });
  assert.equal(db.searchAll("schuzka").filter((h) => h.title === "Weekly notes").length, 1);
});

test("ranking: a match in the title beats one in the body, and the newer of two equals comes first", () => {
  const push = (ts: string, title: string, body: string, ref: string) => db.pushContext({ ts, kind: "note", title, body, source_ref: ref }).item.id;
  const inBody = push("2026-12-05T10:00:00.000Z", "Standup", "We talked about the zeppelin", "r-1");
  const inTitle = push("2026-10-01T10:00:00.000Z", "Zeppelin", "Standup notes about nothing else", "r-2");
  const older = push("2026-09-01T10:00:00.000Z", "Quokka plan", "same words", "r-3");
  const newer = push("2026-09-09T10:00:00.000Z", "Quokka plan", "same words", "r-4");
  const ranked = (q: string) => (search.searchRanked(raw(), q, { taskStatuses: [] })!.context as { id: number }[]).map((c) => c.id);
  assert.deepEqual(ranked("zeppelin"), [inTitle, inBody]);
  assert.deepEqual(ranked("quokka"), [newer, older]);
  // The timeline does not rank: newest first, whatever matched where.
  assert.deepEqual(db.listContext({ q: "zeppelin" }).map((c) => c.id), [inBody, inTitle]);

  const a = db.createTask({ title: "Call the plumber", notes: "about the xylophone", created_by: "me", allow_similar: true }).task;
  const b = db.createTask({ title: "Xylophone lesson", created_by: "me", allow_similar: true }).task;
  const tasks = db.searchAll("xylophone").filter((h) => h.type === "task").map((h) => h.id);
  assert.deepEqual(tasks, [`t${b.id}`, `t${a.id}`]);
  // A title that starts with what was typed leads, as before.
  assert.equal(db.searchAll("web")[0].title, "Website relaunch");
});

test("every write path keeps the index in step", () => {
  assertInStep();
  // Tasks: created, retitled, notes and waiting_on changed, a status change that touches no text.
  const t = db.createTask({ title: "Order the aardvark", created_by: "me", allow_similar: true }).task;
  assert.deepEqual(titles("aardvark"), ["Order the aardvark"]);
  db.updateTask(t.id, { title: "Order the capybara" });
  assert.deepEqual(titles("aardvark"), []);
  assert.deepEqual(titles("capybara"), ["Order the capybara"]);
  db.updateTask(t.id, { notes: "ask the wombat keeper", waiting_on: "Ravi Okapi" });
  assert.deepEqual(titles("wombat"), ["Order the capybara"]);
  assert.deepEqual(titles("okapi"), ["Order the capybara"]);
  db.updateTask(t.id, { notes: null, waiting_on: null, status: "doing" });
  assert.deepEqual(titles("wombat"), []);
  assert.deepEqual(titles("okapi"), []);
  db.changeTask(t.id, (cur) => ({ notes: `${cur.notes ?? ""}narwhal` }));
  assert.deepEqual(titles("narwhal"), ["Order the capybara"]);
  assertInStep();

  // Context: a new item, the same source pushed again (an update in place), people replaced, an item deleted.
  const first = db.pushContext({ kind: "meeting", title: "Pangolin review", body: "preliminary draft", people: ["Mira Lindqvist"], source_ref: "up-1" });
  assert.equal(first.updated, false);
  assert.deepEqual(timeline("pangolin"), ["Pangolin review"]);
  const second = db.pushContext({ kind: "meeting", title: "Ocelot review", body: "final draft", people: ["Tomas Berg"], source_ref: "up-1" });
  assert.equal(second.updated, true);
  assert.equal(second.item.id, first.item.id);
  assert.deepEqual(timeline("pangolin"), []);
  assert.deepEqual(timeline("preliminary"), []);
  assert.deepEqual(timeline("lindqvist"), []);
  assert.deepEqual(timeline("ocelot final berg"), ["Ocelot review"]);
  // Pushed again without a body or people: both are kept, and still found.
  db.pushContext({ kind: "meeting", title: "Ocelot review 2", source_ref: "up-1" });
  assert.deepEqual(timeline("final berg"), ["Ocelot review 2"]);
  db.tagContext(first.item.id, { people: ["Tomas Berg"], topics: ["Felines"] });
  assertInStep();
  raw().prepare("DELETE FROM context_items WHERE id = ?").run(first.item.id);
  assert.deepEqual(timeline("ocelot"), []);
  assertInStep();

  // People and topics: created, renamed through an alias, merged.
  const mira = db.findEntity("person", "Mira Lindqvist")!;
  const dup = db.upsertEntity({ kind: "person", name: "Mirka Lindqvistova" });
  assert.ok(titles("lindqvistova").includes("Mirka Lindqvistova"));
  assert.ok(db.mergeEntities(dup.id, mira.id));
  const merged = db.searchAll("lindqvistova").filter((h) => h.type === "person");
  assert.deepEqual(merged.map((h) => h.id), [`e${mira.id}`], "the merged name is an alias of the one kept");
  assert.equal(db.searchAll("mirka").filter((h) => h.type === "person").length, 1);
  assertInStep();

  // Projects: created by a push, edited in the app, upserted by a sync.
  db.pushContext({ kind: "note", title: "Kickoff", project: "tapir-lab", source_ref: "up-2" });
  assert.ok(titles("tapir").some((x) => /tapir/i.test(x)));
  db.updateProject("tapir-lab", { name: "Echidna lab", left_off: "Waiting for the gecko report" });
  assert.ok(titles("echidna").includes("Echidna lab"));
  assert.ok(titles("gecko").includes("Echidna lab"));
  db.upsertProject({ slug: "tapir-lab", left_off: "Report arrived", next_step: "Read the ibis chapter" });
  assert.ok(!titles("gecko").includes("Echidna lab"));
  assert.ok(titles("ibis").includes("Echidna lab"));
  assert.ok(titles("tapir-lab").includes("Echidna lab"), "the slug still finds it");
  assertInStep();
});

test("a write that rolls back leaves no trace in the index", () => {
  raw().exec("BEGIN");
  db.pushContext({ kind: "note", title: "Platypus draft", source_ref: "rb-1" });
  assert.deepEqual(timeline("platypus"), ["Platypus draft"]);
  raw().exec("ROLLBACK");
  assert.deepEqual(timeline("platypus"), []);
  assertInStep();
});

test("the timeline keeps its order and its paging under a search", () => {
  for (let i = 0; i < 23; i++) db.pushContext({ ts: `2026-08-${String((i % 9) + 1).padStart(2, "0")}T10:00:00.000Z`, kind: i % 2 ? "note" : "meeting", title: `Lemur log ${i}`, body: i % 3 ? "lémur" : "LEMUR", source_ref: `lemur-${i}` });
  const all = db.listContext({ q: "lemur", limit: 1000 });
  assert.equal(all.length, 23);
  const keys = all.map((c) => `${c.ts}|${String(c.id).padStart(9, "0")}`);
  assert.deepEqual(keys, [...keys].sort().reverse(), "newest first, ties by id");
  for (const size of [1, 4, 7, 23, 50]) {
    const seen: number[] = [];
    let before: string | undefined;
    for (let guard = 0; guard < 60; guard++) {
      const page = db.listContextPage({ q: "lemur", before }, size);
      seen.push(...page.items.map((c) => c.id));
      if (!page.older) break;
      before = page.older;
    }
    assert.deepEqual(seen, all.map((c) => c.id), `page size ${size}`);
  }
  // With the other filters.
  assert.equal(db.listContext({ q: "lemur", kind: "note", limit: 1000 }).length, 11);
  assert.equal(db.listContext({ q: "lemur", since: "2026-08-08T11:00:00.000Z", limit: 1000 }).length, 2);
  assert.equal(db.listContext({ q: "lemur log", project: "website", limit: 1000 }).length, 0);
});

test("the doctor's check sees an index out of step, and a rebuild repairs it without touching the rows", () => {
  assert.ok(search.searchIndexStatus(raw())!.every((s) => s.inStep));
  const count = () => Number((raw().prepare("SELECT COUNT(*) AS n FROM context_items").get() as { n: number }).n);
  // Writes while the triggers are away, as a build without FTS5 would leave them.
  raw().exec("DROP TRIGGER context_fts_ai");
  db.pushContext({ kind: "note", title: "Unindexed ibex", source_ref: "gap-1" });
  const rows = count();
  const status = search.searchIndexStatus(raw())!;
  assert.deepEqual(status.filter((s) => !s.inStep).map((s) => s.table), ["context_items"]);
  assert.equal(status.find((s) => s.table === "context_items")!.rows - status.find((s) => s.table === "context_items")!.indexed, 1);
  // The next search notices the missing trigger, puts it back and, because it was missing, indexes again.
  assert.deepEqual(timeline("ibex"), ["Unindexed ibex"]);
  assert.equal(raw().prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE '%_fts_%'").all().length, 12);
  assert.equal(count(), rows);
  assertInStep();
  // The explicit rebuild does the same and is safe to repeat.
  raw().exec("INSERT INTO context_fts(context_fts) VALUES ('delete-all')");
  assert.deepEqual(timeline("ibex"), []);
  assert.equal(search.rebuildSearchIndex(raw()), true);
  assert.equal(search.rebuildSearchIndex(raw()), true);
  assert.deepEqual(timeline("ibex"), ["Unindexed ibex"]);
  assert.equal(count(), rows);
  assertInStep();
});

test("the deep check finds an index whose words differ although the counts agree", () => {
  const t = db.createTask({ title: "Polish the armadillo", created_by: "me", allow_similar: true }).task;
  // No code does this: REPLACE removes the old row without firing the delete trigger, so its words stay in the index.
  raw().prepare("INSERT OR REPLACE INTO tasks (id, title, status, created_by, reviewed, created_at, updated_at) VALUES (?, 'Polish the axolotl', 'todo', 'me', 1, ?, ?)").run(t.id, t.created_at, t.created_at);
  assert.ok(search.searchIndexStatus(raw())!.every((s) => s.inStep), "the counts alone see nothing");
  const deep = search.searchIndexStatus(raw(), { deep: true })!;
  assert.deepEqual(deep.filter((s) => !s.inStep).map((s) => [s.table, s.problem]), [["tasks", "content"]]);
  assert.ok(deep.filter((s) => s.table !== "tasks").every((s) => s.inStep && (s.table === "projects" || s.verified)));
  // Above the row limit the deep check is skipped, and says so.
  const skipped = search.searchIndexStatus(raw(), { deep: true, deepLimit: 1 })!.find((s) => s.table === "tasks")!;
  assert.deepEqual([skipped.inStep, skipped.verified], [true, false]);
  search.rebuildSearchIndex(raw());
  assert.ok(search.searchIndexStatus(raw(), { deep: true })!.every((s) => s.inStep));
  assert.deepEqual(titles("armadillo"), []);
  assert.deepEqual(titles("axolotl"), ["Polish the axolotl"]);
});

test("a few thousand items: indexing and searching stay quick", () => {
  const words = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel", "india", "juliett", "kilo", "lima"];
  const body = (i: number) => Array.from({ length: 60 }, (_, k) => words[(i * 7 + k * 5) % words.length]).join(" ");
  const start = performance.now();
  raw().exec("BEGIN");
  const ins = raw().prepare("INSERT INTO context_items (ts, kind, title, body, people, source_ref, created_at) VALUES (?, 'note', ?, ?, NULL, ?, ?)");
  for (let i = 0; i < 4000; i++) {
    const ts = new Date(Date.UTC(2025, 0, 1) + i * 3_600_000).toISOString();
    ins.run(ts, `Bulk item ${i}`, body(i) + (i % 400 === 0 ? " zvláštní jehla" : ""), `bulk-${i}`, ts);
  }
  raw().exec("COMMIT");
  const inserted = performance.now() - start;
  const timed = <T>(fn: () => T): [T, number] => {
    const t0 = performance.now();
    const out = fn();
    return [out, performance.now() - t0];
  };
  const [rare, rareMs] = timed(() => db.listContext({ q: "zvlastni jehl", limit: 1000 }));
  const [common, commonMs] = timed(() => db.listContextPage({ q: "alpha bravo" }, 50));
  const [palette, paletteMs] = timed(() => db.searchAll("jehla"));
  assert.equal(rare.length, 10);
  assert.equal(common.items.length, 50);
  assert.ok(common.older);
  assert.equal(palette.filter((h) => h.type === "context").length, 5);
  // Generous bounds (a slow CI machine): each of these takes a few milliseconds.
  assert.ok(inserted < 10_000, `insert ${inserted.toFixed(0)} ms`);
  for (const [name, ms] of [["rare", rareMs], ["common", commonMs], ["palette", paletteMs]] as const) assert.ok(ms < 1_500, `${name} ${ms.toFixed(0)} ms`);
  assertInStep();
});

test.after(() => {
  const g = globalThis as unknown as { __cockpitDb?: DatabaseSync };
  g.__cockpitDb?.close();
  delete g.__cockpitDb;
  fs.rmSync(dir, { recursive: true, force: true });
});
