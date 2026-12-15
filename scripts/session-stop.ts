// Stop hook: after every Claude Code turn, remember where the session ended (Claude's last reply)
// and the state of its git folder (branch, uncommitted files, unpushed commits), so cockpit knows
// "where I left off" right away instead of at the next morning sync. No model call, one row per session.
// It also stores the session's work blocks for the time view (lib/worktime-store.ts).
// Input (stdin JSON): session_id, cwd, transcript_path, last_assistant_message.
// Skips folders in the config's `exclude` and cockpit's own /sync and /backfill runs. Never fails a session.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

process.env.COCKPIT_HOME ||= path.resolve(import.meta.dirname, "..");

/** Transcripts above this size are read by `npm run worktime` (in /sync) instead of after every turn. */
const TRANSCRIPT_MAX_BYTES = 30 * 1024 * 1024;

type Input = { session_id?: string; cwd?: string; transcript_path?: string; last_assistant_message?: string };

function git(cwd: string, args: string[]): string | null {
  const r = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"] });
  return r.status === 0 ? r.stdout.trim() : null;
}

async function main() {
  let input: Input = {};
  try {
    input = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  } catch {
    return;
  }
  if (!input.session_id || !input.cwd) return;

  const { getConfig, expandHome } = await import("../lib/config.ts");
  const { projectOf, firstPrompt, isCockpitRun } = await import("../lib/sessions.ts");
  const { taskIdOfPrompt } = await import("../lib/agent.ts");
  const cfg = getConfig();
  const project = projectOf(input.cwd, expandHome(cfg.projectsRoot), os.homedir());
  if (cfg.exclude.some((x) => x.toLowerCase() === project.toLowerCase())) return;
  const first = input.transcript_path ? firstPrompt(input.transcript_path) : null;
  if (first && isCockpitRun(first)) return;

  const inRepo = git(input.cwd, ["rev-parse", "--is-inside-work-tree"]) === "true";
  const branch = inRepo ? git(input.cwd, ["branch", "--show-current"]) || null : null;
  const dirty = inRepo ? (git(input.cwd, ["status", "--porcelain"]) ?? "").split("\n").filter(Boolean).length : null;
  const ahead = inRepo ? git(input.cwd, ["rev-list", "--count", "@{u}..HEAD"]) : null; // null: no upstream

  const { recordSessionTurn } = await import("../lib/db.ts");
  recordSessionTurn({
    id: input.session_id,
    project,
    cwd: input.cwd,
    branch,
    dirty_files: dirty,
    unpushed: ahead === null ? null : Number(ahead),
    last_message: input.last_assistant_message ?? null,
    // "Work on it" opens the session with "This is cockpit task #N": link the session to that task.
    task_id: taskIdOfPrompt(first),
  });

  // Where the time went: this session's work blocks, from the whole transcript (lib/worktime.ts).
  // Very long transcripts are left to `npm run worktime` in /sync, so a turn never waits on them.
  const size = input.transcript_path ? (fs.statSync(input.transcript_path, { throwIfNoEntry: false })?.size ?? Infinity) : Infinity;
  if (input.transcript_path && size < TRANSCRIPT_MAX_BYTES) {
    const { recordTranscript } = await import("../lib/worktime-read.ts");
    await recordTranscript(input.transcript_path);
  }
}

main().catch(() => {}).finally(() => process.exit(0));
