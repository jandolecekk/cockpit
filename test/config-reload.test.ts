// lib/config.ts: the cache re-reads the file when it changes, and a file that is there but broken never resets the config.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { REPO, tempCockpit } from "./helpers.ts";

const home = tempCockpit({ userName: "Alex", language: "cs", exclude: ["Secret Garden"], allowedHosts: ["cockpit.test"] });
const { getConfig, reloadConfig, CONFIG_DEFAULTS } = await import("../lib/config.ts");

const good = fs.readFileSync(home.cfg, "utf8");
const logged: string[] = [];
const realError = console.error;
const quiet = <T>(fn: () => T): T => {
  console.error = (...a: unknown[]) => void logged.push(a.join(" "));
  try {
    return fn();
  } finally {
    console.error = realError;
  }
};
/** Force a look at the file now, as a long-running process does once a second. */
const reread = () => quiet(() => (reloadConfig(), getConfig()));

test("a file that stops parsing keeps the last good config, and says so once", () => {
  assert.deepEqual(getConfig().exclude, ["Secret Garden"]);
  for (const broken of [good.slice(0, -1) + ",}", "", "[1]", "null"]) {
    logged.length = 0;
    fs.writeFileSync(home.cfg, broken);
    const cfg = reread();
    assert.deepEqual(cfg.exclude, ["Secret Garden"], JSON.stringify(broken));
    assert.equal(cfg.language, "cs");
    assert.deepEqual(cfg.allowedHosts, ["cockpit.test"]);
    for (let i = 0; i < 5; i++) reread();
    assert.equal(logged.length, 1, "one line per distinct failure, not per call");
    assert.match(logged[0], /cockpit\.config\.json/);
    assert.match(logged[0], /last good/);
  }
});

test("a file that cannot be read keeps the last good config too", { skip: process.platform === "win32" || process.getuid?.() === 0 }, () => {
  fs.writeFileSync(home.cfg, good);
  reread();
  fs.chmodSync(home.cfg, 0o000);
  try {
    assert.deepEqual(reread().exclude, ["Secret Garden"]);
  } finally {
    fs.chmodSync(home.cfg, 0o644);
  }
});

test("once the file is fixed it is read again", () => {
  fs.writeFileSync(home.cfg, JSON.stringify({ ...JSON.parse(good), userName: "Sam", exclude: ["Secret Garden", "side-hustle"] }));
  const cfg = reread();
  assert.equal(cfg.userName, "Sam");
  assert.deepEqual(cfg.exclude, ["Secret Garden", "side-hustle"]);
});

test("a file that is gone means the defaults", () => {
  fs.rmSync(home.cfg);
  const cfg = reread();
  assert.equal(cfg.userName, CONFIG_DEFAULTS.userName);
  assert.deepEqual(cfg.exclude, []);
  fs.writeFileSync(home.cfg, good);
  assert.equal(reread().userName, "Alex");
});

test("a first read that fails: the Settings page's backup stands in, so exclude stays closed", () => {
  const dir = path.join(home.dir, "first");
  fs.mkdirSync(dir);
  const file = path.join(dir, "cockpit.config.json");
  fs.writeFileSync(file, '{ "userName": "Robin", ');
  fs.writeFileSync(file + ".bak", JSON.stringify({ userName: "Robin", exclude: ["Secret Garden"], language: "cs" }));
  process.env.COCKPIT_CONFIG = file;
  try {
    logged.length = 0;
    const cfg = quiet(() => getConfig());
    assert.deepEqual(cfg.exclude, ["Secret Garden"]);
    assert.equal(cfg.language, "cs");
    assert.equal(logged.length, 1);
    assert.match(logged[0], /\.bak/);

    // The backup goes too: what was read from it stays the last good config of this process.
    fs.rmSync(file + ".bak");
    fs.writeFileSync(file, '{ "userName": ');
    assert.deepEqual(quiet(() => (reloadConfig(), getConfig())).exclude, ["Secret Garden"]);
  } finally {
    process.env.COCKPIT_CONFIG = home.cfg;
  }
});

test("a first read that fails with no backup: defaults, and stderr says exclude is not applied", () => {
  const dir = path.join(home.dir, "bare");
  fs.mkdirSync(dir);
  const file = path.join(dir, "cockpit.config.json");
  fs.writeFileSync(file, "{ nope");
  const r = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", 'const { getConfig } = await import("./lib/config.ts"); getConfig(); getConfig(); console.log(JSON.stringify(getConfig().exclude));'], {
    cwd: REPO,
    encoding: "utf8",
    env: { ...process.env, COCKPIT_CONFIG: file },
  });
  assert.equal(r.stdout.trim(), "[]");
  assert.equal(r.stderr.trim().split("\n").length, 1, r.stderr);
  assert.match(r.stderr, /exclude/);
});

test("notify --enable / --disable change one key, atomically, and leave a broken file alone", () => {
  const dir = path.join(home.dir, "notify");
  fs.mkdirSync(dir);
  const file = path.join(dir, "cockpit.config.json");
  const before = { userName: "Alex", notifications: { url: "http://cockpit.test:3333", morningAt: "07:45" }, guard: { block: ["tidewater"] }, madeUp: [1, 2] };
  fs.writeFileSync(file, JSON.stringify(before));
  const run = (flag: string) => spawnSync(process.execPath, ["--no-warnings", path.join(REPO, "scripts/notify.ts"), flag], { cwd: REPO, encoding: "utf8", env: { ...process.env, COCKPIT_CONFIG: file } });
  const read = () => JSON.parse(fs.readFileSync(file, "utf8"));

  assert.equal(run("--enable").status, 0);
  assert.deepEqual(read(), { ...before, notifications: { ...before.notifications, enabled: true } });
  assert.deepEqual(fs.readdirSync(dir).sort(), ["cockpit.config.json", "cockpit.config.json.bak"]);
  assert.equal(run("--disable").status, 0);
  assert.deepEqual(read(), { ...before, notifications: { ...before.notifications, enabled: false } });

  fs.writeFileSync(file, "{ broken");
  const r = run("--enable");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /not valid JSON|cannot be read/);
  assert.equal(fs.readFileSync(file, "utf8"), "{ broken");
});
