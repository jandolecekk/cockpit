// Checks that the cockpit is set up and running, and that the git guard is on. Read-only.
//   npm run doctor
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const REPO = path.resolve(import.meta.dirname, "..");
process.env.COCKPIT_HOME ||= REPO;
const HOME = os.homedir();
const tilde = (p: string) => (p.startsWith(HOME) ? "~" + p.slice(HOME.length) : p);
let problems = 0;
const pass = (s: string) => console.log(`  \x1b[32m✓\x1b[0m ${s}`);
const fail = (s: string, fix: string) => {
  problems++;
  console.log(`  \x1b[31m✗\x1b[0m ${s}\n      \x1b[2m→ ${fix}\x1b[0m`);
};
const note = (s: string, fix: string) => console.log(`  \x1b[33m!\x1b[0m ${s}\n      \x1b[2m→ ${fix}\x1b[0m`);

console.log("\ncockpit doctor\n");

const [major, minor] = process.versions.node.split(".").map(Number);
major > 22 || (major === 22 && minor >= 18)
  ? pass(`Node ${process.versions.node}`)
  : fail(`Node ${process.versions.node}`, "install Node 22.18 or newer");

fs.existsSync(path.join(REPO, "node_modules", "next")) ? pass("dependencies installed") : fail("dependencies missing", "npm install");

const configFile = path.join(REPO, "cockpit.config.json");
const { getConfig, expandHome, localDate } = await import("../lib/config.ts");
const { missedWorkdays } = await import("../lib/dates.ts");
const cfg = getConfig();
fs.existsSync(configFile) ? pass(`config: ${cfg.userName}, ${cfg.language}, ${cfg.timezone}`) : fail("no cockpit.config.json", "npm run setup");
const root = expandHome(cfg.projectsRoot);
fs.existsSync(root) ? pass(`projects root ${tilde(root)}`) : fail(`projects root ${tilde(root)} does not exist`, "create it or change projectsRoot in cockpit.config.json");

// Sources: what /sync reads the calendar, meeting notes and chat with (lib/sources.ts). Whether a
// tool is connected is known only inside a Claude session, so this shows the settings and checks their shape.
{
  const { describeSources, SOURCE_KEYS, headlessTools, checkSyncTools, unservedHints } = await import("../lib/sources.ts");
  const raw: unknown = cfg.sources;
  const bad =
    raw === undefined
      ? []
      : !raw || typeof raw !== "object" || Array.isArray(raw)
        ? ["sources"]
        : Object.entries(raw as Record<string, unknown>)
            .filter(([k, v]) => !(SOURCE_KEYS as readonly string[]).includes(k) || !(v === false || typeof v === "string"))
            .map(([k]) => `sources.${k}`);
  if (bad.length) note(`config: ${bad.join(", ")} not understood and ignored`, 'use "sources": { "calendar": "<tool name>" | false, "meetings": …, "chat": … } (README, Sources)');
  if (!Array.isArray(cfg.syncTools)) note('config: "syncTools" is not a list and is ignored', 'use "syncTools": ["mcp__<server>__<tool>", …]');
  const refused = checkSyncTools().rejected;
  if (refused.length) note(`config: "syncTools" entries ignored: ${refused.join(", ")}`, 'only MCP names ("mcp__<server>" or "mcp__<server>__<tool>") and built-in read tools are accepted');
  pass(`sources: ${describeSources().join(", ")}`);
  for (const { source, hint } of unservedHints())
    note(
      `sources.${source} "${hint}": no tool a headless sync may call carries that name, so scripts/run_sync.sh cannot read it`,
      `add the tool's read-only names to "syncTools", e.g. "mcp__<server>__<tool>" (a sync run inside the Claude app is not affected)`,
    );
  if (cfg.userEmails !== undefined && !(Array.isArray(cfg.userEmails) && cfg.userEmails.every((e: unknown) => typeof e === "string" && e.includes("@"))))
    note('config: "userEmails" is not a list of addresses and is ignored', 'use "userEmails": ["you@example.com"]');
  else if (!cfg.userEmails?.length) note("no \"userEmails\" in the config", "optional: list your own addresses so meeting prep never takes you for an attendee");

  const own = checkSyncTools().tools.length;
  pass(`headless sync may call ${headlessTools().length} connector tool(s)${own ? `, ${own} of them from "syncTools"` : ""}`);
}

const db = await import("../lib/db.ts");
if (fs.existsSync(db.dbPath())) {
  const projects = db.listProjects().length;
  const open = db.listTasks().length;
  pass(`database ${tilde(db.dbPath())}: ${projects} projects, ${open} open tasks`);
  const last = db.getLastSync();
  if (!last) note("no sync yet", "open Claude Code in this folder and run /sync");
  else {
    const lastDay = localDate(new Date(last.window_end));
    const missed = missedWorkdays(lastDay, localDate());
    missed
      ? note(
          `last sync ${lastDay}: ${missed} working day(s) missed`,
          "the morning task runs only while the Claude app is open and the Mac awake; catch up with scripts/run_sync.sh",
        )
      : pass(`last sync ${lastDay === localDate() ? "today" : lastDay}`);
  }
  const backups = db.listBackups();
  if (!(cfg.backups > 0)) note("backups are off", 'set "backups" in cockpit.config.json (e.g. 14)');
  else if (!backups.length) note("no backup yet", "every /sync saves one; npm run backup saves one now");
  else {
    const age = Math.floor((Date.parse(localDate()) - Date.parse(backups[0].date)) / 864e5);
    age > 3
      ? note(`last backup ${age} days old`, "every /sync saves one; npm run backup saves one now")
      : pass(`backups: ${backups.length}, newest ${backups[0].date} (${tilde(path.dirname(backups[0].file))})`);
  }
} else fail("no database yet", "npm run setup (or npm run seed)");

const claude = spawnSync("sh", ["-c", "command -v claude"], { encoding: "utf8" }).stdout.trim();
claude ? pass(`Claude Code ${tilde(claude)}`) : fail("Claude Code not on PATH", "install it from https://claude.com/claude-code");

let userMcp: any;
try {
  userMcp = JSON.parse(fs.readFileSync(path.join(HOME, ".claude.json"), "utf8")).mcpServers?.cockpit;
} catch {}
const serverPath = path.join(REPO, "mcp", "server.ts");
if (!userMcp) note("MCP server only inside this folder (.mcp.json)", "npm run setup, step 3, to use it from every session");
else if (!JSON.stringify(userMcp).includes(serverPath)) fail("user MCP server \"cockpit\" points to another folder", "claude mcp remove --scope user cockpit, then npm run setup");
else pass("MCP server registered for your user");

let settings: any = {};
try {
  settings = JSON.parse(fs.readFileSync(path.join(HOME, ".claude", "settings.json"), "utf8"));
} catch {}
for (const [event, file, what] of [
  ["SessionStart", "session-start.sh", "each session starts with the project's status"],
  ["Stop", "session-stop.sh", "where you left off is saved when Claude stops"],
] as const) {
  const hooks = JSON.stringify(settings.hooks?.[event] ?? []);
  if (!hooks.includes(file)) note(`${event} hook not installed (${what})`, "npm run setup, step 4");
  else if (!hooks.includes(path.join(REPO, "scripts"))) fail(`${event} hook points to another folder`, "fix the path in ~/.claude/settings.json");
  else pass(`${event} hook installed`);
}

try {
  const res = await fetch("http://127.0.0.1:3333/", { signal: AbortSignal.timeout(3000) });
  res.ok ? pass("app answers on http://localhost:3333") : fail(`app on :3333 returned ${res.status}`, "see logs/app.log, then npm run app:update");
} catch {
  note("app is not running on :3333", process.platform === "darwin" ? "npm run app:install (or npm run dev for :3334)" : "npm run build && npm start");
}

if (process.platform === "darwin") {
  const { notifyConfig } = await import("../lib/config.ts");
  const agent = spawnSync("launchctl", ["print", `gui/${process.getuid?.()}/local.cockpit.notify`], { encoding: "utf8" }).status === 0;
  const helper = fs.existsSync(path.join(HOME, "Applications", "Cockpit Notifier.app", "Contents", "MacOS", "cockpit-notifier"));
  if (!notifyConfig().enabled) note("notifications are off", "npm run notify:install");
  else if (!agent) fail("notifications are on, but their launchd agent is not running", "npm run notify:install");
  else if (!helper) note("notifications come through osascript, without the cockpit icon", "xcode-select --install, then npm run notify:install");
  else pass("notifications on (npm run notify -- --test shows one)");
}

const git = (...a: string[]) => spawnSync("git", a, { cwd: REPO, encoding: "utf8" });
if (git("rev-parse", "--git-dir").status === 0) {
  const hooksPath = git("config", "--get", "core.hooksPath").stdout.trim();
  const hooks = ["pre-commit", "commit-msg", "pre-push"].map((h) => path.join(REPO, "scripts", "git-hooks", h));
  if (hooksPath !== "scripts/git-hooks") note("git guard not enabled", "npm run setup, step 6 (or: git config core.hooksPath scripts/git-hooks)");
  else if (!hooks.every((h) => fs.existsSync(h) && fs.statSync(h).mode & 0o111)) fail("git guard hooks are not executable", "chmod +x scripts/git-hooks/*");
  else {
    const email = git("config", "user.email").stdout.trim();
    const branches = git("config", "--get-all", "cockpit.protectedBranch").stdout.trim().split("\n").filter(Boolean);
    pass(`git guard enabled${branches.length ? `, direct pushes blocked to: ${branches.join(", ")}` : ""}`);
    if (!/@users\.noreply\.(github|gitlab)\.com$/i.test(email))
      note("git user.email is not a noreply address, so the guard will block commits", "git config user.email <id>+<user>@users.noreply.github.com");
  }
}

console.log(problems ? `\n${problems} problem(s) found.\n` : "\nAll good.\n");
process.exit(problems ? 1 : 0);
