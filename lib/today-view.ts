// How the Today page lays out its task lists: one flat list, or one group per project.
// Pure and client-safe (no database, no config), so the page, the switch and the tests share it.

export type TodayView = "list" | "project";

/** The view chosen on Today, kept per browser so the server renders it without a flash. */
export const TODAY_VIEW_COOKIE = "cockpit-today-view";

/** Rows a project group shows before "Show N more". */
export const GROUP_LIMIT = 5;
/** Rows "Up next" shows in the flat list; the rest is one click away in All tasks. */
export const UP_NEXT_LIMIT = 8;
/** By project, "Up next" shows this many rows of each project… */
export const UP_NEXT_GROUP_LIMIT = 3;
/** …and this many rows in all. Up next is a shortlist in both views, never the whole backlog. */
export const UP_NEXT_PROJECT_TOTAL = 12;

export function parseTodayView(value: string | undefined | null): TodayView {
  return value === "project" ? "project" : "list";
}

/**
 * Whether an open task is on the Today card: in progress, or due today or overdue and not waiting
 * on someone. New tasks (not reviewed yet) are triaged in their own section first, so they are
 * not counted here. The page's lists and the day load (lib/day-load.ts) both use this one rule.
 */
export function isTodayTask(task: { status: string; due: string | null; reviewed: number }, date: string): boolean {
  if (task.reviewed === 0 || task.status === "waiting") return false;
  return task.status === "doing" || (task.status === "todo" && !!task.due && task.due <= date);
}

export type ProjectGroup<T> = {
  /** The project's slug; null for tasks without a project. */
  slug: string | null;
  tasks: T[];
  /** How many of them sit behind "Show N more" (0 when the group fits). */
  hidden: number;
};

/**
 * Group a list that is already sorted most urgent first (as Today's lists are) by project.
 * Tasks keep their order inside a group; groups come in the order of their most urgent task,
 * i.e. the first one of each project in the list. Tasks without a project come last, whatever
 * their urgency, so named projects are never pushed down by loose ends.
 */
export function groupByProject<T extends { project: string | null }>(tasks: T[], limit = GROUP_LIMIT): ProjectGroup<T>[] {
  const groups = new Map<string | null, T[]>();
  for (const task of tasks) {
    const slug = task.project || null;
    const group = groups.get(slug);
    if (group) group.push(task);
    else groups.set(slug, [task]);
  }
  const loose = groups.get(null);
  groups.delete(null);
  const ordered = [...groups.entries()];
  if (loose) ordered.push([null, loose]);
  return ordered.map(([slug, list]) => ({ slug, tasks: list, hidden: hiddenCount(list.length, limit) }));
}

/**
 * How many rows to fold away. A single leftover row is shown instead of "Show 1 more": the link
 * would take the room of the row it hides.
 */
export function hiddenCount(total: number, limit: number): number {
  return total > limit + 1 ? total - limit : 0;
}

export type CappedGroup<T> = {
  slug: string | null;
  /** The rows shown: the group's first ones. */
  tasks: T[];
  /** How many tasks the project has in the list, shown or not. */
  total: number;
};

/**
 * "Up next" by project as a shortlist: the groups of groupByProject, each cut to its first
 * `perGroup` rows, filled in group order until `total` rows are shown. A group that gets no row
 * is left out. `shown` is the number of rows, so the page can say how many more wait in All tasks.
 */
export function capByProject<T extends { project: string | null }>(
  tasks: T[],
  perGroup = UP_NEXT_GROUP_LIMIT,
  total = UP_NEXT_PROJECT_TOTAL,
): { groups: CappedGroup<T>[]; shown: number } {
  const groups: CappedGroup<T>[] = [];
  let shown = 0;
  for (const g of groupByProject(tasks)) {
    const take = Math.max(0, Math.min(perGroup, total - shown));
    if (!take) break;
    const rows = g.tasks.slice(0, take);
    groups.push({ slug: g.slug, tasks: rows, total: g.tasks.length });
    shown += rows.length;
  }
  return { groups, shown };
}
