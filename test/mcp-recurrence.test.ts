// Recurring tasks over MCP: create_task and update_task take a repeat rule (null stops it),
// get_task returns it, and closing a recurring task creates its next occurrence.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { REPO, tempCockpit } from "./helpers.ts";

const { db, cfg } = tempCockpit();
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--no-warnings", path.join(REPO, "mcp", "server.ts")],
  env: { ...process.env, COCKPIT_DB: db, COCKPIT_CONFIG: cfg } as Record<string, string>,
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

test("create_task and update_task list recurrence with its rules and null", async () => {
  const { tools } = await client.listTools();
  for (const name of ["create_task", "update_task"]) {
    const prop: any = (tools.find((t) => t.name === name)!.inputSchema as any).properties.recurrence;
    assert.ok(prop, name);
    const text = JSON.stringify(prop);
    for (const rule of ["daily", "weekdays", "weekly", "monthly", "yearly"]) assert.ok(text.includes(rule), `${name} ${rule}`);
    assert.ok(text.includes("null"), `${name} takes null`);
  }
});

test("a rule is set on create, returned by get_task, and a close spawns the next one", async () => {
  const created = await call("create_task", { title: "Send the weekly report", project: "ops", created_by: "me", due: "2030-01-07", recurrence: "weekly" });
  assert.equal(created.error, false);
  const id = created.data.task.id;
  assert.equal(created.data.task.recurrence, "weekly");
  assert.equal((await call("get_task", { id })).data.task.recurrence, "weekly");
  const closed = await call("update_task", { id, status: "done", evidence: "user asked in this session" });
  assert.equal(closed.error, false);
  const open = (await call("list_tasks", { project: "ops" })).data;
  assert.equal(open.length, 1);
  assert.equal(open[0].recurs_from, id);
  assert.equal(open[0].due, "2030-01-14");
  assert.equal(open[0].recurrence, "weekly");
  // The same title again finds the open occurrence instead of a second task.
  const again = await call("create_task", { title: "Send the weekly report", project: "ops" });
  assert.equal(again.data.duplicate, true);
  assert.equal(again.data.task.id, open[0].id);
});

test("update_task changes and stops the rule; an unknown rule is refused", async () => {
  const id = (await call("create_task", { title: "Water the plants", project: "home", created_by: "me" })).data.task.id;
  assert.equal((await call("update_task", { id, recurrence: "daily" })).data.recurrence, "daily");
  assert.equal((await call("update_task", { id, recurrence: "hourly" })).error, true);
  assert.equal((await call("update_task", { id, recurrence: null })).data.recurrence, null);
  const history = (await call("get_task_history", { id, kind: "recurrence" })).data.events;
  assert.deepEqual(history.map((e: any) => e.new_value), [null, "daily"]);
});

test("a date that is no calendar date is refused", async () => {
  for (const due of ["2026-13-01", "2026-02-30"]) {
    const r = await call("create_task", { title: `Book the venue ${due}`, project: "ops", created_by: "me", due, recurrence: "monthly" });
    assert.equal(r.error, true, due);
  }
});
