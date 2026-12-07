// Claude Code sessions as cockpit sees them, shared by the collector and the Stop hook.
import fs from "node:fs";
import path from "node:path";

/** The project a working folder belongs to: the first folder under the projects root, else its own name. */
export function projectOf(cwd: string, root: string, home: string): string {
  if (cwd.startsWith(root + path.sep)) return cwd.slice(root.length + 1).split(path.sep)[0];
  if (cwd === home) return "home";
  if (cwd.includes("scratch-workspaces")) return "scratch";
  return path.basename(cwd);
}

/** Cockpit's own runs (/sync, /backfill, the scheduled morning sync) are not the user's work. */
export function isCockpitRun(firstPrompt: string): boolean {
  return /^\/(sync|backfill)\b/.test(firstPrompt) || /^Run the cockpit morning sync\b/i.test(firstPrompt);
}

/** Text the user actually typed in a transcript line, or null for tool results, meta and system lines. */
export function promptText(m: any): string | null {
  if (m?.type !== "user" || m.isMeta || m.isSidechain) return null;
  const c = m.message?.content;
  let text = "";
  if (typeof c === "string") text = c;
  else if (Array.isArray(c)) text = c.filter((x: any) => x?.type === "text").map((x: any) => x.text).join("\n");
  text = text.trim();
  if (!text) return null;
  const cmd = text.match(/<command-name>([^<]+)<\/command-name>/);
  if (cmd) {
    const a = text.match(/<command-args>([^<]*)<\/command-args>/);
    return `${cmd[1]} ${a?.[1] ?? ""}`.trim();
  }
  if (text.startsWith("<") || text.startsWith("[Request interrupted")) return null;
  return text;
}

/** The first prompt of a transcript, reading only its beginning (transcripts can be large). */
export function firstPrompt(transcript: string, maxBytes = 256 * 1024): string | null {
  let fd: number | undefined;
  try {
    fd = fs.openSync(transcript, "r");
    const buf = Buffer.alloc(maxBytes);
    const len = fs.readSync(fd, buf, 0, maxBytes, 0);
    for (const line of buf.subarray(0, len).toString("utf8").split("\n")) {
      try {
        const t = promptText(JSON.parse(line));
        if (t) return t;
      } catch {
        // a partial last line or a format we don't know
      }
    }
  } catch {
    // no transcript
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return null;
}
