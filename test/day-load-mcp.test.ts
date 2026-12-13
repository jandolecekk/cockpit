// get_today over MCP carries day_load (lib/day-load.ts), so Claude can say how much of the day is free.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { REPO, tempCockpit } from "./helpers.ts";

const { db, cfg } = tempCockpit({ workday: { start: "08:00", end: "16:00" } });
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
  return { error: Boolean(r.isError), data: JSON.parse(text) };
}

// A Monday far ahead, so the working day has not begun whatever the clock says.
const DAY = "2030-01-07";

test("get_today has a small day_load: meetings merged, free time in the configured working day, tasks as Today counts them", async () => {
  await call("set_events", {
    date: DAY,
    events: [
      { start: "09:00", end: "10:00", title: "Planning" },
      { start: "09:30", end: "11:00", title: "Design review" },
      { title: "Conference (all day)" },
    ],
  });
  await call("create_task", { title: "Write the release notes", due: DAY, created_by: "me" });
  await call("create_task", { title: "Proposed by Claude, not triaged yet", due: DAY, created_by: "claude", source: "test", source_ref: "t-1" });
  const { error, data } = await call("get_today", { date: DAY });
  assert.equal(error, false);
  assert.deepEqual(data.day_load, {
    meetingMin: 120,
    meetings: 2,
    freeMin: 8 * 60 - 120,
    freeFromNow: false,
    tasks: 1,
    tight: false,
    phase: "before",
    workday: { start: "08:00", end: "16:00" },
  });
});

test("get_today's description tells Claude what day_load holds", async () => {
  const { tools } = await client.listTools();
  assert.match(tools.find((t) => t.name === "get_today")!.description ?? "", /day_load/);
});
