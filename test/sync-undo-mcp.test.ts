// The MCP side of "undo the last sync": begin_sync opens a run, every write through the server
// until record_sync carries its id, and Claude gets no tool to undo a run.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { REPO, tempCockpit } from "./helpers.ts";

const { db: dbFile, cfg } = tempCockpit();
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--no-warnings", path.join(REPO, "mcp", "server.ts")],
  env: { ...process.env, COCKPIT_DB: dbFile, COCKPIT_CONFIG: cfg, COCKPIT_ACTOR: "sync" } as Record<string, string>,
});
const client = new Client({ name: "cockpit-test", version: "1.0.0" });
await client.connect(transport);
after(() => client.close());

async function call(name: string, args: Record<string, unknown> = {}) {
  const r: any = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? "";
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {}
  return { error: Boolean(r.isError), text, data };
}

/** Read the database the server writes, from this process. */
function rows(sql: string, ...args: (string | number)[]) {
  const raw = new DatabaseSync(dbFile, { readOnly: true });
  try {
    return raw.prepare(sql).all(...args).map((r) => ({ ...(r as object) })) as Record<string, any>[];
  } finally {
    raw.close();
  }
}

test("writes outside a sync carry no run", async () => {
  const { data } = await call("create_task", { title: "Renew the licence", project: "ops", created_by: "me" });
  const item = await call("push_context", { kind: "note", title: "A note from a session", project: "ops", source_ref: "note-1" });
  assert.equal(data.task.sync_id, null);
  assert.equal(item.data.item.sync_id, null);
});

test("an old skill text still works: record_sync alone records a run without a link", async () => {
  const { error, data } = await call("record_sync", { summary: "the old way" });
  assert.equal(error, false);
  assert.equal(data.begun_at, null);
  assert.equal((await call("get_last_sync")).data.id, data.id);
});

test("begin_sync … record_sync: everything written in between is linked to the run", async () => {
  const before = (await call("get_last_sync")).data;
  const begun = await call("begin_sync");
  assert.equal(begun.error, false);
  const id = begun.data.sync_id;
  assert.ok(Number.isInteger(id));
  assert.equal(begun.data.last_sync.id, before.id, "the window starts at the last run in effect");
  // The open run is not the last sync yet.
  assert.equal((await call("get_last_sync")).data.id, before.id);

  const created = await call("create_task", { title: "Send the recap", project: "ops", source: "meeting Planning", source_ref: "meeting-1" });
  assert.equal(created.data.task.sync_id, id);
  const old = rows("SELECT id FROM tasks WHERE title = 'Renew the licence'")[0].id;
  const closed = await call("update_task", { id: old, status: "done", evidence: "commit a1b2c3d" });
  assert.equal(closed.error, false);
  const pushed = await call("push_context", { kind: "meeting", title: "Planning", project: "ops", source_ref: "meeting-1", people: ["Ben Carter"] });
  assert.equal(pushed.data.item.sync_id, id);
  // An item from before the run that the run only updates stays its own.
  const updated = await call("push_context", { kind: "note", title: "A note from a session", body: "more", source_ref: "note-1" });
  assert.equal(updated.data.item.sync_id, null);

  const done = await call("record_sync", { summary: "1 context item, 1 task created, 1 closed" });
  assert.equal(done.data.id, id);
  assert.ok(done.data.begun_at && done.data.finished_at);
  assert.equal((await call("get_last_sync")).data.id, id);

  assert.deepEqual(rows("SELECT kind, actor, sync_id FROM task_events WHERE task_id = ? ORDER BY id", created.data.task.id), [{ kind: "created", actor: "sync", sync_id: id }]);
  const history = rows("SELECT kind, sync_id FROM task_events WHERE task_id = ? AND kind != 'created' ORDER BY id", old);
  assert.ok(history.some((e) => e.kind === "status"));
  for (const e of history) assert.equal(e.sync_id, id, e.kind);

  // After record_sync the same session's writes are ordinary again.
  const later = await call("create_task", { title: "Something the user asked for afterwards", project: "ops", created_by: "me" });
  assert.equal(later.data.task.sync_id, null);
});

test("the user can undo that run in the app; the next sync starts where the run before it ended", async () => {
  process.env.COCKPIT_DB = dbFile;
  const db = await import("../lib/db.ts");
  const last = db.getLastSyncRun()!;
  assert.deepEqual(db.syncUndoPreview(), { id: last.id, drops: 1, reopens: 1, hides: 1, kept: 0 });
  assert.deepEqual(db.undoSync(last.id), { drops: 1, reopens: 1, hides: 1, kept: 0 });
  const next = await call("begin_sync");
  assert.ok(next.data.last_sync.id < last.id);
  assert.deepEqual((await call("search_context", { project: "ops" })).data.map((c: { title: string }) => c.title), ["A note from a session"]);
  assert.ok(!(await call("get_project", { slug: "ops" })).data.context.some((c: { title: string }) => c.title === "Planning"));
  await call("record_sync", { summary: "nothing new" });
});

test("there is no tool to undo a sync, and the skills name the tools that exist", async () => {
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  assert.ok(names.includes("begin_sync"));
  assert.deepEqual(names.filter((x) => /undo|redo/i.test(x)), []);
  const skill = fs.readFileSync(path.join(REPO, ".claude", "skills", "sync", "SKILL.md"), "utf8");
  assert.match(skill, /`begin_sync`/);
  assert.match(skill, /`record_sync`/);
  for (const m of skill.matchAll(/ToolSearch in one call: ([^\n]+)/g))
    for (const name of [...m[1].matchAll(/`([a-z_]+)`/g)].map((x) => x[1])) assert.ok(names.includes(name), `${name} in the skill's tool list`);
  // Headless runs allow the whole cockpit server, so a new tool needs no entry of its own.
  for (const script of ["run_sync.sh", "run_backfill.sh"]) assert.match(fs.readFileSync(path.join(REPO, "scripts", script), "utf8"), /^\s+mcp__cockpit \\$/m);
});
