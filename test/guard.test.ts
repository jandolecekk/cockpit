// The privacy guard (scripts/guard.ts check-text). Test strings are built at run time,
// so this file itself passes `npm run guard`.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { REPO, tempCockpit } from "./helpers.ts";

const { db, cfg } = tempCockpit({ exclude: ["skunkworks"] });
const cockpit = await import("../lib/db.ts");
cockpit.upsertEntity({ kind: "person", name: "Zora Quillfeather" });
cockpit.upsertProject({ slug: "moonbase-pricing", name: "Moonbase pricing" });

function check(text: string) {
  const r = spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "guard.ts"), "check-text"], {
    input: text,
    env: { ...process.env, COCKPIT_DB: db, COCKPIT_CONFIG: cfg },
    encoding: "utf8",
  });
  return { blocked: r.status !== 0, out: r.stdout + r.stderr };
}

test("clean text passes", () => {
  assert.equal(check("Fix the heatmap tooltip on narrow screens").blocked, false);
});

test("full names and project names from the local cockpit are blocked", () => {
  assert.equal(check("Ask Zora Quillfeather about it").blocked, true);
  assert.equal(check("Notes from moonbase-pricing").blocked, true);
  assert.equal(check("Ask Zora about it").blocked, false); // a first name alone is too common to block
});

test("excluded folders are blocked", () => {
  assert.equal(check("Copied from skunkworks").blocked, true);
});

test("home paths are blocked", () => {
  assert.equal(check("see " + "/Us" + "ers/zora/notes.txt").blocked, true);
  assert.equal(check("see " + "/ho" + "me/zora/notes.txt").blocked, true);
});

test("e-mail addresses are blocked, noreply and example ones pass", () => {
  assert.equal(check("mail " + "zora" + "@" + "moonbase.io").blocked, true);
  assert.equal(check("123+zora@users.noreply.github.com").blocked, false);
  assert.equal(check("someone@example.com").blocked, false);
});

test("secrets are blocked", () => {
  assert.equal(check("key " + "sk-" + "ant-" + "api03-" + "a".repeat(40)).blocked, true);
  assert.equal(check("token " + "gh" + "p_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8").blocked, true);
  assert.equal(check("-----BEGIN " + "OPENSSH PRIVATE KEY-----").blocked, true);
});
