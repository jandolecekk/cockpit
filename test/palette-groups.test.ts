// The command palette's group headers (lib/palette-groups.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PALETTE_GROUP_LABEL, groupItems, paletteGroup } from "../lib/palette-groups.ts";
import { REPO } from "./helpers.ts";

const hit = (type: string, id: string) => ({ kind: "hit", id, hit: { type } });
const cmd = (id: string) => ({ kind: "go", id });

test("each kind of result has its group", () => {
  assert.equal(paletteGroup(hit("project", "p")), "projects");
  assert.equal(paletteGroup(hit("task", "t")), "tasks");
  assert.equal(paletteGroup(hit("person", "a")), "people");
  assert.equal(paletteGroup(hit("topic", "b")), "people");
  assert.equal(paletteGroup(hit("context", "c")), "timeline");
  assert.equal(paletteGroup(cmd("close")), "commands");
  assert.equal(paletteGroup({ kind: "create" }), "commands");
});

test("groups come in the order of their first item; the best match stays first", () => {
  const items = [hit("task", "t1"), hit("project", "p1"), hit("task", "t2"), hit("person", "a1"), hit("context", "c1"), hit("topic", "b1"), cmd("close"), { kind: "create", id: "new" }];
  const groups = groupItems(items);
  assert.deepEqual(
    groups.map((g) => [g.group, g.items.map((x) => x.id)]),
    [
      ["tasks", ["t1", "t2"]],
      ["projects", ["p1"]],
      ["people", ["a1", "b1"]],
      ["timeline", ["c1"]],
      ["commands", ["close", "new"]],
    ],
  );
  // An empty query lists the commands first: they stay the first group.
  assert.equal(groupItems([cmd("close"), cmd("keys"), hit("project", "p1")])[0].group, "commands");
  assert.deepEqual(groupItems([]), []);
});

test("every group header is in the dictionary, in both languages", () => {
  const source = fs.readFileSync(path.join(REPO, "lib/i18n.ts"), "utf8");
  for (const key of Object.values(PALETTE_GROUP_LABEL)) {
    assert.equal(source.split(`\n    ${key}: `).length - 1, 2, `"${key}" must be in en and cs`);
  }
});
