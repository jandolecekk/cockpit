import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tempCockpit } from "./helpers.ts";

const { cfg } = tempCockpit();
const { reloadConfig } = await import("../lib/config.ts");
const { getState, setState } = await import("../lib/db.ts");
const { availableUpdate, checkNow, isNewer, RELEASES_API } = await import("../lib/release-check.ts");
const { VERSION } = await import("../lib/version.ts");

const DAY = 86_400_000;
const T0 = Date.parse("2026-12-11T08:00:00Z");

/** A stand-in for fetch: answers with `body` (or fails) and counts the calls. */
function fakeFetch(body: unknown, ok = true) {
  const calls: string[] = [];
  const fn = async (url: string) => {
    calls.push(url);
    if (body instanceof Error) throw body;
    return { ok, json: async () => body };
  };
  return Object.assign(fn, { calls });
}
const release = (tag: string) => ({ tag_name: tag, html_url: `https://github.com/example/cockpit/releases/tag/${tag}` });

const reset = () => setState("release_check", "null");

test("the version comes from package.json", () => {
  const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(VERSION, pkg.version);
});

test("versions compare by major, minor and patch", () => {
  assert.equal(isNewer("0.4.0", "0.3.0"), true);
  assert.equal(isNewer("v0.3.1", "0.3.0"), true);
  assert.equal(isNewer("1.0.0", "0.12.3"), true);
  assert.equal(isNewer("0.10.0", "0.9.0"), true);
  assert.equal(isNewer("0.3.0", "0.3.0"), false);
  assert.equal(isNewer("0.2.9", "0.3.0"), false);
});

test("without an earlier check, nothing shows and one check starts in the background", async () => {
  reset();
  const f = fakeFetch(release("v0.9.0"));
  assert.equal(availableUpdate("0.3.0", f, T0), null);
  await checkNow(f, T0); // the background check that just started
  assert.deepEqual(f.calls, [RELEASES_API]);
  assert.deepEqual(availableUpdate("0.3.0", f, T0 + 1000), { version: "0.9.0", url: "https://github.com/example/cockpit/releases/tag/v0.9.0" });
  assert.equal(f.calls.length, 1, "no second request the same day");
});

test("the same or an older release shows nothing", async () => {
  reset();
  const f = fakeFetch(release("v0.3.0"));
  await checkNow(f, T0);
  assert.equal(availableUpdate("0.3.0", f, T0 + 1000), null);
});

test("asks again after a day", async () => {
  reset();
  const f = fakeFetch(release("v0.4.0"));
  await checkNow(f, T0);
  availableUpdate("0.3.0", f, T0 + DAY - 1);
  assert.equal(f.calls.length, 1);
  availableUpdate("0.3.0", f, T0 + DAY);
  await checkNow(f, T0 + DAY);
  assert.equal(f.calls.length, 2);
});

test("offline or a bad answer stays quiet and is not retried the same day", async () => {
  reset();
  const offline = fakeFetch(new Error("getaddrinfo ENOTFOUND"));
  await checkNow(offline, T0);
  assert.equal(availableUpdate("0.3.0", offline, T0 + 1000), null);
  assert.equal(offline.calls.length, 1);
  assert.ok(JSON.parse(getState("release_check")!).checked_at);

  reset();
  for (const body of [{ tag_name: "latest", html_url: "https://github.com/x" }, { tag_name: "v9.0.0", html_url: "javascript:alert(1)" }]) {
    const f = fakeFetch(body);
    await checkNow(f, T0);
    assert.equal(availableUpdate("0.3.0", f, T0 + 1000), null);
  }
  const limited = fakeFetch({}, false);
  await checkNow(limited, T0);
  assert.equal(availableUpdate("0.3.0", limited, T0 + 1000), null);
});

test('"updateCheck": false turns it off: no request, nothing shown', () => {
  reset();
  fs.writeFileSync(cfg, JSON.stringify({ ...JSON.parse(fs.readFileSync(cfg, "utf8")), updateCheck: false }));
  reloadConfig();
  const f = fakeFetch(release("v9.0.0"));
  assert.equal(availableUpdate("0.3.0", f, T0), null);
  assert.equal(f.calls.length, 0);
});
