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

/** Built-in Claude Code tools a user may add to "syncTools"; everything else there must be an MCP tool or server name. */
export const BUILTIN_SYNC_TOOLS = ["Read", "Glob", "Grep", "WebFetch", "WebSearch", "ToolSearch"];
const MCP_TOOL = /^mcp__[\w-]+(__[\w-]+)?$/;

/** The setting of each source, cleaned: a trimmed hint, false, or undefined (automatic). "off", "false", "none" and "no" written as text mean off. */
export function sourceSettings(sources: unknown = getConfig().sources): Record<SourceKey, SourceSetting> {
  const raw = sources && typeof sources === "object" ? (sources as Record<string, unknown>) : {};
  const out = {} as Record<SourceKey, SourceSetting>;
  for (const key of SOURCE_KEYS) {
    const v = raw[key];
    const text = typeof v === "string" ? v.trim() : "";
    out[key] = v === false || /^(off|false|none|no)$/i.test(text) ? false : text || undefined;
  }
  return out;
}

/** One line per source for `npm run doctor` and the setup summary. */
export function describeSources(sources?: unknown): string[] {
  const s = sourceSettings(sources);
  return SOURCE_KEYS.map((key) => `${key}: ${s[key] === false ? "off" : s[key] ? `"${s[key]}"` : "any connected tool"}`);
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Does a tool's name carry the hint ("Google Calendar" is in "mcp__claude_ai_Google_Calendar__list_events")? */
export function hintMatchesTool(hint: string, tool: string): boolean {
  const h = squash(hint);
  return !!h && squash(tool).includes(h);
}

/** "syncTools" split into the names a headless run may be given and the entries it refuses. */
export function checkSyncTools(syncTools: unknown = getConfig().syncTools): { tools: string[]; rejected: string[] } {
  const tools: string[] = [];
  const rejected: string[] = [];
  for (const raw of Array.isArray(syncTools) ? syncTools : []) {
    const t = typeof raw === "string" ? raw.trim() : "";
    if (!t) {
      if (typeof raw !== "string") rejected.push(String(raw));
      continue;
    }
    // A name goes on the runner's command line: only MCP tool or server names and a few built-in tools, never anything that reads as a flag.
    if (!t.startsWith("-") && (MCP_TOOL.test(t) || BUILTIN_SYNC_TOOLS.includes(t))) tools.push(t);
    else rejected.push(t);
  }
  return { tools: [...new Set(tools)], rejected };
}

/**
 * The connector tools a headless run may call. Per source that is not switched off: with no hint,
 * its known tools; with a hint, only the known tools whose name carries the hint (a hint that
 * names another product leaves the defaults out). Then the user's own "syncTools". Without
 * duplicates, in a stable order.
 */
export function headlessTools(opts: { sources?: unknown; syncTools?: unknown; only?: SourceKey[] } = {}): string[] {
  const cfg = opts.sources === undefined || opts.syncTools === undefined ? getConfig() : null;
  const settings = sourceSettings(opts.sources === undefined ? cfg!.sources : opts.sources);
  const known = (opts.only ?? [...SOURCE_KEYS]).flatMap((key) => {
    const s = settings[key];
    if (s === false) return [];
    return s ? KNOWN_TOOLS[key].filter((tool) => hintMatchesTool(s, tool)) : KNOWN_TOOLS[key];
  });
  return [...new Set([...known, ...checkSyncTools(opts.syncTools === undefined ? cfg!.syncTools : opts.syncTools).tools])];
}

/**
 * Sources whose hint no tool on the headless allow list carries: a headless /sync would be denied
 * that source until the tool's names are added to "syncTools".
 */
export function unservedHints(opts: { sources?: unknown; syncTools?: unknown } = {}): { source: SourceKey; hint: string }[] {
  const settings = sourceSettings(opts.sources === undefined ? getConfig().sources : opts.sources);
  const allowed = headlessTools(opts);
  return SOURCE_KEYS.flatMap((source) => {
    const hint = settings[source];
    return hint && !allowed.some((tool) => hintMatchesTool(hint, tool)) ? [{ source, hint }] : [];
  });
}
