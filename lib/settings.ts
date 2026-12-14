// The Settings page: which keys of cockpit.config.json a form may change, the validation of what
// it sends, and the write itself. Server only (fs); the client form gets everything it needs as
// props (settingsView) and imports only types from here.
//
// The file is the user's: saving reads its own JSON (never the merged defaults), changes only the
// keys the form owns and only where the value really differs, and leaves every other key as it is.
// Host names the app answers (allowedHosts), the git guard's own lists (guard.block, guard.allow)
// and notifications.url are security controls or plumbing: they are counted for the page, never
// written from it. One owned key is a privacy control too: `exclude` keeps folders and projects
// out of the cockpit and is also read by the git guard, which blocks those names in commits. It
// stays editable (it is a setting people change), the page says what removing a name does, and
// the form asks before a save that removes one.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_AGENT_COMMAND, DEFAULT_AGENT_NAME, agentTemplateProblem } from "./agent.ts";
import { CONFIG_DEFAULTS, NOTIFY_DEFAULTS, configPath, reloadConfig } from "./config.ts";
import { CLOSE_DAY_FROM, timeSettingProblem } from "./day-close.ts";
import { WORKDAY_DEFAULT, workdayOf, workdayProblem, type Workday } from "./day-load.ts";
import { LANGUAGES, type Language } from "./i18n.ts";
import { BUILTIN_SYNC_TOOLS, SOURCE_KEYS, checkSyncTools, sourceSettings } from "./sources.ts";

/** A time of day ("HH:MM"), or null: switched off. */
type TimeOrOff = string | null;
/** A hint (the tool's name), false: never read, or null: automatic (the key is left out of the file). */
export type SourceValue = string | false | null;

/**
 * Everything the form holds, keyed by the path in the config file. A text that is "" and a list
 * that is empty mean "not set": the key is removed and the default applies.
 */
export type SettingsValues = {
  userName: string;
  userEmails: string[];
  language: Language;
  timezone: string;
  projectsRoot: string;
  exclude: string[];
  closeDayFrom: TimeOrOff;
  /** Start and end, HH:MM, the end after the start (lib/day-load.ts). */
  workday: Workday;
  "notifications.enabled": boolean;
  "notifications.newTasks": boolean;
  "notifications.dueChanges": boolean;
  "notifications.weekends": boolean;
  "notifications.morningAt": TimeOrOff;
  "notifications.afternoonAt": TimeOrOff;
  "notifications.syncCheckAt": TimeOrOff;
  "notifications.weeklyReviewAt": TimeOrOff;
  "notifications.closeDayAt": TimeOrOff;
  "notifications.quietHours": [string, string] | null;
  "sources.calendar": SourceValue;
  "sources.meetings": SourceValue;
  "sources.chat": SourceValue;
  syncTools: string[];
  "agent.command": string;
  "agent.name": string;
  backups: number;
  updateCheck: boolean;
};
export type SettingsField = keyof SettingsValues;

const TEXT_FIELDS = ["userName", "timezone", "projectsRoot", "agent.command", "agent.name"] as const;
const LIST_FIELDS = ["userEmails", "exclude", "syncTools"] as const;
const TIME_FIELDS = [
  "closeDayFrom",
  "notifications.morningAt",
  "notifications.afternoonAt",
  "notifications.syncCheckAt",
  "notifications.weeklyReviewAt",
  "notifications.closeDayAt",
] as const;
const FLAG_FIELDS = ["notifications.enabled", "notifications.newTasks", "notifications.dueChanges", "notifications.weekends", "updateCheck"] as const;
const SOURCE_FIELDS = SOURCE_KEYS.map((k) => `sources.${k}` as const);

/** Every key the form owns, in the order the page shows them (the first invalid one is reported). */
export const SETTINGS_FIELDS: SettingsField[] = [
  "userName",
  "userEmails",
  "language",
  "timezone",
  "projectsRoot",
  "exclude",
  "closeDayFrom",
  "workday",
  "notifications.enabled",
  "notifications.newTasks",
  "notifications.dueChanges",
  "notifications.weekends",
  "notifications.morningAt",
  "notifications.afternoonAt",
  "notifications.syncCheckAt",
  "notifications.weeklyReviewAt",
  "notifications.closeDayAt",
  "notifications.quietHours",
  ...SOURCE_FIELDS,
  "syncTools",
  "agent.command",
  "agent.name",
  "backups",
  "updateCheck",
];

/** Longest accepted values: characters per text, entries per list and characters per entry, days of backups. */
export const SETTINGS_LIMITS = {
  userName: 80,
  timezone: 64,
  projectsRoot: 300,
  "agent.command": 300,
  "agent.name": 40,
  sourceHint: 80,
  listEntries: 100,
  listEntry: 200,
  backupsMax: 365,
} as const;

export type SettingsError =
  | "badInput"
  | "tooLong"
  | "tooMany"
  | "badChars"
  | "badTime"
  | "badWorkday"
  | "badTimezone"
  | "badLanguage"
  | "badEmail"
  | "badTool"
  | "badPath"
  | "badCommand"
  | "badNumber";

/** What a save changes: values to write, and keys to remove (back to the default). */
export type SettingsPatch = { set: Partial<SettingsValues>; unset: SettingsField[] };
export type SettingsParseResult = { ok: true; patch: SettingsPatch } | { ok: false; error: SettingsError; field?: SettingsField };

/**
 * Characters no stored text may hold, because they are not seen or change how the text reads:
 * control characters (line breaks, tabs, escape, the C1 set), the line and paragraph separators,
 * and every format character: the bidirectional controls that show text in another order
 * (U+202A to U+202E, U+2066 to U+2069, U+200E, U+200F, U+061C), zero-width characters, the soft
 * hyphen, the byte-order mark. Letters of any script, accents and emoji are fine.
 */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
export const hasHiddenChars = (text: string) => HIDDEN.test(text);
const OFF_WORD = /^(off|false|none|no)$/i;
const EMAIL = /^[^\s@,;<>"']+@[^\s@,;<>"']+$/;

/** "9:05" → "09:05". Only for values timeSettingProblem accepts. */
const padTime = (hm: string) => hm.padStart(5, "0");
const isTime = (v: unknown): v is string => typeof v === "string" && timeSettingProblem(v) === null;

export function isTimezone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

type Fail = { error: SettingsError };
type Parsed<T> = { value: T } | { unset: true } | Fail;

function parseText(field: (typeof TEXT_FIELDS)[number], v: unknown): Parsed<string> {
  if (typeof v !== "string") return { error: "badInput" };
  const text = v.trim();
  if (HIDDEN.test(text)) return { error: "badChars" };
  if (text.length > SETTINGS_LIMITS[field]) return { error: "tooLong" };
  if (!text) return { unset: true };
  if (field === "timezone" && !isTimezone(text)) return { error: "badTimezone" };
  // A full path or one from the home folder, as a project's folder (lib/project-create.ts).
  if (field === "projectsRoot" && !/^(\/|~\/|~$)/.test(text)) return { error: "badPath" };
  if (field === "agent.command" && (!text.includes("{prompt}") || agentTemplateProblem(text))) return { error: "badCommand" };
  if (field === "projectsRoot") return { value: text.length > 1 ? text.replace(/\/+$/, "") || "/" : text };
  return { value: text };
}

function parseList(field: (typeof LIST_FIELDS)[number], v: unknown): Parsed<string[]> {
  if (!Array.isArray(v)) return { error: "badInput" };
  if (v.length > SETTINGS_LIMITS.listEntries) return { error: "tooMany" };
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of v) {
    if (typeof raw !== "string") return { error: "badInput" };
    const entry = raw.trim();
    if (HIDDEN.test(entry)) return { error: "badChars" };
    if (entry.length > SETTINGS_LIMITS.listEntry) return { error: "tooLong" };
    if (!entry || seen.has(entry.toLowerCase())) continue;
    if (field === "userEmails" && !EMAIL.test(entry)) return { error: "badEmail" };
    // Tool names go on the headless runner's command line: the same rule as lib/sources.ts.
    if (field === "syncTools" && checkSyncTools([entry]).rejected.length) return { error: "badTool" };
    seen.add(entry.toLowerCase());
    out.push(entry);
  }
  return out.length ? { value: out } : { unset: true };
}

function parseTime(v: unknown): Parsed<TimeOrOff> {
  if (v === null) return { value: null };
  return isTime(v) ? { value: padTime(v) } : { error: "badTime" };
}

function parseSource(v: unknown): Parsed<string | false> {
  if (v === null) return { unset: true };
  if (v === false) return { value: false };
  if (typeof v !== "string") return { error: "badInput" };
  const hint = v.trim();
  if (HIDDEN.test(hint)) return { error: "badChars" };
  if (hint.length > SETTINGS_LIMITS.sourceHint) return { error: "tooLong" };
  if (!hint) return { unset: true };
  return { value: OFF_WORD.test(hint) ? false : hint };
}

function parseField(field: SettingsField, v: unknown): Parsed<SettingsValues[SettingsField]> {
  if ((TEXT_FIELDS as readonly string[]).includes(field)) return parseText(field as (typeof TEXT_FIELDS)[number], v);
  if ((LIST_FIELDS as readonly string[]).includes(field)) return parseList(field as (typeof LIST_FIELDS)[number], v);
  if ((TIME_FIELDS as readonly string[]).includes(field)) return parseTime(v);
  if ((FLAG_FIELDS as readonly string[]).includes(field)) return typeof v === "boolean" ? { value: v } : { error: "badInput" };
  if ((SOURCE_FIELDS as readonly string[]).includes(field)) return parseSource(v);
  if (field === "language") return (LANGUAGES as readonly unknown[]).includes(v) ? { value: v as Language } : { error: "badLanguage" };
  if (field === "workday") {
    // Both times, always: a working day is one value, and the end must come after the start.
    if (!v || typeof v !== "object" || Array.isArray(v)) return { error: "badInput" };
    const { start, end } = v as Record<string, unknown>;
    if (!isTime(start) || !isTime(end)) return { error: "badTime" };
    const value = { start: padTime(start), end: padTime(end) };
    return workdayProblem(value) ? { error: "badWorkday" } : { value };
  }
  if (field === "notifications.quietHours") {
    if (v === null) return { value: null };
    return Array.isArray(v) && v.length === 2 && isTime(v[0]) && isTime(v[1]) ? { value: [padTime(v[0]), padTime(v[1])] } : { error: "badTime" };
  }
  // backups: a whole number of days, as a number or as the digits a form field holds.
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,4}$/.test(v.trim()) ? Number(v.trim()) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= SETTINGS_LIMITS.backupsMax ? { value: n } : { error: "badNumber" };
}

/**
 * Check what the form sent, keyed as SettingsValues. Only the keys the form owns are read, and
 * only those that are present, so the form sends just what the user changed; anything else in the
 * input (allowedHosts, guard, notifications.url, made-up keys) is ignored. Text is trimmed, lists
 * lose empty and repeated entries (whatever the case). Nothing is written when any field is invalid.
 */
export function parseSettings(raw: unknown): SettingsParseResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "badInput" };
  const input = raw as Record<string, unknown>;
  const patch: SettingsPatch = { set: {}, unset: [] };
  for (const field of SETTINGS_FIELDS) {
    if (!Object.hasOwn(input, field) || input[field] === undefined) continue;
    const r = parseField(field, input[field]);
    if ("error" in r) return { ok: false, error: r.error, field };
    if ("unset" in r) patch.unset.push(field);
    else (patch.set as Record<string, unknown>)[field] = r.value;
  }
  return { ok: true, patch };
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What a key means when the file does not have it. Only for keys the form always sends a value for. */
function defaultOf(field: SettingsField): unknown {
  if (field === "language") return CONFIG_DEFAULTS.language;
  if (field === "closeDayFrom") return CLOSE_DAY_FROM;
  if (field === "workday") return WORKDAY_DEFAULT;
  if (field === "backups") return CONFIG_DEFAULTS.backups;
  if (field === "updateCheck") return true;
  if (field.startsWith("notifications.")) return NOTIFY_DEFAULTS[field.slice("notifications.".length) as keyof typeof NOTIFY_DEFAULTS];
  return undefined;
}

/**
 * The file's JSON with the patch applied, as a new object, or null when nothing would change.
 * A value the file already has is not rewritten, and a key the file does not have is not added
 * when the new value is its default: absent keys stay absent, and saving twice changes nothing.
 * Key order, unknown keys and the keys of other owners inside "notifications", "sources" and
 * "agent" are kept.
 */
export function applySettings(file: Json, patch: SettingsPatch): Json | null {
  const next = structuredClone(file);
  let changed = false;
  const locate = (field: SettingsField) => {
    const [head, child] = field.split(".");
    return child === undefined ? { parent: next, key: head, head } : { parent: isObject(next[head]) ? (next[head] as Json) : null, key: child, head };
  };
  for (const field of SETTINGS_FIELDS) {
    if (patch.unset.includes(field)) {
      const { parent, key } = locate(field);
      if (parent && Object.hasOwn(parent, key)) {
        delete parent[key];
        changed = true;
      }
      continue;
    }
    if (!Object.hasOwn(patch.set, field)) continue;
    const value = patch.set[field];
    const at = locate(field);
    const current = at.parent && Object.hasOwn(at.parent, at.key) ? at.parent[at.key] : undefined;
    if (current !== undefined ? same(current, value) : same(defaultOf(field), value)) continue;
    // "notifications": true or another non-object in the file cannot hold the key: it becomes an object.
    const parent = at.parent ?? ((next[at.head] = {}) as Json);
    parent[at.key] = value;
    changed = true;
  }
  return changed ? next : null;
}

export type ConfigFile = { state: "missing" } | { state: "bad"; text: string } | { state: "ok"; text: string; json: Json };

/** The config file as it is on disk. "bad": it is there but is not a JSON object, so it is never written over. */
export function readConfigFile(file = configPath()): ConfigFile {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { state: "missing" };
    return { state: "bad", text: "" };
  }
  try {
    const json: unknown = JSON.parse(text);
    return isObject(json) ? { state: "ok", text, json } : { state: "bad", text };
  } catch {
    return { state: "bad", text };
  }
}

/** The one backup kept beside the config: the content before the last save that changed something. */
export const backupPath = (file: string) => `${file}.bak`;

/** The name of the temp file a write goes through: hidden, beside the file, ignored by git and blocked by the guard. */
export const tempName = (base: string) => `.${base}.${process.pid}.${Date.now().toString(36)}.tmp`;

/**
 * Write a whole file so a reader never sees half of it: a temp file in the same folder (a rename
 * is atomic only within one folder's file system), then a rename. The temp file is removed when
 * anything fails.
 */
function writeAtomic(file: string, text: string, mode: number) {
  const tmp = path.join(path.dirname(file), tempName(path.basename(file)));
  try {
    const fd = fs.openSync(tmp, "wx", mode);
    try {
      fs.writeSync(fd, text);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

export type SettingsSaveError = "badFile" | "readOnly" | "writeFailed";
export type SettingsSaveResult = { ok: true; changed: boolean } | { ok: false; error: SettingsSaveError };

/**
 * Write a checked patch to cockpit.config.json. A file that is there but cannot be read as a JSON
 * object is refused and left alone; a missing one is created. When something changes: the previous
 * content goes to cockpit.config.json.bak (one backup, replaced each time), the new content is
 * written atomically as 2-space JSON with a trailing newline, and this process reads it again
 * (other processes notice the new modification time, lib/config.ts). A file its owner made
 * read-only is not replaced. When the config is a link, the file it points to is replaced through
 * a hidden temp file beside it, and the backup stays beside the link, in the cockpit's folder:
 * nothing but the config itself is ever written into the folder the link points to.
 */
export function saveSettings(patch: SettingsPatch, file = configPath()): SettingsSaveResult {
  return writeConfig(file, (json) => applySettings(json, patch));
}

/**
 * Turn phone access on or off (Settings → Phone, app/phone-actions.ts). Writes only
 * "phone.enabled"; other keys under "phone" (the port) stay as they are. Saved the same way as the
 * form: backup, atomic write, nothing written when nothing changes.
 */
export function savePhoneEnabled(on: boolean, file = configPath()): SettingsSaveResult {
  return writeConfig(file, (json) => {
    const phone = isObject(json.phone) ? json.phone : {};
    if ((phone.enabled === true) === on && (on || !Object.hasOwn(phone, "enabled") || phone.enabled === false)) return null;
    const next = structuredClone(json);
    next.phone = { ...phone, enabled: on };
    return next;
  });
}

/** Read the file, let `change` make the new JSON (null: nothing changes), and write it as saveSettings says. */
function writeConfig(file: string, change: (json: Json) => Json | null): SettingsSaveResult {
  const before = readConfigFile(file);
  if (before.state === "bad") return { ok: false, error: "badFile" };
  const next = change(before.state === "ok" ? before.json : {});
  if (!next) return { ok: true, changed: false };
  try {
    // A config that is a link (a dotfiles folder) stays a link: the file it points to is replaced.
    const target = before.state === "ok" ? fs.realpathSync(file) : file;
    // New files are the user's alone: the config holds their name, addresses and folder names.
    const mode = before.state === "ok" ? fs.statSync(target).mode & 0o777 : 0o600;
    // A rename would replace a read-only file all the same: the owner's write bit is the user's "hands off".
    if (!(mode & 0o200)) return { ok: false, error: "readOnly" };
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (before.state === "ok") writeAtomic(backupPath(file), before.text, mode);
    writeAtomic(target, JSON.stringify(next, null, 2) + "\n", mode);
  } catch {
    return { ok: false, error: "writeFailed" };
  } finally {
    reloadConfig();
  }
  return { ok: true, changed: true };
}

const text = (v: unknown) => (typeof v === "string" && !HIDDEN.test(v.trim()) ? v.trim() : "");
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()) : []);
const flag = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
/** null is "off"; a usable time is kept; anything else (absent, misspelled) is what the app falls back to. */
const time = (v: unknown, fallback: TimeOrOff): TimeOrOff => (v === null ? null : isTime(v) ? padTime(v) : fallback);

/** What the form shows for a config file's JSON: its values, with the defaults where a key is absent or unusable. */
export function settingsValues(file: Json): SettingsValues {
  const n = isObject(file.notifications) ? file.notifications : {};
  const agent = isObject(file.agent) ? file.agent : {};
  const sources = sourceSettings(file.sources);
  const quiet = n.quietHours;
  const backups = file.backups;
  return {
    userName: text(file.userName),
    userEmails: list(file.userEmails),
    language: (LANGUAGES as readonly unknown[]).includes(file.language) ? (file.language as Language) : (CONFIG_DEFAULTS.language as Language),
    timezone: text(file.timezone),
    projectsRoot: text(file.projectsRoot),
    exclude: list(file.exclude),
    closeDayFrom: time(file.closeDayFrom, CLOSE_DAY_FROM),
    // An unusable working day shows (and works) as the default, as the app reads it.
    workday: workdayOf(file.workday),
    "notifications.enabled": flag(n.enabled, NOTIFY_DEFAULTS.enabled),
    "notifications.newTasks": flag(n.newTasks, NOTIFY_DEFAULTS.newTasks),
    "notifications.dueChanges": flag(n.dueChanges, NOTIFY_DEFAULTS.dueChanges),
    "notifications.weekends": flag(n.weekends, NOTIFY_DEFAULTS.weekends),
    "notifications.morningAt": time(n.morningAt, NOTIFY_DEFAULTS.morningAt),
    "notifications.afternoonAt": time(n.afternoonAt, NOTIFY_DEFAULTS.afternoonAt),
    "notifications.syncCheckAt": time(n.syncCheckAt, NOTIFY_DEFAULTS.syncCheckAt),
    "notifications.weeklyReviewAt": time(n.weeklyReviewAt, NOTIFY_DEFAULTS.weeklyReviewAt),
    "notifications.closeDayAt": time(n.closeDayAt, NOTIFY_DEFAULTS.closeDayAt),
    "notifications.quietHours":
      quiet === null ? null : Array.isArray(quiet) && quiet.length === 2 && isTime(quiet[0]) && isTime(quiet[1]) ? [padTime(quiet[0]), padTime(quiet[1])] : NOTIFY_DEFAULTS.quietHours,
    "sources.calendar": sources.calendar ?? null,
    "sources.meetings": sources.meetings ?? null,
    "sources.chat": sources.chat ?? null,
    syncTools: list(file.syncTools),
    "agent.command": text(agent.command),
    "agent.name": text(agent.name),
    backups: typeof backups === "number" && Number.isInteger(backups) && backups >= 0 && backups <= SETTINGS_LIMITS.backupsMax ? backups : CONFIG_DEFAULTS.backups,
    updateCheck: flag(file.updateCheck, true),
  };
}

/** A path with "~" for the home folder, so the page never prints the user's account name. */
export function tildePath(p: string): string {
  const home = os.homedir();
  return p === home || p.startsWith(home + path.sep) ? "~" + p.slice(home.length) : p;
}

/** Everything the Settings page renders. Plain data: it is handed to a client component. */
export type SettingsView = {
  values: SettingsValues;
  /** Shown as placeholders: what applies while a text is empty, and the time a switched-off time comes back with. */
  defaults: {
    userName: string;
    timezone: string;
    projectsRoot: string;
    agentCommand: string;
    agentName: string;
    times: Record<(typeof TIME_FIELDS)[number], string>;
    quietHours: [string, string];
  };
  languages: readonly Language[];
  limits: typeof SETTINGS_LIMITS;
  builtinTools: string[];
  file: { path: string; state: ConfigFile["state"] };
  /** Not editable here, only counted. The guard's terms themselves never reach the page. */
  readOnly: { allowedHosts: number; guardBlock: number; guardAllow: number };
};

export function settingsView(file = configPath()): SettingsView {
  const onDisk = readConfigFile(file);
  const json = onDisk.state === "ok" ? onDisk.json : {};
  const guard = isObject(json.guard) ? json.guard : {};
  const count = (v: unknown) => (Array.isArray(v) ? v.length : 0);
  return {
    values: settingsValues(json),
    defaults: {
      userName: CONFIG_DEFAULTS.userName,
      timezone: CONFIG_DEFAULTS.timezone,
      projectsRoot: CONFIG_DEFAULTS.projectsRoot,
      agentCommand: DEFAULT_AGENT_COMMAND,
      agentName: DEFAULT_AGENT_NAME,
      times: {
        closeDayFrom: CLOSE_DAY_FROM,
        "notifications.morningAt": NOTIFY_DEFAULTS.morningAt ?? "08:30",
        "notifications.afternoonAt": NOTIFY_DEFAULTS.afternoonAt ?? "16:00",
        "notifications.syncCheckAt": NOTIFY_DEFAULTS.syncCheckAt ?? "10:00",
        "notifications.weeklyReviewAt": NOTIFY_DEFAULTS.weeklyReviewAt ?? "15:00",
        "notifications.closeDayAt": NOTIFY_DEFAULTS.closeDayAt ?? "17:30",
      },
      quietHours: NOTIFY_DEFAULTS.quietHours ?? ["20:00", "07:00"],
    },
    languages: LANGUAGES,
    limits: SETTINGS_LIMITS,
    builtinTools: BUILTIN_SYNC_TOOLS,
    file: { path: tildePath(file), state: onDisk.state },
    readOnly: { allowedHosts: count(json.allowedHosts), guardBlock: count(guard.block), guardAllow: count(guard.allow) },
  };
}
