// Reads Claude Code transcripts into the work_blocks table, for the time view: the Stop hook after
// every turn (one transcript) and `npm run worktime` (all changed since a date). Scripts only: the
// app reads the stored blocks through lib/worktime-store.ts and never touches the transcripts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expandHome, getConfig } from "./config.ts";
import { replaceWorkBlocks } from "./db.ts";
import { isCockpitRun, projectOf, readPromptTimes } from "./sessions.ts";
import { blocksFromPrompts } from "./worktime.ts";

/** Where Claude Code keeps its transcripts: $CLAUDE_CONFIG_DIR/projects, else ~/.claude/projects. */
export function transcriptsDir(): string {
  const base = process.env.CLAUDE_CONFIG_DIR ? expandHome(process.env.CLAUDE_CONFIG_DIR) : path.join(os.homedir(), ".claude");
  return path.join(base, "projects");
}

export type TranscriptResult =
  | { session: string; project: string; blocks: number }
  | { session: string; skipped: "empty" | "excluded" | "cockpit-run" };

/**
 * Reads one transcript and stores its work blocks under its session id (the file name), replacing
 * the earlier ones. Folders in the config's `exclude` and cockpit's own /sync and /backfill runs
 * are skipped, and so is a session without a typed prompt.
 */
export async function recordTranscript(file: string): Promise<TranscriptResult> {
  const session = path.basename(file, ".jsonl");
  const cfg = getConfig();
  const { cwd, first, times } = await readPromptTimes(file);
  if (!cwd || !times.length) return { session, skipped: "empty" };
  if (first && isCockpitRun(first)) return { session, skipped: "cockpit-run" };
  const project = projectOf(cwd, expandHome(cfg.projectsRoot), os.homedir());
  if (cfg.exclude.some((x) => x.toLowerCase() === project.toLowerCase())) {
    replaceWorkBlocks(session, project, []); // excluded after the fact: drop what was stored
    return { session, skipped: "excluded" };
  }
  const blocks = blocksFromPrompts(times);
  replaceWorkBlocks(session, project, blocks);
  return { session, project, blocks: blocks.length };
}

/** Every transcript changed since `since` (top-level session files; subagents' own files are not the user's prompts). */
export async function recordTranscripts(since: Date, dir = transcriptsDir()): Promise<TranscriptResult[]> {
  const out: TranscriptResult[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const sub of fs.readdirSync(dir)) {
    const full = path.join(dir, sub);
    if (!fs.statSync(full).isDirectory()) continue;
    for (const f of fs.readdirSync(full)) {
      if (!f.endsWith(".jsonl")) continue;
      const file = path.join(full, f);
      if (fs.statSync(file).mtime < since) continue;
      out.push(await recordTranscript(file));
    }
  }
  return out;
}
