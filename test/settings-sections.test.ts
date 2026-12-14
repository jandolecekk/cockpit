import { test } from "node:test";
import assert from "node:assert/strict";
import { tempCockpit } from "./helpers.ts";

tempCockpit({ language: "cs" });
const { SETTINGS_SECTIONS, FIRST_SECTION, foldText, matchSections, sectionById } = await import("../lib/settings-sections.ts");
const { t } = await import("../lib/i18n.ts");
const { SETTINGS_FIELDS } = await import("../lib/settings.ts");

const ids = (query: string) => matchSections(query, t).map((s) => s.id);

test("every category has its own id, a title and settings to search by", () => {
  assert.equal(new Set(SETTINGS_SECTIONS.map((s) => s.id)).size, SETTINGS_SECTIONS.length);
  assert.equal(SETTINGS_SECTIONS[0].id, FIRST_SECTION);
  for (const s of SETTINGS_SECTIONS) {
    assert.ok(t(s.title), s.id);
    assert.ok(s.search.length, s.id);
    for (const k of s.search) assert.ok(t(k), `${s.id}: ${k}`);
  }
  // The form owns about two dozen keys; eight categories keep each page short.
  assert.ok(SETTINGS_FIELDS.length > SETTINGS_SECTIONS.length);
});

test("an empty search lists every category in order", () => {
  assert.deepEqual(ids(""), SETTINGS_SECTIONS.map((s) => s.id));
  assert.deepEqual(ids("   "), SETTINGS_SECTIONS.map((s) => s.id));
});

test("the search finds a category by a setting inside it, without accents or case", () => {
  assert.deepEqual(ids("tiché hodiny"), ["notifications"]);
  assert.deepEqual(ids("TICHE"), ["notifications"]);
  assert.deepEqual(ids("zalohy"), ["data"]);
  assert.deepEqual(ids("časové pásmo"), ["general"]);
  assert.deepEqual(ids("kalendář"), ["sync"]);
  assert.deepEqual(ids("spárovat"), ["phone"]);
  assert.deepEqual(ids("nic takového"), []);
});

test("sectionById knows only the listed categories", () => {
  assert.equal(sectionById("notifications")?.title, "setNotifications");
  assert.equal(sectionById("toString"), null);
  assert.equal(sectionById(""), null);
});

test("foldText drops accents and case", () => {
  assert.equal(foldText("  Oznámení "), "oznameni");
});
