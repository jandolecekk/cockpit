// Guided setup: config, projects, Claude Code MCP server, SessionStart and Stop hooks, the always-on app,
// the git guard that keeps personal data out of commits and macOS notifications.
//   npm run setup                 asks before every step
//   npm run setup -- --yes        accepts the defaults (still never overwrites an existing config)
// Flags: --name <n> --lang en|cs --root <dir> --exclude <folder,folder> --emails <you@example.com,…> --calendar <tool|off> --meetings <tool|off> --chat <tool|off> --no-seed --no-mcp --no-hook --no-app --no-guard --no-notify --protect-main
// Every step is safe to re-run: it skips what is already in place.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
import { spawnSync } from "node:child_process";

const REPO = path.resolve(import.meta.dirname, "..");
process.env.COCKPIT_HOME ||= REPO;
const HOME = os.homedir();
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const YES = flag("yes") || flag("y");

const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const ok = (s: string) => console.log(`  \x1b[32m✓\x1b[0m ${s}`);
const skip = (s: string) => console.log(`  ${dim("–")} ${dim(s)}`);
const warn = (s: string) => console.log(`  \x1b[33m!\x1b[0m ${s}`);
const tilde = (p: string) => (p.startsWith(HOME) ? "~" + p.slice(HOME.length) : p);

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
async function ask(question: string, def: string): Promise<string> {
  if (YES) return def;
  const a = (await rl.question(`  ${question} ${dim(`[${def}]`)} `)).trim();
  return a || def;
}
async function confirm(question: string, def = true): Promise<boolean> {
  if (YES) return def;
  const a = (await rl.question(`  ${question} ${dim(def ? "[Y/n]" : "[y/N]")} `)).trim().toLowerCase();
  return a ? a.startsWith("y") : def;
}
function run(cmd: string, argv: string[], opts: { cwd?: string; quiet?: boolean } = {}) {
  const r = spawnSync(cmd, argv, { cwd: opts.cwd ?? REPO, encoding: "utf8", stdio: opts.quiet ? "pipe" : "inherit" });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
}
function which(bin: string): string | null {
  const r = spawnSync("sh", ["-c", `command -v ${bin}`], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

console.log(`\n${bold("cockpit setup")}  ${dim(tilde(REPO))}\n`);

// ---------- 0. requirements ----------
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  console.log(`  Node ${process.versions.node} is too old: cockpit needs 22.18+ (built-in node:sqlite and .ts files).`);
  process.exit(1);
}
ok(`Node ${process.versions.node}`);
if (!fs.existsSync(path.join(REPO, "node_modules", "next"))) {
  console.log("  Installing dependencies (npm install)...");
  if (!run("npm", ["install", "--no-audit", "--no-fund"]).ok) process.exit(1);
}
ok("dependencies installed");
const claudeBin = which("claude") ?? (fs.existsSync(path.join(HOME, ".local/bin/claude")) ? path.join(HOME, ".local/bin/claude") : null);
if (claudeBin) ok(`Claude Code: ${tilde(claudeBin)}`);
else warn("Claude Code not found on PATH. Install it from https://claude.com/claude-code, then re-run setup for the MCP step.");

// ---------- 1. config ----------
console.log(`\n${bold("1. Config")}  ${dim("cockpit.config.json, git-ignored")}`);
const configFile = path.join(REPO, "cockpit.config.json");
if (fs.existsSync(configFile)) {
  skip("cockpit.config.json already exists, keeping it");
} else {
  const guessName = (os.userInfo().username.split(/[._-]/)[0] || "there").replace(/^./, (c) => c.toUpperCase());
  const guessRoot = ["~/projects", "~/code", "~/dev", "~/src", "~/Projects", "~/Developer"].find((p) =>
    fs.existsSync(p.replace("~", HOME)),
  );
  const userName = opt("name") ?? (await ask("Your first name (for the greeting):", guessName));
  const language = opt("lang") ?? (await ask("Language, en or cs:", "en"));
  console.log(dim("    One folder per project in this root; Claude Code sessions there are mapped to projects."));
  const projectsRoot = opt("root") ?? (await ask("Projects root:", guessRoot ?? "~/projects"));
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // Sources: which tool /sync reads the calendar, meeting notes and chat with. A name is a hint,
  // "off" switches the source off, nothing = whatever fitting tool is connected in Claude.
  const sources: Record<string, string | false> = {};
  for (const key of ["calendar", "meetings", "chat"]) {
    const v = opt(key)?.trim();
    if (v) sources[key] = /^(off|false|none|no)$/i.test(v) ? false : v;
  }
  // The user's own addresses: calendar events that list them do not count the user as an attendee.
  const userEmails = (opt("emails") ?? "").split(",").map((x) => x.trim()).filter((x) => x.includes("@"));
  const config = { userName, userEmails, language: language === "cs" ? "cs" : "en", projectsRoot, exclude: (opt("exclude") ?? "").split(",").map((x) => x.trim()).filter(Boolean), timezone, sources, syncTools: [] as string[] };
  fs.writeFileSync(configFile, JSON.stringify(config, null, 2) + "\n");
  ok(`written (timezone ${timezone}; add folders to "exclude" to keep them out)`);
}

// ---------- 2. projects ----------
console.log(`\n${bold("2. Projects")}  ${dim("one project per folder in the projects root")}`);
const { getConfig, expandHome } = await import("../lib/config.ts");
const root = expandHome(getConfig().projectsRoot);
if (flag("no-seed")) skip("skipped (--no-seed)");
else if (!fs.existsSync(root)) warn(`${tilde(root)} does not exist yet; create it or change projectsRoot, then run npm run seed`);
else if (await confirm(`Create a project for each folder in ${tilde(root)}?`)) {
  run(process.execPath, ["--no-warnings", "scripts/seed.ts"]);
} else skip("skipped; run npm run seed later");

// ---------- 3. MCP server ----------
console.log(`\n${bold("3. Claude Code MCP server")}  ${dim("lets any Claude Code session read and change the cockpit")}`);
const serverPath = path.join(REPO, "mcp", "server.ts");
const userMcp = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(HOME, ".claude.json"), "utf8")).mcpServers?.cockpit;
  } catch {
    return undefined;
  }
})();
if (flag("no-mcp")) skip("skipped (--no-mcp)");
else if (!claudeBin) skip("skipped: Claude Code not installed");
else if (userMcp) {
  const same = JSON.stringify(userMcp).includes(serverPath);
  (same ? skip : warn)(
    same ? "already registered for your user" : `a user-scope "cockpit" server already points elsewhere; remove it with: claude mcp remove --scope user cockpit`,
  );
} else if (await confirm("Register the cockpit MCP server for your user (claude mcp add --scope user)?")) {
  const r = run(claudeBin, ["mcp", "add", "--scope", "user", "cockpit", "--", process.execPath, "--no-warnings", serverPath], { quiet: true });
  r.ok ? ok("registered: try \"what's on today?\" in any Claude Code session") : warn(`claude mcp add failed: ${r.out}`);
} else skip("skipped; inside this folder .mcp.json still provides it");

// ---------- 4. Claude Code hooks ----------
console.log(`\n${bold("4. Claude Code hooks")}  ${dim("each session starts with the project's status; when Claude stops, where you left off is saved")}`);
const settingsFile = path.join(HOME, ".claude", "settings.json");
let settings: any = {};
let settingsOk = true;
if (fs.existsSync(settingsFile)) {
  try {
    settings = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
  } catch {
    settingsOk = false;
  }
}
// SessionStart: the project's status in every new session. Stop (async, never slows a turn): the session's end.
const wanted = [
  { event: "SessionStart", file: "session-start.sh", entry: { type: "command", command: path.join(REPO, "scripts", "hooks", "session-start.sh"), timeout: 10 } },
  { event: "Stop", file: "session-stop.sh", entry: { type: "command", command: path.join(REPO, "scripts", "hooks", "session-stop.sh"), async: true, timeout: 30 } },
];
const missing = wanted.filter((h) => !JSON.stringify(settings.hooks?.[h.event] ?? []).includes(h.file));
if (flag("no-hook")) skip("skipped (--no-hook)");
else if (!settingsOk) warn(`${tilde(settingsFile)} is not valid JSON; add the hooks by hand (see README)`);
else if (!missing.length) skip("already in ~/.claude/settings.json");
else if (await confirm(`Add ${missing.map((h) => h.event).join(" and ")} to ${tilde(settingsFile)}? (a backup is kept next to it)`)) {
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  if (fs.existsSync(settingsFile)) fs.copyFileSync(settingsFile, `${settingsFile}.bak-cockpit`);
  settings.hooks ??= {};
  for (const h of missing) {
    settings.hooks[h.event] ??= [];
    settings.hooks[h.event].push({ hooks: [h.entry] });
  }
  fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2) + "\n");
  ok(`added ${missing.map((h) => h.event).join(" and ")}${fs.existsSync(`${settingsFile}.bak-cockpit`) ? ` (backup: ${tilde(settingsFile)}.bak-cockpit)` : ""}`);
} else skip("skipped");

// ---------- 5. always-on app ----------
console.log(`\n${bold("5. Always-on app")}  ${dim("http://localhost:3333, starts at login, local only")}`);
if (flag("no-app")) skip("skipped (--no-app)");
else if (process.platform !== "darwin") skip("the launchd app is macOS only; run npm run build && npm start (or npm run dev)");
else if (await confirm("Build and install it as a launchd agent? (takes a minute)")) {
  run("npm", ["run", "app:install"]);
} else skip("skipped; npm run dev serves it on http://localhost:3334");

// ---------- 6. git guard ----------
console.log(`\n${bold("6. Git guard")}  ${dim("blocks commits and pushes with names, home paths, e-mails or secrets")}`);
const gitDir = run("git", ["rev-parse", "--git-dir"], { quiet: true });
const hooksPath = run("git", ["config", "--get", "core.hooksPath"], { quiet: true }).out;
if (flag("no-guard")) skip("skipped (--no-guard)");
else if (!gitDir.ok) skip("not a git checkout");
else if (hooksPath === "scripts/git-hooks") skip("already enabled (core.hooksPath = scripts/git-hooks)");
else if (hooksPath) warn(`core.hooksPath is already "${hooksPath}"; set it to scripts/git-hooks by hand if you want the guard`);
else if (await confirm("Enable it for this clone (git config core.hooksPath scripts/git-hooks)?")) {
  run("git", ["config", "core.hooksPath", "scripts/git-hooks"], { quiet: true });
  ok("enabled: pre-commit, commit-msg and pre-push now run scripts/guard.ts");
} else skip("skipped; enable later with: git config core.hooksPath scripts/git-hooks");
// With the guard on, a commit that cannot check names must not go through: without a database
// the guard knows no names. An explicit choice (true or false) is kept.
if (gitDir.ok && !flag("no-guard") && run("git", ["config", "--get", "core.hooksPath"], { quiet: true }).out === "scripts/git-hooks") {
  if (run("git", ["config", "--get", "cockpit.requireDatabase"], { quiet: true }).out) skip("cockpit.requireDatabase is already set, keeping it");
  else {
    (await import("../lib/db.ts")).getDb(); // creates the database when no step above did
    run("git", ["config", "cockpit.requireDatabase", "true"], { quiet: true });
    ok("commits and pushes are refused when the guard finds no cockpit database (undo: git config --unset cockpit.requireDatabase)");
  }
}
const protectedBranches = run("git", ["config", "--get-all", "cockpit.protectedBranch"], { quiet: true }).out;
if (gitDir.ok && !flag("no-guard")) {
  if (protectedBranches.split("\n").includes("main")) skip("direct pushes to main are already blocked");
  else if (flag("protect-main") || (!YES && (await confirm("Also block direct pushes to main (work on branches, open pull requests)?", false)))) {
    run("git", ["config", "--add", "cockpit.protectedBranch", "main"], { quiet: true });
    ok("direct pushes to main blocked (undo: git config --unset-all cockpit.protectedBranch)");
  }
}

// ---------- 7. notifications ----------
console.log(`\n${bold("7. Notifications")}  ${dim("macOS: new tasks from Claude, the morning summary, follow-ups, a missed sync")}`);
const notifyOn = (() => {
  try {
    return JSON.parse(fs.readFileSync(configFile, "utf8")).notifications?.enabled === true;
  } catch {
    return false;
  }
})();
if (flag("no-notify")) skip("skipped (--no-notify)");
else if (process.platform !== "darwin") skip("notifications are macOS only");
else if (notifyOn && fs.existsSync(path.join(HOME, "Library", "LaunchAgents", "local.cockpit.notify.plist"))) skip("already on");
else if (await confirm("Turn them on? (a launchd agent checks every 30 seconds; macOS asks once to allow Cockpit)")) {
  run("npm", ["run", "notify:install"]);
} else skip("skipped; turn on later with npm run notify:install");

rl.close();

// ---------- next steps ----------
console.log(`
${bold("Done.")} Next:
  1. Open ${bold("http://localhost:3333")} (or ${bold("npm run dev")} → :3334). ${bold("npm run demo")} shows it with sample data.
  2. Fill it: open Claude Code in ${tilde(REPO)} and run ${bold("/sync")}.
     For history: ${bold("/backfill")} or ${bold("scripts/run_backfill.sh 30")} (last 30 days).
  3. Every morning: in the Claude desktop app, Scheduled → New task, folder ${tilde(REPO)},
     prompt "/sync", weekdays 7:00. Or run ${bold("scripts/run_sync.sh")} from cron/launchd.
  4. Connect your calendar, meeting-notes and chat tools in Claude (Settings → Connectors) so /sync
     can read them. Any tool works; "sources" in cockpit.config.json names the one to use or turns
     a source off (README, Sources).
  Check everything any time with ${bold("npm run doctor")}.
`);
