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
  const files = (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));
  const code = files.map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n");
  for (const act of new Set(Object.values(ROW_KEYS))) {
    assert.ok(code.includes(`"${act}"`), `no button with data-act "${act}"`);
  }
});

test("the go-to table is the one the sheet lists", () => {
  assert.deepEqual(GO_KEYS, { d: "/", t: "/tasks", p: "/projects", w: "/review", m: "/time", l: "/people", f: "/graph", h: "/timeline", s: "/settings" });
  const listed = SHORTCUTS.find((s) => s.id === "global")!.items.filter((s) => s.go).map((s) => s.keys[0]);
  assert.deepEqual(listed, ["G D", "G T", "G P", "G W", "G M", "G L", "G F", "G H", "G S"]);
});

test("the hints under the lists are generated from the list", () => {
  assert.equal(shortcutHint("triage", t), "J/K move · E keep · S tomorrow · D already done · X drop · Enter open");
  assert.equal(shortcutHint("plan", t), "J/K move · T today · S tomorrow · W by Friday · Enter open");
  assert.equal(shortcutHint("stale", t), "J/K move · T today · S tomorrow · W by Friday · X drop · Enter open");
  assert.equal(shortcutHint("close", t), "J/K move · S tomorrow · P pick a date · U no date · X drop · Enter open");
  assert.equal(shortcutHint("followUp", t), "J/K move · R got a reply · N nudge again (+3 working days) · Q give up");
  assert.equal(paletteHint(t), "Enter open · ⌘Enter create task · C new task · G then D/T/P/W/M/L/F/H/S navigate · Esc close");
});

// Which global keys stand aside while a modal is open (lib/keys.ts).
const { MODAL_SELECTOR, PALETTE_MODAL, globalKeyBlocked, openModals } = await import("../lib/keys.ts");

/** A stand-in for `document`: the open modals as the selector would find them. */
const page = (...els: { tag: string; mark?: string }[]) => ({
  querySelectorAll: (selector: string) => {
    assert.equal(selector, MODAL_SELECTOR);
    return els.map((el) => ({ tagName: el.tag, getAttribute: (name: string) => (name === "data-modal" ? el.mark ?? null : null) }));
  },
});
const SHEET = { tag: "DIALOG" }; // a native <dialog open>: the shortcuts sheet, an editor
const PALETTE = { tag: "DIV", mark: PALETTE_MODAL };
const DRAWER = { tag: "ASIDE" };

test("open modals are told apart: a native dialog, the palette, the task drawer", () => {
  assert.deepEqual(openModals(page()), []);
  assert.deepEqual(openModals(page(SHEET)), ["sheet"]);
  assert.deepEqual(openModals(page(PALETTE)), ["palette"]);
  assert.deepEqual(openModals(page(DRAWER)), ["drawer"]);
  assert.deepEqual(openModals(page(DRAWER, PALETTE, SHEET)), ["drawer", "palette", "sheet"]);
  // The selector finds both kinds of modal the app has.
  assert.ok(MODAL_SELECTOR.includes("dialog[open]") && MODAL_SELECTOR.includes('[role="dialog"][aria-modal="true"]'));
});

test("⌘K and / do nothing over a native dialog, but still work on the page and over the drawer", () => {
  assert.equal(globalKeyBlocked("palette", []), false);
  assert.equal(globalKeyBlocked("palette", ["drawer"]), false);
  assert.equal(globalKeyBlocked("palette", ["sheet"]), true);
  assert.equal(globalKeyBlocked("palette", ["drawer", "sheet"]), true);
  // ⌘K closes the palette whenever the palette is the open one.
  assert.equal(globalKeyBlocked("palette", ["palette"]), false);
  assert.equal(globalKeyBlocked("palette", ["drawer", "palette"]), false);
  assert.equal(globalKeyBlocked("palette", ["palette", "sheet"]), false);
});

test("? opens the shortcuts on the page and over the drawer, never on top of a dialog or the palette", () => {
  assert.equal(globalKeyBlocked("shortcuts", []), false);
  assert.equal(globalKeyBlocked("shortcuts", ["drawer"]), false);
  assert.equal(globalKeyBlocked("shortcuts", ["sheet"]), true);
  assert.equal(globalKeyBlocked("shortcuts", ["palette"]), true);
  assert.equal(globalKeyBlocked("shortcuts", ["drawer", "palette"]), true);
});

test("the palette and the sheet ask the shared helper, and the palette carries its mark", () => {
  const read = (f: string) => fs.readFileSync(path.join(REPO, "components", f), "utf8");
  const palette = read("CommandPalette.tsx");
  assert.ok(palette.includes('globalKeyBlocked("palette"') && palette.includes("data-modal={PALETTE_MODAL}"));
  assert.ok(read("ShortcutsSheet.tsx").includes('globalKeyBlocked("shortcuts"'));
  // Every native dialog of the app is opened as a modal, which is what the selector relies on.
  for (const f of (fs.readdirSync(path.join(REPO, "components"), { recursive: true }) as string[]).filter((x) => /\.tsx?$/.test(x))) {
    const code = read(f);
    if (code.includes("<dialog")) assert.ok(code.includes(".showModal()"), `${f}: a <dialog> that is not opened with showModal()`);
  }
});
