// Every keyboard shortcut of the app, in one list. The shortcuts sheet ("?"), the one-line hints
// printed under the lists, the palette's footer, the "g + letter" go-to table and the row keys
// (components/TriageKeys.tsx) are all read from here, so none of them can drift from the others.
// No fs or database access: server and client components both import it.
import type { Key } from "./i18n.ts";

export type Shortcut = {
  /** Alternatives that do the same ("J", "K" are a pair: up and down), as shown on the key caps. */
  keys: string[];
  /** Dictionary key of what it does, a short lower-case phrase ("already done"). */
  label: Key;
  /** A row key: the `data-act` of the button it presses on the focused row. */
  act?: string;
  /** A go-to: pressed after "G", opens this page. */
  go?: string;
};

export type ShortcutScopeId = "global" | "palette" | "triage" | "plan" | "followUp" | "close" | "stale" | "drawer" | "heatmap";

export type ShortcutScope = {
  id: ShortcutScopeId;
  /** Where the keys work, as dictionary keys joined with " · " ("Today · New from Claude"). */
  title: Key[];
  items: Shortcut[];
};

const MOVE: Shortcut = { keys: ["J", "K"], label: "kbMove" };
const OPEN: Shortcut = { keys: ["Enter"], label: "kbOpen" };
const TOMORROW: Shortcut = { keys: ["S"], label: "kbTomorrow", act: "snooze" };
const TODAY: Shortcut = { keys: ["T"], label: "kbToday", act: "today" };
const FRIDAY: Shortcut = { keys: ["W"], label: "kbByFriday", act: "week" };
const DROP: Shortcut = { keys: ["X"], label: "kbDrop", act: "drop" };

/** "G" then one of these letters opens a page. */
export const GO_PREFIX = "G";
const GO: Shortcut[] = [
  { keys: ["D"], label: "today", go: "/" },
  { keys: ["T"], label: "tasks", go: "/tasks" },
  { keys: ["P"], label: "projects", go: "/projects" },
  { keys: ["W"], label: "week", go: "/review" },
  { keys: ["M"], label: "time", go: "/time" },
  { keys: ["L"], label: "people", go: "/people" },
  { keys: ["F"], label: "graph", go: "/graph" },
  { keys: ["H"], label: "timeline", go: "/timeline" },
  { keys: ["S"], label: "settings", go: "/settings" },
];

export const SHORTCUTS: ShortcutScope[] = [
  {
    id: "global",
    title: ["kbEverywhere"],
    items: [
      { keys: ["⌘K", "/"], label: "kbSearch" },
      { keys: ["C"], label: "kbNewTask" },
      { keys: ["?"], label: "kbShortcuts" },
      ...GO.map((g) => ({ ...g, keys: [`${GO_PREFIX} ${g.keys[0]}`] })),
    ],
  },
  {
    id: "palette",
    title: ["searchAndAdd"],
    items: [
      { keys: ["↑", "↓"], label: "kbMove" },
      OPEN,
      { keys: ["⌘Enter"], label: "kbCreate" },
      { keys: ["Esc"], label: "kbClose" },
    ],
  },
  {
    id: "triage",
    title: ["today", "fresh"],
    items: [MOVE, { keys: ["E"], label: "kbKeep", act: "keep" }, TOMORROW, { keys: ["D"], label: "kbAlreadyDone", act: "done" }, DROP, OPEN],
  },
  { id: "plan", title: ["today", "upNext"], items: [MOVE, TODAY, TOMORROW, FRIDAY, OPEN] },
  {
    id: "followUp",
    title: ["waiting", "followUpNow"],
    items: [
      MOVE,
      { keys: ["R"], label: "kbReply", act: "reply" },
      { keys: ["N"], label: "kbNudge", act: "nudge" },
      { keys: ["Q"], label: "kbGiveUp", act: "giveup" },
    ],
  },
  {
    id: "close",
    title: ["closeDay"],
    items: [MOVE, TOMORROW, { keys: ["P"], label: "kbPick", act: "pick" }, { keys: ["U"], label: "kbUndate", act: "undate" }, DROP, OPEN],
  },
  { id: "stale", title: ["week", "staleTitle"], items: [MOVE, TODAY, TOMORROW, FRIDAY, DROP, OPEN] },
  {
    id: "drawer",
    title: ["kbTaskDetail"],
    items: [
      { keys: ["⌘Enter"], label: "kbSaveText" },
      { keys: ["Esc"], label: "kbCloseOrDiscard" },
    ],
  },
  {
    id: "heatmap",
    title: ["projects", "activity"],
    items: [
      { keys: ["←", "→", "↑", "↓"], label: "kbMoveDays" },
      { keys: ["Enter"], label: "kbOpenWeek" },
    ],
  },
];

export function shortcutScope(id: ShortcutScopeId): ShortcutScope {
  return SHORTCUTS.find((s) => s.id === id)!;
}

type T = (key: Key) => string;

/** The one-line hint under a list: "J/K move · E keep · S tomorrow · …". */
export function shortcutHint(id: ShortcutScopeId, t: T): string {
  return shortcutScope(id).items.map((s) => `${s.keys.join("/")} ${t(s.label)}`).join(" · ");
}

/** The palette's footer: its own keys, then the two global ones that start from anywhere. */
export function paletteHint(t: T): string {
  const [, open, create, close] = shortcutScope("palette").items;
  const one = (s: Shortcut) => `${s.keys.join("/")} ${t(s.label)}`;
  const newTask = shortcutScope("global").items.find((s) => s.label === "kbNewTask")!;
  const go = `${GO_PREFIX} ${t("kbThen")} ${GO.map((g) => g.keys[0]).join("/")} ${t("kbNavigate")}`;
  return [one(open), one(create), one(newTask), go, one(close)].join(" · ");
}

/** Lower-case letter after "g" → the page it opens. */
export const GO_KEYS: Record<string, string> = Object.fromEntries(GO.map((g) => [g.keys[0].toLowerCase(), g.go!]));

/**
 * Lower-case key → the `data-act` it presses on a focused row. One key means one action wherever
 * rows have keys (S is always "tomorrow"); the tests refuse a list in which it would not.
 */
export const ROW_KEYS: Record<string, string> = Object.fromEntries(
  SHORTCUTS.flatMap((scope) => scope.items.filter((s) => s.act).flatMap((s) => s.keys.map((k) => [k.toLowerCase(), s.act!]))),
);
