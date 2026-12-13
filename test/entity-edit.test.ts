// Editing and merging people and topics from the UI: lib/entity-edit.ts (validation) and
// lib/entity-store.ts (the writes the server actions make).
import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit();
const db = await import("../lib/db.ts");
const { ENTITY_LIMITS, entityId, foldText, matchesQuery, parseEntityEdit } = await import("../lib/entity-edit.ts");
const { mentionCount, mergeEntityInto, updateEntity } = await import("../lib/entity-store.ts");

/** What the server action does with a form: validate, then write. */
const save = (id: unknown, raw: unknown) => {
  const entity = entityId(id);
  if (!entity) return { ok: false as const, error: "notFound" as const };
  const parsed = parseEntityEdit(raw);
  return parsed.ok ? updateEntity(entity, parsed.patch) : parsed;
};
const mention = (title: string, people: string[], topics: string[] = []) => {
  const { item } = db.pushContext({ kind: "note", title, source_ref: `test:${title}`, ts: "2026-03-02T09:00:00Z" });
  db.tagContext(item.id, { people, topics });
  return item.id;
};

test("the form is validated: trimmed, capped, kinds from a fixed list, ids whole numbers", () => {
  assert.deepEqual(parseEntityEdit({ name: "  Nora   Example ", notes: "  ", kind: "topic" }), {
    ok: true,
    patch: { name: "Nora Example", notes: null, kind: "topic" },
  });
  assert.deepEqual(parseEntityEdit({ name: "   " }), { ok: false, error: "nameRequired", field: "name" });
  assert.deepEqual(parseEntityEdit({ name: "x".repeat(ENTITY_LIMITS.name + 1) }), { ok: false, error: "tooLong", field: "name" });
  assert.deepEqual(parseEntityEdit({ notes: "x".repeat(ENTITY_LIMITS.notes + 1) }), { ok: false, error: "tooLong", field: "notes" });
  assert.deepEqual(parseEntityEdit({ kind: "project" }), { ok: false, error: "badKind", field: "kind" });
  assert.deepEqual(parseEntityEdit({ name: 7 }), { ok: false, error: "badInput", field: "name" });
  assert.equal(parseEntityEdit(null).ok, false);
  assert.equal(parseEntityEdit(["name"]).ok, false);
  // Unknown keys are not read.
  assert.deepEqual(parseEntityEdit({ id: 3, slug: "x", aliases: "y" }), { ok: true, patch: {} });
  assert.equal(entityId("12"), 12);
  assert.equal(entityId(12), 12);
  for (const bad of ["1.5", "-1", "0", "1 OR 1=1", 1.5, 0, null, undefined, {}]) assert.equal(entityId(bad), null);
});

test("rename and description: saved by id, the old name still finds the entry", () => {
  const e = db.upsertEntity({ kind: "person", name: "Nora Exampel", notes: "Designer" });
  const r = save(String(e.id), { name: "Nora Example", notes: "" });
  assert.equal(r.ok, true);
  const after = db.getEntity(e.id)!;
  assert.equal(after.name, "Nora Example");
  assert.equal(after.notes, null);
  // A sync that still uses the old spelling tags the same person; the new one does too.
  assert.equal(db.findEntity("person", "Nora Exampel")!.id, e.id);
  assert.equal(db.findEntity("person", "Nora Example")!.id, e.id);
  // Only the sent fields change.
  save(e.id, { notes: "Design lead" });
  assert.equal(db.getEntity(e.id)!.name, "Nora Example");
  assert.equal(db.getEntity(e.id)!.notes, "Design lead");
});

test("a name another entry of the kind has is refused, and nothing is written", () => {
  const a = db.upsertEntity({ kind: "person", name: "Theo Sample" });
  const b = db.upsertEntity({ kind: "person", name: "Ivo Placeholder" });
  const r = save(b.id, { name: "theo sample", notes: "should not be saved" });
  assert.deepEqual(r, { ok: false, error: "nameTaken", field: "name", other: "Theo Sample" });
  assert.equal(db.getEntity(b.id)!.name, "Ivo Placeholder");
  assert.equal(db.getEntity(b.id)!.notes, null);
  // The same name on the other kind is fine.
  const topic = db.upsertEntity({ kind: "topic", name: "Onboarding" });
  assert.equal(save(topic.id, { name: "Theo Sample" }).ok, true);
  assert.equal(save(a.id, { name: "" }).ok, false);
  assert.deepEqual(save(999999, { name: "Nobody" }), { ok: false, error: "notFound" });
  assert.deepEqual(save("abc", { name: "Nobody" }), { ok: false, error: "notFound" });
});

test("kind: a person becomes a topic and keeps its mentions, unless that topic exists", () => {
  mention("Pricing came up", ["Pricing Model"]);
  const wrong = db.findEntity("person", "Pricing Model")!;
  assert.equal(save(wrong.id, { kind: "topic" }).ok, true);
  assert.equal(db.getEntity(wrong.id)!.kind, "topic");
  assert.equal(mentionCount(wrong.id), 1);
  assert.equal(db.listEntities({ kind: "topic" }).some((x) => x.id === wrong.id), true);

  const person = db.upsertEntity({ kind: "person", name: "Roadmap" });
  const topic = db.upsertEntity({ kind: "topic", name: "Roadmap" });
  assert.deepEqual(save(person.id, { kind: "topic" }), { ok: false, error: "nameTaken", field: "kind", other: "Roadmap" });
  assert.equal(db.getEntity(person.id)!.kind, "person");
  assert.equal(db.getEntity(topic.id)!.kind, "topic");
});

test("merge moves the mentions, keeps the name as an alias and removes the duplicate", () => {
  const shared = mention("Kickoff", ["Mila Fixture", "Mila F."]);
  mention("Follow-up", ["Mila F."]);
  mention("Retro", ["Mila Fixture"]);
  const keep = db.findEntity("person", "Mila Fixture")!;
  const dup = db.getDb().prepare("SELECT id FROM entities WHERE name = 'Mila F.'").get() as { id: number };
  assert.notEqual(dup.id, keep.id);
  assert.equal(mentionCount(dup.id), 2);
  assert.equal(mentionCount(dup.id, keep.id), 1, "the item both are tagged on does not move");

  const r = mergeEntityInto(dup.id, keep.id);
  assert.equal(r.ok, true);
  assert.equal(r.ok && r.moved, 1);
  assert.equal(db.getEntity(dup.id), null);
  // The item both were tagged on is counted once.
  assert.equal(mentionCount(keep.id), 3);
  assert.deepEqual(db.entitiesForContext([shared])[shared].map((x) => x.id), [keep.id]);
  assert.match(db.getEntity(keep.id)!.aliases || "", /Mila F\./);
  assert.equal(db.findEntity("person", "Mila F.")!.id, keep.id);
});

test("merge refuses a missing entry, itself and another kind, and changes nothing", () => {
  const person = db.upsertEntity({ kind: "person", name: "Otto Dummy" });
  const topic = db.upsertEntity({ kind: "topic", name: "Billing" });
  const count = () => (db.getDb().prepare("SELECT COUNT(*) AS n FROM entities").get() as { n: number }).n;
  const before = count();
  assert.deepEqual(mergeEntityInto(person.id, person.id), { ok: false, error: "sameEntity" });
  assert.deepEqual(mergeEntityInto(person.id, topic.id), { ok: false, error: "kindMismatch" });
  assert.deepEqual(mergeEntityInto(person.id, 999999), { ok: false, error: "notFound" });
  assert.deepEqual(mergeEntityInto(999999, person.id), { ok: false, error: "notFound" });
  assert.equal(count(), before);
});

test("the filter matches every typed word, ignoring case and accents", () => {
  assert.equal(foldText("Žofie Čermáková"), "zofie cermakova");
  assert.equal(matchesQuery("", "anything"), true);
  assert.equal(matchesQuery("  ", "anything"), true);
  assert.equal(matchesQuery("zof cer", "Žofie Čermáková designer"), true);
  assert.equal(matchesQuery("Čer", "Zofie Cermakova"), true);
  assert.equal(matchesQuery("zof nov", "Žofie Čermáková"), false);
});

test("a renamed entry keeps its old name as another name, through a merge too", () => {
  mention("Pricing call", ["Pat Example"]);
  const pat = db.findEntity("person", "Pat Example")!;
  const r = updateEntity(pat.id, { name: "Patrick Example" });
  assert.equal(r.ok, true);
  assert.match(db.getEntity(pat.id)!.aliases || "", /Pat Example/);
  mention("Budget call", ["Patricia Example"]);
  const target = db.findEntity("person", "Patricia Example")!;
  assert.equal(mergeEntityInto(pat.id, target.id).ok, true);
  assert.equal(db.findEntity("person", "Pat Example")!.id, target.id);
  // Another entry may not take a name that is one of this entry's other names.
  mention("Other call", ["Quinn Example"]);
  const taken = updateEntity(db.findEntity("person", "Quinn Example")!.id, { name: "Pat Example" });
  assert.equal(taken.ok, false);
});
