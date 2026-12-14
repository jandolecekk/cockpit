import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_AGENT_COMMAND, DEFAULT_AGENT_NAME } from "./agent.ts";
import { workdayOf, type Workday } from "./day-load.ts";

export type CockpitConfig = {
  userName: string;
  /** The user's own e-mail addresses, so calendar events that list them do not count the user as an attendee (meeting prep). */
  userEmails?: string[];
  projectsRoot: string;
  exclude: string[];
  timezone: string;
  language: string;
  /**
   * Which tool /sync and /backfill read each outside source with (lib/sources.ts): a free-text hint
   * such as the tool's or MCP server's name, or false to never read that source. A source left out
   * uses whatever fitting tool the session has.
   */
  sources?: { calendar?: string | false; meetings?: string | false; chat?: string | false };
  /** Extra tools the headless /sync and /backfill runs may use: the tool names of any connector they do not know. */
  syncTools: string[];
  /** Daily database backups to keep in data/backups (0 turns them off). */
  backups: number;
  /** Git guard: extra terms to block, and matched texts to let through (scripts/guard.ts). */
  guard?: { block?: string[]; allow?: string[] };
  /** macOS notifications (scripts/notify.ts, run by a launchd agent). Off unless enabled. */
  notifications?: Partial<NotifyConfig>;
  /** Once a day, ask GitHub whether a newer release exists and say so in the sidebar (lib/release-check.ts). Default on. */
  updateCheck?: boolean;
  /** From this time (HH:MM) Today offers "Close the day" (lib/day-close.ts). Default "16:00"; null never offers it. */
  closeDayFrom?: string | null;
  /**
   * The working day, HH:MM in the configured timezone: Today's day load counts free time between
   * these (lib/day-load.ts). Default 09:00–17:00, also when a value is unusable (doctor says so).
   */
  workday?: { start?: string; end?: string };
  /** Host names the app answers besides localhost, 127.0.0.1 and [::1] (proxy.ts, lib/host-check.ts). */
  allowedHosts?: string[];
  /**
   * The coding agent "Work on it" opens on a task. command: what to run in the project's folder,
   * with {prompt} where the task's prompt goes (default "claude {prompt}"); name: how the button calls it.
   */
  agent?: { command?: string; name?: string };
  /**
   * Phone access over the home network (lib/phone.ts, lib/phone-gateway.ts). Off unless enabled on
   * the Settings page; port: where the gateway listens (default 3336), set in the file only.
   */
  phone?: { enabled?: boolean; port?: number };
};

/** Times are HH:MM in the configured timezone; null turns that notification off. */
export type NotifyConfig = {
  enabled: boolean;
  /** Tasks Claude added (and closed), batched; after a /sync one "sync done" summary. */
  newTasks: boolean;
  /** Morning summary: due today and overdue, new to triage, meetings; follow-ups due. */
  morningAt: string | null;
  /** Claude's tasks that became due today after the morning summary. */
  dueChanges: boolean;
  /** What is still due today. */
  afternoonAt: string | null;
  /** Working days: warn when the morning /sync has not run by then. */
  syncCheckAt: string | null;
  /** Fridays: the week in numbers, opens the weekly review. */
  weeklyReviewAt: string | null;
  /** Evening nudge to close the day, skipped once the day is closed. Off (null) by default. */
  closeDayAt: string | null;
  /** Nothing is shown between these times ([from, to]); held notifications come after. */
  quietHours: [string, string] | null;
  /** Scheduled summaries on Saturday and Sunday too. */
  weekends: boolean;
  /** Where a click opens the cockpit. */
  url: string;
};

export const NOTIFY_DEFAULTS: NotifyConfig = {
  enabled: false,
  newTasks: true,
  morningAt: "08:30",
  dueChanges: true,
  afternoonAt: "16:00",
  syncCheckAt: "10:00",
  weeklyReviewAt: "15:00",
  closeDayAt: null,
  quietHours: ["20:00", "07:00"],
  weekends: false,
  url: "http://localhost:3333",
};

export function notifyConfig(): NotifyConfig {
  return { ...NOTIFY_DEFAULTS, ...(getConfig().notifications ?? {}) };
}

/** The agent settings with their defaults filled in (lib/agent.ts). */
export function agentConfig(): { command: string; name: string } {
  const a = getConfig().agent ?? {};
  const text = (v: unknown, fallback: string) => (typeof v === "string" && v.trim() ? v.trim() : fallback);
  return { command: text(a.command, DEFAULT_AGENT_COMMAND), name: text(a.name, DEFAULT_AGENT_NAME) };
}

/** The working day with its defaults filled in (lib/day-load.ts). */
export function workdayConfig(): Workday {
  return workdayOf(getConfig().workday);
}

export const CONFIG_DEFAULTS: CockpitConfig = {
  userName: "there",
  language: "en",
  projectsRoot: "~/projects",
  exclude: [],
  syncTools: [],
  backups: 14,
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
};

/** Repo root. The MCP server and scripts set COCKPIT_HOME; Next.js runs with cwd = repo root. */
export function cockpitHome(): string {
  return process.env.COCKPIT_HOME || process.cwd();
}

export function expandHome(p: string): string {
  return p.startsWith("~") ? path.join(os.homedir(), p.slice(1)) : p;
}

/** Where the config file is: COCKPIT_CONFIG, else cockpit.config.json in the repo root. The one place that knows. */
export function configPath(): string {
  return process.env.COCKPIT_CONFIG || path.join(cockpitHome(), "cockpit.config.json");
}

/** How often a long-running process looks at the config file's modification time. */
const CONFIG_RECHECK_MS = 1000;

type Cached = { config: CockpitConfig; file: string; stamp: string; checkedAt: number; /** The stamp of the broken file already reported. */ reported?: string };
/**
 * One cache per process, not per copy of this module: Next.js bundles the pages, the server
 * actions and proxy.ts separately, and a save must be seen by all of them at once.
 */
const store = globalThis as typeof globalThis & { __cockpitConfig?: Cached | null };

/** Modification time and size of the file, "" when it is not there. */
function fileStamp(file: string): string {
  try {
    const s = fs.statSync(/* turbopackIgnore: true */ file);
    return `${s.mtimeMs}:${s.size}`;
  } catch {
    return "";
  }
}

type FileRead = { state: "ok"; json: Partial<CockpitConfig> } | { state: "missing" } | { state: "broken"; why: string };

/** A config file's JSON object. "broken": it is there, but cannot be read or is not a JSON object. */
function readConfig(file: string): FileRead {
  let text: string;
  try {
    text = fs.readFileSync(/* turbopackIgnore: true */ file, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return code === "ENOENT" ? { state: "missing" } : { state: "broken", why: `cannot be read (${code ?? "error"})` };
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return { state: "ok", json: parsed as Partial<CockpitConfig> };
    return { state: "broken", why: "is not a JSON object" };
  } catch {
    return { state: "broken", why: text.trim() ? "is not valid JSON" : "is empty" };
  }
}

/**
 * Read cockpit.config.json again on the next getConfig() (after this process wrote it, or on a
 * long-running process's own schedule). The config read last stays as the fallback for a file
 * that turns out broken.
 */
export function reloadConfig() {
  const cached = store.__cockpitConfig;
  if (cached) {
    cached.checkedAt = 0;
    cached.stamp = "reload";
  }
}

/**
 * The config with its defaults. Cached, and read again when the file changed on disk (looked at
 * once a second at most), so the app, the MCP servers and the notifier pick up a change made on
 * the Settings page or by hand without a restart.
 *
 * Defaults apply only where there is no file. A file that is there but broken (a hand edit in
 * progress, a half-written file) never resets a running process: it keeps the last good config,
 * so `exclude`, `allowedHosts`, the language and the timezone stay as they were, and says so on
 * stderr once per broken version of the file. When the very first read is of a broken file there
 * is no last good config: the backup the Settings page keeps (cockpit.config.json.bak, the content
 * before the last save) stands in, so the exclude list stays closed; without one the defaults are
 * used and the stderr line says that the exclude list is not applied.
 */
export function getConfig(): CockpitConfig {
  const file = configPath();
  const now = Date.now();
  const cached = store.__cockpitConfig?.file === file ? store.__cockpitConfig : null;
  if (cached) {
    if (now - cached.checkedAt < CONFIG_RECHECK_MS) return cached.config;
    cached.checkedAt = now;
    if (fileStamp(file) === cached.stamp) return cached.config;
  }
  const stamp = fileStamp(file);
  const read = readConfig(file);
  if (read.state !== "broken") {
    const config = { ...CONFIG_DEFAULTS, ...(read.state === "ok" ? read.json : {}) };
    store.__cockpitConfig = { config, file, stamp, checkedAt: now };
    return config;
  }
  const where = `cockpit: ${path.basename(file)} ${read.why}`;
  if (cached) {
    if (cached.reported !== stamp) console.error(`${where}; keeping the last good config until it is fixed`);
    cached.stamp = cached.reported = stamp;
    return cached.config;
  }
  const backup = readConfig(`${file}.bak`);
  if (backup.state === "ok") console.error(`${where}; using its backup (${path.basename(file)}.bak) until it is fixed`);
  else console.error(`${where}; using the defaults until it is fixed: the "exclude" list and "allowedHosts" are NOT applied`);
  const config = { ...CONFIG_DEFAULTS, ...(backup.state === "ok" ? backup.json : {}) };
  store.__cockpitConfig = { config, file, stamp, checkedAt: now, reported: stamp };
  return config;
}

/** YYYY-MM-DD in the configured timezone. */
export function localDate(d: Date = new Date()): string {
  return d.toLocaleDateString("sv-SE", { timeZone: getConfig().timezone });
}

/** HH:MM (24 h) in the configured timezone. */
export function localHm(d: Date = new Date()): string {
  return d.toLocaleTimeString("en-GB", { timeZone: getConfig().timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/** HH:MM in the configured timezone. */
export function localTime(d: Date | string): string {
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleTimeString("cs-CZ", {
    timeZone: getConfig().timezone,
    hour: "2-digit",
    minute: "2-digit",
  });
}
