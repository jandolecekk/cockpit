// Project colours and editing a project: lib/db.ts, lib/ui-format.ts, lib/project-edit.ts and the MCP tool.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { REPO, tempCockpit } from "./helpers.ts";

tempCockpit();
const db = await import("../lib/db.ts");
const { PROJECT_COLORS, isProjectColor, pickProjectColor, projectColor, projectColorCss, projectVar } = await import("../lib/ui-format.ts");
const { parseProjectEdit, PROJECT_LIMITS } = await import("../lib/project-edit.ts");

const colorOf = (slug: string) => db.getProject(slug)!.color;
/** Close the cached connection, so the next call opens the file again and runs the migrations (an app restart). */
function reopen() {
  const g = globalThis as unknown as { __cockpitDb?: DatabaseSync };
  g.__cockpitDb?.close();
  delete g.__cockpitDb;
}

test("new projects take the palette in order and never share a colour while it has room", () => {
  const slugs = PROJECT_COLORS.map((_, i) => `p${i}`);
  for (const slug of slugs) db.upsertProject({ slug });
  assert.deepEqual(slugs.map(colorOf), PROJECT_COLORS);
  assert.equal(new Set(slugs.map(colorOf)).size, PROJECT_COLORS.length);
});

test("a full palette hands out the least used colour", () => {
  db.upsertProject({ slug: "extra-1" });
  db.upsertProject({ slug: "extra-2" });
  assert.equal(colorOf("extra-1"), PROJECT_COLORS[0]);
  assert.equal(colorOf("extra-2"), PROJECT_COLORS[1]);
});

test("colours are stored: the same after a restart and after other projects change", () => {
  const before = db.listProjects({ includeDone: true }).map((p) => [p.slug, p.color]);
  reopen();
  db.upsertProject({ slug: "p3", name: "Renamed", left_off: "Somewhere" });
  db.upsertProject({ slug: "later" });
  const after = new Map(db.listProjects({ includeDone: true }).map((p) => [p.slug, p.color]));
  for (const [slug, color] of before) assert.equal(after.get(slug as string), color, slug as string);
});

test("an archived project frees its colour and gets a free one when it comes back", () => {
  for (const p of db.listProjects({ includeDone: true })) db.updateProject(p.slug, { status: "done" });
  db.upsertProject({ slug: "a" });
  db.upsertProject({ slug: "b" });
  assert.deepEqual([colorOf("a"), colorOf("b")], PROJECT_COLORS.slice(0, 2));
  // Archived, its colour goes to the next new project …
  db.updateProject("a", { status: "done" });
  db.upsertProject({ slug: "c" });
  assert.equal(colorOf("c"), PROJECT_COLORS[0]);
  // … so on the way back it takes the first free one, from the UI and from MCP alike.
  db.updateProject("a", { status: "active" });
  assert.equal(colorOf("a"), PROJECT_COLORS[2]);
  db.upsertProject({ slug: "b", status: "done" });
  db.upsertProject({ slug: "d" });
  assert.equal(colorOf("d"), PROJECT_COLORS[1]);
  db.upsertProject({ slug: "b", status: "paused" });
  assert.equal(colorOf("b"), PROJECT_COLORS[3]);
  // A colour nobody took meanwhile is kept.
  db.updateProject("d", { status: "done" });
  db.updateProject("d", { status: "active" });
  assert.equal(colorOf("d"), PROJECT_COLORS[1]);
});

test("upsertProject takes an explicit colour, keeps it on later updates and rejects unknown ones", () => {
  assert.equal(db.upsertProject({ slug: "chosen", color: "pink" }).color, "pink");
  assert.equal(db.upsertProject({ slug: "chosen", next_step: "Ship it" }).color, "pink");
  assert.equal(db.upsertProject({ slug: "chosen", color: "teal" }).color, "teal");
  assert.throws(() => db.upsertProject({ slug: "chosen", color: "#ff0000" }), /Unknown project colour/);
  assert.equal(colorOf("chosen"), "teal");
});

test("pickProjectColor ignores empty and unknown values", () => {
  assert.equal(pickProjectColor([]), PROJECT_COLORS[0]);
  assert.equal(pickProjectColor([null, undefined, "mauve"]), PROJECT_COLORS[0]);
  assert.equal(pickProjectColor([PROJECT_COLORS[0], PROJECT_COLORS[2]]), PROJECT_COLORS[1]);
});

test("projectColor reads the layout's variable and falls back to a palette colour", () => {
  assert.equal(projectVar("website"), "--pc-website");
  // Anything that is not a plain slug character is encoded, so no slug can break out of the stylesheet.
  assert.match(projectVar("a b_c;}</style>"), /^--pc-[a-z0-9_-]+$/);
  assert.notEqual(projectVar("a_b"), projectVar("a-b"));
  assert.match(projectColor("website"), /^var\(--pc-website, oklch\(.+\)\)$/);
  const css = projectColorCss([
    { slug: "website", color: "blue" },
    { slug: "old", color: null },
    { slug: "odd", color: "mauve" },
  ]);
  assert.match(css, /^:root\{--pc-website:oklch\([^;]+\)\}$/);
});

test("updateProject writes the given fields, clears emptied ones and bumps updated_at", () => {
  db.upsertProject({ slug: "edit", name: "Edit me", summary: "A summary", left_off: "Here", next_step: "There" });
  const p = db.updateProject("edit", { name: "  Edited  ", color: "indigo", status: "paused", left_off: "  New state ", next_step: null, summary: "" })!;
  assert.equal(p.name, "Edited");
  assert.equal(p.color, "indigo");
  assert.equal(p.status, "paused");
  assert.equal(p.left_off, "New state");
  assert.equal(p.next_step, null);
  assert.equal(p.summary, null);
  // Keys that are not in the patch stay.
  assert.equal(db.updateProject("edit", { next_step: "Next" })!.left_off, "New state");
  assert.equal(db.updateProject("edit", {})!.name, "Edited");
});

test("updateProject rejects an empty name, an unknown status or colour, and an unknown project", () => {
  assert.throws(() => db.updateProject("edit", { name: "   " }), /needs a name/);
  assert.throws(() => db.updateProject("edit", { status: "archived" as never }), /Unknown project status/);
  assert.throws(() => db.updateProject("edit", { color: "mauve" as never }), /Unknown project colour/);
  assert.equal(db.getProject("edit")!.name, "Edited");
  assert.equal(db.updateProject("nope", { name: "X" }), null);
});

test("an archived project leaves the default project list (the sidebar) and comes back", () => {
  db.upsertProject({ slug: "side" });
  assert.ok(db.listProjects().some((p) => p.slug === "side"));
  db.updateProject("side", { status: "done" });
  assert.ok(!db.listProjects().some((p) => p.slug === "side"));
  assert.ok(db.listProjects({ includeDone: true }).some((p) => p.slug === "side"));
  db.updateProject("side", { status: "active" });
  assert.ok(db.listProjects().some((p) => p.slug === "side" && p.status === "active"));
});

test("parseProjectEdit trims, clears empty text and keeps only known keys", () => {
  const r = parseProjectEdit({ name: " Website ", summary: "  ", left_off: " Done so far ", next_step: null, status: "done", color: "sky", slug: "x", folder: "/tmp" });
  assert.deepEqual(r, { ok: true, patch: { name: "Website", status: "done", color: "sky", summary: null, left_off: "Done so far", next_step: null } });
  assert.deepEqual(parseProjectEdit({}), { ok: true, patch: {} });
});

test("parseProjectEdit names the field that is wrong", () => {
  const bad = (raw: unknown) => {
    const r = parseProjectEdit(raw);
    assert.equal(r.ok, false);
    return r.ok ? null : [r.error, r.field];
  };
  assert.deepEqual(bad({ name: " " }), ["nameRequired", "name"]);
  assert.deepEqual(bad({ name: "x".repeat(PROJECT_LIMITS.name + 1) }), ["tooLong", "name"]);
  assert.deepEqual(bad({ name: "ok", left_off: "x".repeat(PROJECT_LIMITS.left_off + 1) }), ["tooLong", "left_off"]);
  assert.deepEqual(bad({ status: "archived" }), ["badStatus", "status"]);
  assert.deepEqual(bad({ color: "#fff" }), ["badColor", "color"]);
  assert.deepEqual(bad({ name: 5 }), ["badInput", "name"]);
  assert.deepEqual(bad({ next_step: ["a"] }), ["badInput", "next_step"]);
  assert.deepEqual(bad(null), ["badInput", undefined]);
  assert.deepEqual(bad("name=x"), ["badInput", undefined]);
  assert.equal(parseProjectEdit({ name: "x".repeat(PROJECT_LIMITS.name) }).ok, true);
});

// ----- the MCP tool, over stdio on the same database -----

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--no-warnings", path.join(REPO, "mcp", "server.ts")],
  // tempCockpit() has pointed this process at the temporary database; the server inherits that.
  env: { ...process.env } as Record<string, string>,
});
const client = new Client({ name: "projects-test", version: "1.0.0" });
await client.connect(transport);
after(() => client.close());

async function upsert(args: Record<string, unknown>) {
  const r: any = await client.callTool({ name: "upsert_project", arguments: args });
  const text = r.content?.[0]?.text ?? "";
  return { error: Boolean(r.isError), text, data: r.isError ? null : JSON.parse(text) };
}

test("MCP upsert_project: the colour is automatic unless one is passed", async () => {
  const auto = await upsert({ slug: "mcp-auto", name: "From Claude" });
  assert.equal(auto.error, false);
  assert.ok(isProjectColor(auto.data.color));
  const chosen = await upsert({ slug: "mcp-chosen", color: "orange" });
  assert.equal(chosen.data.color, "orange");
  // Updating without a colour keeps the one it has.
  assert.equal((await upsert({ slug: "mcp-chosen", left_off: "Halfway" })).data.color, "orange");
  assert.equal((await upsert({ slug: "mcp-auto", color: "green" })).data.color, "green");
});

test("MCP upsert_project rejects a colour outside the palette", async () => {
  const r = await upsert({ slug: "mcp-bad", color: "#00ff00" });
  assert.equal(r.error, true);
  assert.equal(db.getProject("mcp-bad"), null);
});
