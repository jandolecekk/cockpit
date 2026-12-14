// Leaving a page with unsaved changes (lib/leave-guard.ts): what the in-app navigation asks first.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { REPO } from "./helpers.ts";
import { leaveBlocked, setLeaveGuard } from "../lib/leave-guard.ts";

test("with no unsaved changes nothing is held back", () => {
  assert.equal(leaveBlocked("/tasks"), false);
  assert.equal(leaveBlocked("/"), false);
});

test("a guard holds a navigation to another page and is told where it was going", () => {
  const asked: string[] = [];
  const off = setLeaveGuard({ path: "/settings", ask: (href) => asked.push(href) });
  assert.equal(leaveBlocked("/tasks"), true);
  assert.equal(leaveBlocked("/projects/website?view=board"), true);
  assert.equal(leaveBlocked("/"), true);
  assert.equal(leaveBlocked("/settings/other"), true);
  assert.deepEqual(asked, ["/tasks", "/projects/website?view=board", "/", "/settings/other"]);

  // Staying on the page is not leaving it: the page itself, a query (the task drawer), an anchor.
  for (const href of ["/settings", "/settings?task=4", "/settings#sources", "?task=4", "#top", ""]) assert.equal(leaveBlocked(href), false, href);
  assert.equal(asked.length, 4);

  off();
  assert.equal(leaveBlocked("/tasks"), false);
  assert.equal(asked.length, 4);
});

test("taking a guard off leaves a newer one in place", () => {
  const first = setLeaveGuard({ path: "/settings", ask: () => {} });
  const second = setLeaveGuard({ path: "/settings", ask: () => {} });
  first();
  assert.equal(leaveBlocked("/tasks"), true);
  second();
  assert.equal(leaveBlocked("/tasks"), false);
});

test("every way out of a page in the app shell asks the guard", () => {
  const read = (f: string) => fs.readFileSync(path.join(REPO, f), "utf8");
  // Sidebar and tab bar: every link.
  const nav = read("components/Nav.tsx");
  const main = nav.slice(nav.indexOf("export function Nav("));
  assert.equal(main.split("<Link").length, main.split("onNavigate={").length, "a <Link> in Nav without onNavigate");
  // The palette and the G keys: no router.push that does not ask first.
  const palette = read("components/CommandPalette.tsx");
  assert.equal(palette.split("router.push(").length - 1, 1, "router.push only inside go()");
  assert.ok(palette.includes("if (!leaveBlocked(href)) router.push(href"));
  // Settings saves each change at once, so it holds nothing back: a change still waiting (a time
  // being typed) is saved when the page goes away, and leaving is never asked about.
  const pane = read("components/settings/SettingsPane.tsx");
  assert.ok(pane.includes("void flush();") && !pane.includes("setLeaveGuard("));
});
