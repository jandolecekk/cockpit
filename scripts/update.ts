// Updates this cockpit to the latest version on GitHub: pulls main, installs dependencies if they
// changed, rebuilds and restarts the always-on app, shows what is new and runs the doctor.
// Your data (data/, cockpit.config.json) is never touched.
//   npm run update              (--no-app: leave the always-on app alone)
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const REPO = path.resolve(import.meta.dirname, "..");
const run = (cmd: string, args: string[], show = false) =>
  spawnSync(cmd, args, { cwd: REPO, encoding: "utf8", stdio: show ? "inherit" : "pipe" });
const git = (...args: string[]) => run("git", args).stdout?.trim() ?? "";
const stop = (msg: string, fix?: string) => {
  console.log(`\n  ✗ ${msg}${fix ? `\n      → ${fix}` : ""}\n`);
  process.exit(1);
};
const version = () => JSON.parse(fs.readFileSync(path.join(REPO, "package.json"), "utf8")).version as string;

console.log("\ncockpit update\n");

if (run("git", ["rev-parse", "--git-dir"]).status !== 0) stop("this folder is not a git clone", "clone https://github.com/jandolecekk/cockpit.git and run npm run setup");
const branch = git("branch", "--show-current");
if (branch !== "main") stop(`you are on the branch "${branch}"`, "git switch main, then npm run update (your branch stays as it is)");
if (git("status", "--porcelain", "--untracked-files=no")) stop("you have uncommitted changes in tracked files", "commit or stash them first (git stash), then npm run update");

const before = git("rev-parse", "HEAD");
const oldVersion = version();
console.log("  pulling main from GitHub…");
const pull = run("git", ["pull", "--ff-only", "origin", "main"]);
if (pull.status !== 0) stop(`git pull failed: ${(pull.stderr || pull.stdout).trim().split("\n").pop()}`, "your main has commits that are not on GitHub; ask for help or open an issue");
const after = git("rev-parse", "HEAD");

if (before === after) {
  console.log(`  ✓ already up to date (version ${oldVersion})\n`);
  process.exit(0);
}

const changed = git("diff", "--name-only", before, after).split("\n").filter(Boolean);
console.log(`  ✓ ${oldVersion === version() ? `version ${version()}` : `version ${oldVersion} → ${version()}`}, ${changed.length} files changed`);

// What is new: one line per merged pull request (or commit, for direct commits).
console.log("\n  What's new:");
for (const line of git("log", "--first-parent", "--format=%s%x1f%b%x1e", `${before}..${after}`).split("\x1e")) {
  const [subject, body = ""] = line.trim().split("\x1f");
  if (!subject) continue;
  const pr = subject.match(/^Merge pull request (#\d+)/);
  console.log(`    - ${pr ? `${body.trim().split("\n")[0] || subject} (${pr[1]})` : subject}`);
}
console.log("    Details: CHANGELOG.md\n");

if (changed.some((f) => f === "package.json" || f === "package-lock.json")) {
  console.log("  installing dependencies…");
  if (run("npm", ["install", "--no-audit", "--no-fund"], true).status !== 0) stop("npm install failed", "run npm install and read its error");
}

const agent = !process.argv.includes("--no-app") && process.platform === "darwin" && process.getuid
  ? spawnSync("launchctl", ["print", `gui/${process.getuid()}/local.cockpit.app`], { stdio: "ignore" }).status === 0
  : false;
if (agent) {
  console.log("  rebuilding and restarting the app…");
  if (run("npm", ["run", "app:update"], true).status !== 0) stop("the rebuild failed", "see the error above, then npm run app:update");
} else {
  console.log("  app not restarted (not installed here, or --no-app): npm run app:update or npm run build && npm start serves the new version");
}

if (changed.some((f) => f.startsWith("mcp/") || f.startsWith("lib/"))) {
  console.log("\n  ! Restart your open Claude Code sessions: they keep the old cockpit MCP server until then.");
}

run(process.execPath, ["--no-warnings", path.join(REPO, "scripts", "doctor.ts")], true);
