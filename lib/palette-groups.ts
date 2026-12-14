// The command palette's groups (components/CommandPalette.tsx): which group a result belongs to,
// and the results put together by group. Pure and client-safe, so the tests can read it.
import type { Key } from "./i18n.ts";

export type PaletteGroup = "projects" | "tasks" | "people" | "timeline" | "commands";

/** The group's header, as a dictionary key. */
export const PALETTE_GROUP_LABEL: Record<PaletteGroup, Key> = {
  projects: "projects",
  tasks: "tasks",
  people: "peopleAndTopics",
  timeline: "timeline",
  commands: "paletteCommands",
};

/** A search hit's group by its type; anything that is not a hit (a command, "Create task") is a command. */
export function paletteGroup(item: { kind: string; hit?: { type: string } }): PaletteGroup {
  if (item.kind !== "hit" || !item.hit) return "commands";
  switch (item.hit.type) {
    case "project":
      return "projects";
    case "task":
      return "tasks";
    case "person":
    case "topic":
      return "people";
    default:
      return "timeline";
  }
}

/**
 * The items with each group's items together. Groups come in the order of their first item and
 * items keep their order inside a group, so the best match stays first (Enter opens it) and the
 * commands lead an empty palette, as before.
 */
export function groupItems<T extends { kind: string; hit?: { type: string } }>(items: T[]): { group: PaletteGroup; items: T[] }[] {
  const groups = new Map<PaletteGroup, T[]>();
  for (const item of items) {
    const g = paletteGroup(item);
    const list = groups.get(g);
    if (list) list.push(item);
    else groups.set(g, [item]);
  }
  return [...groups].map(([group, list]) => ({ group, items: list }));
}
