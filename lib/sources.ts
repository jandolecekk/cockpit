// The outside sources /sync and /backfill read through whatever tools the user has connected in
// Claude: a calendar, meeting notes and chat. The cockpit names capabilities, not products; the
// optional `sources` block in cockpit.config.json says which tool to prefer, or switches one off.
import { getConfig } from "./config.ts";

export const SOURCE_KEYS = ["calendar", "meetings", "chat"] as const;
export type SourceKey = (typeof SOURCE_KEYS)[number];

/**
 * A free-text hint (the tool's or MCP server's name, as the user would say it), `false` to never
 * read this source, or nothing: use whatever fitting tool the session has.
 */
export type SourceSetting = string | false | undefined;
export type SourcesConfig = Partial<Record<SourceKey, string | false>>;

export const SOURCE_FEEDS: Record<SourceKey, string> = {
  calendar: "today's meetings in the day strip, with their attendees",
  meetings: "meeting notes on the timeline, tasks from action items, people",
  chat: "messages that need an answer, promises, important threads",
};

/**
 * Read-only tools of connectors the headless runners (scripts/run_sync.sh, run_backfill.sh) allow
 * without any configuration, per source. Only a convenience for common setups: any other tool is
 * added with "syncTools" in the config, and none of these has to be connected.
 */
export const KNOWN_TOOLS: Record<SourceKey, string[]> = {
  calendar: ["mcp__claude_ai_Google_Calendar__list_events"],
  meetings: [
    "mcp__claude_ai_Meetings__list_meetings",
    "mcp__claude_ai_Meetings__get_meeting",
    "mcp__claude_ai_Meetings__get_meeting_action_items",
    "mcp__claude_ai_Fyxer__search_meetings",
    "mcp__claude_ai_Fyxer__get_meeting",
  ],
  chat: ["mcp__claude_ai_Slack__slack_search_public_and_private", "mcp__claude_ai_Slack__slack_read_thread"],
};

/** What /backfill reads: history has no calendar, and chat is left to /sync. */
export const BACKFILL_SOURCES: SourceKey[] = ["meetings"];

/** The setting of each source, cleaned: a trimmed hint, false, or undefined (automatic). */
export function sourceSettings(sources: unknown = getConfig().sources): Record<SourceKey, SourceSetting> {
  const raw = sources && typeof sources === "object" ? (sources as Record<string, unknown>) : {};
  const out = {} as Record<SourceKey, SourceSetting>;
  for (const key of SOURCE_KEYS) {
    const v = raw[key];
    out[key] = v === false ? false : typeof v === "string" && v.trim() ? v.trim() : undefined;
  }
  return out;
}

/** One line per source for `npm run doctor` and the setup summary. */
export function describeSources(sources?: unknown): string[] {
  const s = sourceSettings(sources);
  return SOURCE_KEYS.map((key) => `${key}: ${s[key] === false ? "off" : s[key] ? `"${s[key]}"` : "any connected tool"}`);
}

/**
 * The connector tools a headless run may call: the known tools of every source that is not
 * switched off, then the user's own "syncTools". Without duplicates, in a stable order.
 */
export function headlessTools(opts: { sources?: unknown; syncTools?: unknown; only?: SourceKey[] } = {}): string[] {
  const cfg = opts.sources === undefined || opts.syncTools === undefined ? getConfig() : null;
  const settings = sourceSettings(opts.sources === undefined ? cfg!.sources : opts.sources);
  const extra = opts.syncTools === undefined ? cfg!.syncTools : opts.syncTools;
  const tools = (opts.only ?? [...SOURCE_KEYS]).filter((key) => settings[key] !== false).flatMap((key) => KNOWN_TOOLS[key]);
  // One name per line on the runner's side: drop anything that is not a single line of text.
  const safe = (Array.isArray(extra) ? extra : [])
    .filter((t): t is string => typeof t === "string")
    .map((t) => t.trim())
    .filter((t) => t && !/[\r\n]/.test(t));
  return [...new Set([...tools, ...safe])];
}
