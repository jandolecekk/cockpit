// Read-only digest of the user's local work since the last sync, for the /sync skill.
//   node scripts/collect.ts [--since ISO] [--until ISO] [--json]
// --until is for backfills: CLAUDE.md status sections are skipped then (they only show the current state).
// Sources: Claude Code transcripts (~/.claude/projects/*/*.jsonl), git commits and
// CLAUDE.md status sections in the projects root. Nothing is written anywhere.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { execFileSync } from "node:child_process";

process.env.COCKPIT_HOME ||= path.resolve(import.meta.dirname, "..");
const { getConfig, expandHome, localTime, localDate } = await import("../lib/config.ts");
const { getLastSync } = await import("../lib/db.ts");

const cfg = getConfig();
const HOME = os.homedir();
const ROOT = expandHome(cfg.projectsRoot);
const TRANSCRIPTS = path.join(HOME, ".claude", "projects");
const MAX_PROMPTS = 25;
const PROMPT_CHARS = 300;
const REPLY_CHARS = 700;

const args = process.argv.slice(2);
const argVal = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const asJson = args.includes("--json");
const since = new Date(
  argVal("--since") || getLastSync()?.window_end || new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
);
const untilArg = argVal("--until");
const until = untilArg ? new Date(untilArg) : new Date();

type Session = {
  id: string;
  title: string | null;
  project: string;
  cwd: string;
  start: string;
  end: string;
  prompts: { ts: string; text: string }[];
  replies: string[];
};

const clip = (s: string, n: number) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? one.slice(0, n - 1) + "…" : one;
};

// macOS folders are case-insensitive, so exclusions match case-insensitively.
const excluded = (slug: string) => cfg.exclude.some((x) => x.toLowerCase() === slug.toLowerCase());

function projectOf(cwd: string): string {
  if (cwd.startsWith(ROOT + path.sep)) return cwd.slice(ROOT.length + 1).split(path.sep)[0];
  if (cwd === HOME) return "home";
  if (cwd.includes("scratch-workspaces")) return "scratch";
  return path.basename(cwd);
}

/** Text the user actually typed, or null for tool results, meta and system lines. */
function promptText(m: any): string | null {
  if (m.isMeta || m.isSidechain) return null;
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

async function readSession(file: string): Promise<Session | null> {
  const s: Session = { id: path.basename(file, ".jsonl"), title: null, project: "", cwd: "", start: "", end: "", prompts: [], replies: [] };
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  let firstPromptSeen = false;
  for await (const line of rl) {
    if (!line) continue;
    let m: any;
    try {
      m = JSON.parse(line);
    } catch {
      continue; // format changes between versions: skip what we don't understand
    }
    if (m.type === "custom-title" && m.customTitle) s.title = m.customTitle;
    // Cockpit's own /sync and /backfill runs are not the user's work, whatever window we read.
    if (!firstPromptSeen && m.type === "user") {
      const t0 = promptText(m);
      if (t0) {
        firstPromptSeen = true;
        if (/^\/(sync|backfill)\b/.test(t0)) return null;
      }
    }
    if (!m.timestamp) continue;
    const ts = new Date(m.timestamp);
    if (ts < since || ts > until) continue;
    if (m.cwd && !s.cwd) s.cwd = m.cwd;
    if (m.type === "user") {
      const t = promptText(m);
      if (t) {
        s.prompts.push({ ts: m.timestamp, text: clip(t, PROMPT_CHARS) });
        s.start ||= m.timestamp;
        s.end = m.timestamp;
      }
    } else if (m.type === "assistant" && !m.isSidechain && Array.isArray(m.message?.content)) {
      const text = m.message.content.filter((x: any) => x?.type === "text").map((x: any) => x.text).join("\n").trim();
      if (text) {
        s.replies.push(clip(text, REPLY_CHARS));
        if (s.replies.length > 3) s.replies.shift();
        s.end = m.timestamp;
      }
    }
  }
  if (!s.prompts.length || !s.cwd) return null;
  s.project = projectOf(s.cwd);
  if (s.prompts.length > MAX_PROMPTS) s.prompts = [...s.prompts.slice(0, 5), ...s.prompts.slice(-(MAX_PROMPTS - 5))];
  return s;
}

async function sessions(): Promise<Session[]> {
  const out: Session[] = [];
  if (!fs.existsSync(TRANSCRIPTS)) return out;
  for (const dir of fs.readdirSync(TRANSCRIPTS)) {
    const full = path.join(TRANSCRIPTS, dir);
    if (!fs.statSync(full).isDirectory()) continue;
    for (const f of fs.readdirSync(full)) {
      if (!f.endsWith(".jsonl")) continue;
      const file = path.join(full, f);
      if (fs.statSync(file).mtime < since) continue;
      const s = await readSession(file);
      if (s && !excluded(s.project)) out.push(s);
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

function projectDirs(): { slug: string; dir: string }[] {
  if (!fs.existsSync(ROOT)) return [];
  return fs
    .readdirSync(ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith(".") && !excluded(d.name))
    .map((d) => ({ slug: d.name, dir: path.join(ROOT, d.name) }));
}

function commits(dir: string): string[] {
  if (!fs.existsSync(path.join(dir, ".git"))) return [];
  try {
    // Only the user's own commits (teammates' fetched branches are not the user's work).
    let author = "";
    try {
      author = execFileSync("git", ["-C", dir, "config", "user.email"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      // no identity configured: keep all commits
    }
    const out = execFileSync(
      "git",
      [
        "-C", dir, "log", "--all", `--since=${since.toISOString()}`, `--until=${until.toISOString()}`,
        ...(author ? [`--author=${author}`] : []),
        "--pretty=%ad  %s", "--date=format:%a %d.%m. %H:%M",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
    return out ? out.split("\n") : [];
  } catch {
    return [];
  }
}

function claudeMdStatus(dir: string): string | null {
  const file = path.join(dir, "CLAUDE.md");
  if (untilArg || !fs.existsSync(file) || fs.statSync(file).mtime < since) return null;
  const text = fs.readFileSync(file, "utf8");
  const m = text.match(/\n## Status[^\n]*\n([\s\S]*?)(\n## |\s*$)/);
  const body = m ? m[1] : text.split("\n").slice(-20).join("\n");
  return body.trim().slice(-2500);
}

const sess = await sessions();
const byProject = new Map<string, { sessions: Session[]; commits: string[]; status: string | null; folder: string | null }>();
const bucket = (slug: string) => {
  if (!byProject.has(slug)) byProject.set(slug, { sessions: [], commits: [], status: null, folder: null });
  return byProject.get(slug)!;
};
for (const s of sess) bucket(s.project).sessions.push(s);
for (const { slug, dir } of projectDirs()) {
  const c = commits(dir);
  const st = claudeMdStatus(dir);
  if (c.length || st || byProject.has(slug)) {
    const b = bucket(slug);
    b.commits = c;
    b.status = st;
    b.folder = dir;
  }
}

if (asJson) {
  console.log(JSON.stringify({ window: { since: since.toISOString(), until: until.toISOString() }, projects: Object.fromEntries(byProject) }, null, 2));
} else {
  const lines: string[] = [];
  const multiDay = until.getTime() - since.getTime() > 26 * 3600 * 1000;
  lines.push(`WINDOW: ${since.toISOString()} -> ${until.toISOString()}`);
  lines.push(`PROJECTS WITH ACTIVITY: ${[...byProject.keys()].join(", ") || "none"}`);
  for (const [slug, b] of byProject) {
    lines.push("", `## ${slug}${b.folder ? `  (${b.folder.replace(HOME, "~")})` : ""}`);
    for (const s of b.sessions) {
      lines.push(
        "",
        `### Session ${s.title ? `"${s.title}" ` : ""}[${s.id}] ${multiDay ? localDate(new Date(s.start)) + " " : ""}${localTime(s.start)}–${localTime(s.end)}, ${s.prompts.length} prompts${s.project === "scratch" || s.project === "home" ? `, cwd ${s.cwd.replace(HOME, "~")}` : ""}`,
      );
      lines.push("Prompts:");
      for (const p of s.prompts) lines.push(`- ${multiDay ? localDate(new Date(p.ts)).slice(5) + " " : ""}${localTime(p.ts)} ${p.text}`);
      if (s.replies.length) {
        lines.push("Last replies from Claude:");
        for (const r of s.replies) lines.push(`> ${r}`);
      }
    }
    if (b.commits.length) {
      lines.push("", "### Git commits");
      for (const c of b.commits) lines.push(`- ${c}`);
    }
    if (b.status) lines.push("", "### CLAUDE.md status (file changed in window)", b.status);
  }
  console.log(lines.join("\n"));
}
