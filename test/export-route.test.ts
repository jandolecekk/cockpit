// GET /api/export (app/api/export/route.ts): the download headers, an empty cockpit, and the host
// check of proxy.ts in front of it. The app's "@/..." imports are resolved here as the bundler
// does (tsconfig "paths"), so the real proxy and route modules are tested, not copies.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { REPO, tempCockpit } from "./helpers.ts";

tempCockpit();
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) {
      const base = path.join(REPO, specifier.slice(2));
      const file = [".ts", ".tsx"].map((ext) => base + ext).find((f) => fs.existsSync(f)) ?? base;
      return next(pathToFileURL(file).href, context);
    }
    // next/server has no "exports" map: Node's ESM resolver needs the file name.
    if (specifier === "next/server") return next("next/server.js", context);
    return next(specifier, context);
  },
});

const proxyModule = await import("../proxy.ts");
const { GET } = await import("../app/api/export/route.ts");
const { NextRequest } = await import("next/server");
const { localDate } = await import("../lib/config.ts");

const get = (query: string) => GET(new Request(`http://localhost:3333/api/export${query}`));

test("an empty cockpit exports in every format", async () => {
  const json = JSON.parse(await (await get("?format=json")).text());
  for (const table of ["projects", "tasks", "task_events", "context_items", "entities", "context_entities", "context_projects", "events", "briefs", "sync_runs"])
    assert.deepEqual(json[table], [], table);
  const csv = await (await get("?format=csv")).text();
  // Response.text() drops a leading BOM when decoding: read the bytes.
  const bytes = new Uint8Array(await (await get("?format=csv")).arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(csv.split("\r\n").filter(Boolean).length, 1, "only the header row");
  const md = await (await get("?format=md")).text();
  assert.ok(md.includes("Nothing here yet."));
});

test("a download, never cached, named after today", async () => {
  for (const [format, type] of [
    ["json", "application/json; charset=utf-8"],
    ["csv", "text/csv; charset=utf-8"],
    ["md", "text/markdown; charset=utf-8"],
  ]) {
    const r = await get(`?format=${format}`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("content-type"), type);
    assert.equal(r.headers.get("content-disposition"), `attachment; filename="cockpit-${localDate()}.${format}"`);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  }
  assert.equal((await get("")).headers.get("content-type"), "application/json; charset=utf-8", "JSON without a format");
});

test("an unknown format is refused", async () => {
  const r = await get("?format=xlsx");
  assert.equal(r.status, 400);
  assert.equal(r.headers.get("content-disposition"), null);
});

test("done and dropped tasks follow the query", async () => {
  const db = await import("../lib/db.ts");
  const done = db.createTask({ title: "Pick the hosting" }).task;
  db.updateTask(done.id, { status: "done" });
  const dropped = db.createTask({ title: "Try a chatbot" }).task;
  db.updateTask(dropped.id, { status: "dropped" });
  const csv = async (q: string) => (await get(`?format=csv${q}`)).text();
  assert.ok((await csv("")).includes("Pick the hosting"));
  assert.ok(!(await csv("")).includes("Try a chatbot"));
  assert.ok(!(await csv("&done=0")).includes("Pick the hosting"));
  assert.ok((await csv("&dropped=1")).includes("Try a chatbot"));
});

test("the proxy runs for the export route: it has no matcher, so it sees every request", () => {
  assert.ok(!("config" in proxyModule), "a config with a matcher could leave /api/export out");
});

test("the proxy refuses an export for another host (DNS rebinding) and lets the app's own through", () => {
  const ask = (host: string) => proxyModule.proxy(new NextRequest("http://localhost:3333/api/export?format=json", { headers: { host } }));
  for (const host of ["attacker.example:3333", "attacker.example", "localhost.attacker.example:3333", "192.168.1.20:3333"]) {
    const r = ask(host);
    assert.equal(r.status, 403, host);
    assert.equal(r.headers.get("cache-control"), "no-store");
  }
  for (const host of ["localhost:3333", "127.0.0.1:3333"]) {
    const r = ask(host);
    // NextResponse.next(): the request goes on to the route.
    assert.equal(r.headers.get("x-middleware-next"), "1", host);
  }
});
