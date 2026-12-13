// Shows the macOS notifications that are due (lib/notify.ts says which) and records them, so each shows once.
// A launchd agent keeps it running with --watch (npm run notify:install). By hand:
//   npm run notify                  show what is due now (needs "notifications": {"enabled": true})
//   npm run notify -- --watch       check every 30 seconds until stopped (what the agent runs)
//   npm run notify -- --dry-run     print what is due, show and record nothing
//   npm run notify -- --test        one test notification
//   npm run notify -- --samples     one example of every kind
//   npm run notify -- --enable | --disable   turn them on or off in cockpit.config.json
// Delivery: the Cockpit Notifier helper app (cockpit icon, a click opens the cockpit), built by
// notify:install when Xcode Command Line Tools are there; otherwise osascript (no icon, no click).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const REPO = path.resolve(import.meta.dirname, "..");
process.env.COCKPIT_HOME ||= REPO;
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);

const { notifyConfig, configPath, reloadConfig } = await import("../lib/config.ts");

if (flag("enable") || flag("disable")) {
  // The Settings page's writer: only this key changes, the write is atomic (never a half-written
  // or empty file for a running process to read), and a file that is not valid JSON is left alone.
  const { saveSettings } = await import("../lib/settings.ts");
  const file = configPath();
  const r = saveSettings({ set: { "notifications.enabled": flag("enable") }, unset: [] }, file);
  if (!r.ok) {
    const why = { badFile: "is not valid JSON; fix it by hand first", readOnly: "is read-only", writeFailed: "could not be written" }[r.error];
    console.error(`${path.basename(file)} ${why}. Nothing changed.`);
    process.exit(1);
  }
  console.log(`notifications ${flag("enable") ? "on" : "off"} in ${path.basename(file)}`);
  process.exit(0);
}

const { planNotifications, commitPlan, sampleNotes } = await import("../lib/notify.ts");
type Note = import("../lib/notify.ts").Note;

const cfg = notifyConfig();
/** How often --watch checks the database. With SETTLE_MS (1 min) a burst shows 1–1.5 min after its last task. */
const WATCH_MS = 30_000;
const HELPER = path.join(os.homedir(), "Applications", "Cockpit Notifier.app", "Contents", "MacOS", "cockpit-notifier");

/** The browser the Dock launcher (scripts/app/dock.sh) opens the cockpit in, so a click opens the same window style. */
function dockBrowser(): string {
  try {
    const launcher = fs.readFileSync(path.join(os.homedir(), "Applications", "Cockpit.app", "Contents", "MacOS", "Cockpit"), "utf8");
    return launcher.match(/open -na "([^"]+)"/)?.[1] ?? "";
  } catch {
    return "";
  }
}

/** timeoutMs: how long the helper may take; the first one waits for the user to answer macOS's permission question. */
function deliver(note: Note, timeoutMs = 20_000): boolean {
  const url = notifyConfig().url.replace(/\/$/, "") + note.path;
  if (fs.existsSync(HELPER)) {
    const argv = ["--title", note.title, "--body", note.body, "--url", url, "--group", note.kind];
    if (note.subtitle) argv.push("--subtitle", note.subtitle);
    const browser = dockBrowser();
    if (browser) argv.push("--browser", browser);
    const r = spawnSync(HELPER, argv, { encoding: "utf8", timeout: timeoutMs });
    if (r.status === 0) return true;
    console.error(`helper failed (${r.status}): ${(r.stderr || r.error?.message || "").trim()}; falling back to osascript`);
  }
  // Fallback: no icon of its own, a click does nothing. Values go in as arguments, never into the script.
  const r = spawnSync(
    "osascript",
    [
      "-e",
      "on run argv",
      "-e",
      "display notification (item 3 of argv) with title (item 1 of argv) subtitle (item 2 of argv)",
      "-e",
      "end run",
      note.title,
      note.subtitle ?? "",
      note.body,
    ],
    { encoding: "utf8", timeout: 20_000 },
  );
  if (r.status !== 0) console.error(`osascript failed: ${r.stderr.trim()}`);
  return r.status === 0;
}

const print = (n: Note) => console.log(`[${n.kind}] ${n.title}${n.subtitle ? ` — ${n.subtitle}` : ""}\n${n.body.replace(/^/gm, "    ")}\n    → ${n.path}`);

if (process.platform !== "darwin" && !flag("dry-run")) {
  console.log("notifications are macOS only; --dry-run shows what would be sent");
  process.exit(0);
}

if (flag("test")) {
  // Time to answer macOS's "allow notifications?" question, which the first notification brings up.
  const ok = deliver({ kind: "tasks", title: "Cockpit", subtitle: "Test", body: "Notifications work.", path: "/" }, 120_000);
  process.exit(ok ? 0 : 1);
}

if (flag("samples")) {
  for (const n of sampleNotes()) {
    if (flag("dry-run")) print(n);
    else deliver(n);
  }
  process.exit(0);
}

/** Show what is due now and record it. Returns how many notifications could not be shown. */
function runOnce(): number {
  const plan = planNotifications(new Date(), notifyConfig());
  let failed = 0;
  for (const n of plan.notes) {
    if (deliver(n)) console.log(`${new Date().toISOString()} ${n.kind}: ${n.title}`);
    else failed++;
  }
  // Record even when delivery failed: a broken notifier must not replay the same notifications on every check.
  commitPlan(plan);
  return failed;
}

if (flag("dry-run")) {
  const plan = planNotifications();
  plan.notes.length ? plan.notes.forEach(print) : console.log("nothing to notify now");
  process.exit(0);
}

if (flag("watch")) {
  // The launchd agent: one long-running process, so checks never depend on launchd's interval timer.
  // The config is read again on every check, so changes apply without a restart.
  console.log(`${new Date().toISOString()} watching every ${WATCH_MS / 1000} s`);
  for (;;) {
    try {
      reloadConfig();
      if (notifyConfig().enabled) runOnce();
    } catch (e) {
      console.error(`${new Date().toISOString()} check failed: ${(e as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, WATCH_MS));
  }
}

if (!cfg.enabled) process.exit(0);
process.exit(runOnce() ? 1 : 0);
