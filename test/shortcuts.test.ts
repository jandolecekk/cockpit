// The shared shortcuts list (lib/shortcuts.ts): what the sheet, the hints and the key handlers read.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { REPO, tempCockpit } from "./helpers.ts";

tempCockpit();
const { GO_KEYS, ROW_KEYS, SHORTCUTS, paletteHint, shortcutHint } = await import("../lib/shortcuts.ts");
const { dictionary } = await import("../lib/i18n.ts");
const dict = dictionary();
const t = (k: keyof typeof dict) => dict[k];

test("no key appears twice within a scope", () => {
  for (const scope of SHORTCUTS) {
    const keys = scope.items.flatMap((s) => s.keys.map((k) => k.toLowerCase()));
    assert.equal(new Set(keys).size, keys.length, `duplicate key in "${scope.id}": ${keys.join(" ")}`);
    assert.ok(scope.items.length > 0 && scope.title.length > 0);
  }
  const ids = SHORTCUTS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("every label and title is in the dictionary, in both languages", () => {
  const source = fs.readFileSync(path.join(REPO, "lib/i18n.ts"), "utf8");
  for (const scope of SHORTCUTS) {
    for (const key of [...scope.title, ...scope.items.map((s) => s.label)]) {
      assert.equal(typeof dict[key], "string", `missing "${key}"`);
      assert.equal(source.split(`\n    ${key}: `).length - 1, 2, `"${key}" must be in en and cs`);
    }
  }
});

test("a row key means the same action in every list", () => {
  const seen = new Map<string, string>();
  for (const scope of SHORTCUTS) {
    for (const s of scope.items.filter((x) => x.act)) {
      for (const k of s.keys) {
        const key = k.toLowerCase();
        assert.equal(key.length, 1, `row key "${k}" must be one letter`);
        assert.ok(!seen.has(key) || seen.get(key) === s.act, `"${k}" is both ${seen.get(key)} and ${s.act}`);
        seen.set(key, s.act!);
      }
    }
  }
  assert.deepEqual(ROW_KEYS, Object.fromEntries(seen));
  // J/K move and the go-to prefix are not row actions.
  for (const k of ["j", "k", "g"]) assert.equal(ROW_KEYS[k], undefined);
});

test("every row action has a button somewhere in the components", () => {
  const dir = path.join(REPO, "components");
  const code = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n");
  for (const act of new Set(Object.values(ROW_KEYS))) {
    assert.ok(code.includes(`"${act}"`), `no button with data-act "${act}"`);
  }
});

test("the go-to table is the one the sheet lists", () => {
  assert.deepEqual(GO_KEYS, { d: "/", t: "/tasks", p: "/projects", w: "/review", l: "/people", f: "/graph", h: "/timeline", s: "/settings" });
  const listed = SHORTCUTS.find((s) => s.id === "global")!.items.filter((s) => s.go).map((s) => s.keys[0]);
  assert.deepEqual(listed, ["G D", "G T", "G P", "G W", "G L", "G F", "G H", "G S"]);
});

test("the hints under the lists are generated from the list", () => {
  assert.equal(shortcutHint("triage", t), "J/K move · E keep · S tomorrow · D already done · X drop · Enter open");
  assert.equal(shortcutHint("plan", t), "J/K move · T today · S tomorrow · W by Friday · Enter open");
  assert.equal(shortcutHint("stale", t), "J/K move · T today · S tomorrow · W by Friday · X drop · Enter open");
  assert.equal(shortcutHint("close", t), "J/K move · S tomorrow · P pick a date · U no date · X drop · Enter open");
  assert.equal(shortcutHint("followUp", t), "J/K move · R got a reply · N nudge again (+3 working days) · Q give up");
  assert.equal(paletteHint(t), "Enter open · ⌘Enter create task · C new task · G then D/T/P/W/L/F/H/S navigate · Esc close");
});
