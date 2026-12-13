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
  assert.deepEqual(db.syncUndoPreview(), { id: last.id, drops: 1, reopens: 1, hides: 1, kept: 0, others: 0 });
  assert.deepEqual(db.undoSync(last.id), { drops: 1, reopens: 1, hides: 1, kept: 0, others: 0 });
  const next = await call("begin_sync");
  assert.ok(next.data.last_sync.id < last.id);
  assert.deepEqual((await call("search_context", { project: "ops" })).data.map((c: { title: string }) => c.title), ["A note from a session"]);
  assert.ok(!(await call("get_project", { slug: "ops" })).data.context.some((c: { title: string }) => c.title === "Planning"));
  await call("record_sync", { summary: "nothing new" });
});

test("a second begin_sync in the same run returns the same run", async () => {
  const first = await call("begin_sync");
  const second = await call("begin_sync");
  assert.equal(second.data.sync_id, first.data.sync_id);
  assert.equal(second.data.already_open, true);
  assert.equal(rows("SELECT COUNT(*) AS c FROM sync_runs WHERE begun_at IS NOT NULL AND finished_at IS NULL")[0].c, 1);
});

test("what the user asks for in the middle of a sync is not the run's", async () => {
  const id = (await call("begin_sync")).data.sync_id;
  const derived = await call("create_task", { title: "Review the vendor contract", project: "ops", source: "meeting Planning", source_ref: "meeting-2" });
  const dictated = await call("create_task", { title: "Call the landlord about the lease", project: "ops", created_by: "me" });
  assert.equal(derived.data.task.sync_id, id);
  assert.equal(dictated.data.task.sync_id, null);
  const mine = rows("SELECT id FROM tasks WHERE title = 'Something the user asked for afterwards'")[0].id;
  await call("update_task", { id: mine, status: "done", evidence: "user asked in this session" });
  assert.deepEqual(rows("SELECT DISTINCT sync_id FROM task_events WHERE task_id = ? AND kind != 'created'", mine), [{ sync_id: null }]);
  assert.deepEqual(rows("SELECT sync_id FROM task_events WHERE task_id = ?", dictated.data.task.id), [{ sync_id: null }]);
  await call("record_sync", { summary: "1 task" });
  const db = await import("../lib/db.ts");
  assert.deepEqual(db.undoSync(id), { drops: 1, reopens: 0, hides: 0, kept: 0, others: 0 });
  assert.equal(db.getTask(dictated.data.task.id)!.status, "todo", "the dictated task is untouched by the undo");
  assert.equal(db.getTask(mine)!.status, "done");
});

test("get_today says the last sync was undone and names the run in effect", async () => {
  const today = (await call("get_today")).data;
  const last = (await call("get_last_sync")).data;
  assert.equal(today.lastSync.undone, true);
  assert.ok(today.lastSync.undone_at);
  assert.equal(today.lastSyncInEffect.id, last.id);
  assert.notEqual(today.lastSync.id, last.id);
});

test("a run left open expires: the session stops linking, and record_sync records a run without a link", async () => {
  const id = (await call("begin_sync")).data.sync_id;
  const during = await call("create_task", { title: "Draft the quarterly summary", project: "ops", source: "session ops", source_ref: "s-1" });
  assert.equal(during.data.task.sync_id, id);
  // The sync died half-way; the session goes on for the rest of the day.
  const raw = new DatabaseSync(dbFile);
  raw.prepare("UPDATE sync_runs SET begun_at = ? WHERE id = ?").run(new Date(Date.now() - 7 * 3600e3).toISOString(), id);
  raw.close();
  const later = await call("create_task", { title: "Order new monitors", project: "ops", source: "chat #office", source_ref: "c-1" });
  assert.equal(later.data.task.sync_id, null);
  assert.equal((await call("push_context", { kind: "note", title: "Later note", source_ref: "note-9" })).data.item.sync_id, null);
  const recorded = await call("record_sync", { summary: "a later sync without begin_sync" });
  assert.notEqual(recorded.data.id, id);
  assert.equal(recorded.data.begun_at, null);
  assert.equal(rows("SELECT finished_at FROM sync_runs WHERE id = ?", id)[0].finished_at, null, "the abandoned run is never closed");
  const db = await import("../lib/db.ts");
  assert.equal(db.syncUndoPreview(), null, "nothing of the conversation became undoable");
  // A new run can begin afterwards.
  const fresh = await call("begin_sync");
  assert.notEqual(fresh.data.sync_id, id);
  assert.equal(fresh.data.already_open, undefined);
  await call("record_sync", { summary: "fresh" });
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
