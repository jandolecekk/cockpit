import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_AGENT_COMMAND, DEFAULT_AGENT_NAME } from "./agent.ts";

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
  /** Host names the app answers besides localhost, 127.0.0.1 and [::1] (proxy.ts, lib/host-check.ts). */
  allowedHosts?: string[];
  /**
   * The coding agent "Work on it" opens on a task. command: what to run in the project's folder,
   * with {prompt} where the task's prompt goes (default "claude {prompt}"); name: how the button calls it.
   */
  agent?: { command?: string; name?: string };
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

const DEFAULTS: CockpitConfig = {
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

let cached: CockpitConfig | null = null;

/** Read cockpit.config.json again on the next getConfig() (long-running processes). */
export function reloadConfig() {
  cached = null;
}

export function getConfig(): CockpitConfig {
  if (cached) return cached;
  const file = process.env.COCKPIT_CONFIG || path.join(cockpitHome(), "cockpit.config.json");
  let fromFile: Partial<CockpitConfig> = {};
  try {
    fromFile = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    // no config yet: defaults
  }
  cached = { ...DEFAULTS, ...fromFile };
  return cached;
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
