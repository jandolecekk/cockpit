import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type CockpitConfig = {
  userName: string;
  projectsRoot: string;
  exclude: string[];
  timezone: string;
  language: string;
  /** Extra tools the headless /sync and /backfill runs may use (e.g. another meeting connector). */
  syncTools: string[];
  /** Daily database backups to keep in data/backups (0 turns them off). */
  backups: number;
  /** Git guard: extra terms to block, and matched texts to let through (scripts/guard.ts). */
  guard?: { block?: string[]; allow?: string[] };
};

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

/** HH:MM in the configured timezone. */
export function localTime(d: Date | string): string {
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleTimeString("cs-CZ", {
    timeZone: getConfig().timezone,
    hour: "2-digit",
    minute: "2-digit",
  });
}
