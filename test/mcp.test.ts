// The MCP server end to end over stdio, as Claude Code talks to it.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { REPO, tempCockpit } from "./helpers.ts";

const { db, cfg } = tempCockpit();
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--no-warnings", path.join(REPO, "mcp", "server.ts")],
  env: { ...process.env, COCKPIT_DB: db, COCKPIT_CONFIG: cfg, COCKPIT_MAX_CLOSES: "2" } as Record<string, string>,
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

test("lists all 18 tools", async () => {
  const { tools } = await client.listTools();
  assert.equal(tools.length, 18);
  for (const name of ["get_today", "create_task", "update_task", "push_context", "write_brief", "record_sync"]) {
    assert.ok(tools.some((t) => t.name === name), name);
  }
});

test("create_task, then get_today shows it as new from Claude", async () => {
  const r = await call("create_task", { title: "Ship the pricing page", project: "website" });
  assert.equal(r.error, false);
  const today = await call("get_today");
  assert.ok(today.text.includes("Ship the pricing page"));
});

test("closing a task needs evidence", async () => {
  const { data } = await call("create_task", { title: "Rotate the API key", project: "ops" });
  const id = data.task?.id ?? data.id;
  const refused = await call("update_task", { id, status: "done" });
  assert.equal(refused.error, true);
  assert.match(refused.text, /evidence/);
  const closed = await call("update_task", { id, status: "done", evidence: "commit a1b2c3d" });
  assert.equal(closed.error, false);
  assert.match(closed.data.notes, /commit a1b2c3d/);
});

test("at most COCKPIT_MAX_CLOSES closes per session, unless the user confirmed", async () => {
  const ids: number[] = [];
  for (const title of ["Task one to close", "Task two to close", "Task three to close"]) {
    const { data } = await call("create_task", { title, project: "ops" });
    ids.push(data.task?.id ?? data.id);
  }
  // One close was used by the previous test; the limit is 2.
  assert.equal((await call("update_task", { id: ids[0], status: "done", evidence: "x" })).error, false);
  const over = await call("update_task", { id: ids[1], status: "done", evidence: "x" });
  assert.equal(over.error, true);
  assert.match(over.text, /limit/);
  assert.equal((await call("update_task", { id: ids[1], status: "done", evidence: "x", user_confirmed: true })).error, false);
});

test("record_sync saves the day's database backup", async () => {
  const { error, data } = await call("record_sync", { summary: "test run" });
  assert.equal(error, false);
  assert.ok(data.backup, "backup path returned");
  assert.ok(fs.existsSync(data.backup));
  assert.equal(path.dirname(data.backup), path.join(path.dirname(db), "backups"));
});
