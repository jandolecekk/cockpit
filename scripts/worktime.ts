// Reads Claude Code transcripts into the cockpit's time view (the work_blocks table).
//   npm run worktime                  transcripts changed since the last sync (or the last 2 days)
//   npm run worktime -- --days 60     the last 60 days, e.g. right after installing
// Safe to rerun: each session's blocks are replaced, never added twice. The Stop hook does the same
// for the current session after every turn; /sync runs this for everything else.
import path from "node:path";

process.env.COCKPIT_HOME ||= path.resolve(import.meta.dirname, "..");
const { getLastSync } = await import("../lib/db.ts");
const { recordTranscripts, transcriptsDir } = await import("../lib/worktime-read.ts");

const args = process.argv.slice(2);
const daysArg = args.indexOf("--days");
const days = daysArg >= 0 ? Number(args[daysArg + 1]) : NaN;
if (daysArg >= 0 && !(days > 0)) {
  console.error("--days needs a positive number, e.g. --days 60");
  process.exit(1);
}
const lastStart = getLastSync()?.window_start;
const since = days > 0
  ? new Date(Date.now() - days * 864e5)
  : new Date(Math.min(Date.now() - 2 * 864e5, lastStart ? Date.parse(lastStart) : Infinity));

const results = await recordTranscripts(since);
const stored = results.filter((r) => "blocks" in r);
const blocks = stored.reduce((n, r) => n + ("blocks" in r ? r.blocks : 0), 0);
const skipped = results.length - stored.length;
console.log(
  `worktime: ${stored.length} session(s), ${blocks} work block(s) since ${since.toISOString().slice(0, 16)}Z` +
    (skipped ? `, ${skipped} skipped (empty, excluded or cockpit's own runs)` : "") +
    ` from ${transcriptsDir().replace(process.env.HOME || "\u0000", "~")}`,
);
