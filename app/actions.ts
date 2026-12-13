"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  createTask,
  changeTask,
  getTask,
  getTaskDetail,
  listProjects,
  markAllSeen,
  redoSync,
  searchAll,
  startWork as startTaskWork,
  undoSync,
  updateTask,
  type Task,
  recordDropReason,
  type TaskStatus,
} from "@/lib/db";
import { isDropReason } from "@/lib/drop-reasons";
import { parseQuickAdd } from "@/lib/parse";
import { localDate } from "@/lib/config";
import { addDays, fridayAhead } from "@/lib/dates";
import { DROP_ALL_DAYS, type StaleDrop } from "@/lib/stale";
import { dropAllStaleTasks, dropStaleTask, undoStaleDrops } from "@/lib/stale-tasks";
import { CARRY_ACTIONS, type CarryAction } from "@/lib/day-close";
import { carryAllTomorrow, carryOver, closeDate, closeDay } from "@/lib/day-close-db";
import { FOLLOW_UP_ACTIONS, followUpPatch, undoGiveUpPatch, type FollowUpAction, type GiveUpUndo } from "@/lib/waiting";

const refresh = () => revalidatePath("/", "layout");
const idOf = (fd: FormData) => Number(fd.get("id"));

export async function setStatus(fd: FormData) {
  const status = String(fd.get("status")) as TaskStatus;
  updateTask(idOf(fd), { status, reviewed: 1 });
  refresh();
}

export async function toggleDone(fd: FormData) {
  const task = getTask(idOf(fd));
  if (!task) return;
  const closed = task.status === "done" || task.status === "dropped";
  updateTask(task.id, { status: closed ? "todo" : "done", reviewed: 1 });
  refresh();
}

export async function keepTask(fd: FormData) {
  updateTask(idOf(fd), { reviewed: 1 });
  refresh();
}

/** Triage "Tomorrow": keep the task but move its due date to tomorrow. */
export async function snoozeTask(fd: FormData) {
  updateTask(idOf(fd), { due: addDays(localDate(), 1), reviewed: 1 });
  refresh();
}

/** Plan a task: due today, tomorrow or by Friday ("week"). */
export async function planTask(fd: FormData) {
  const today = localDate();
  const when = String(fd.get("when"));
  const due = when === "today" ? today : when === "week" ? fridayAhead(today) : addDays(today, 1);
  if (!due) return;
  updateTask(idOf(fd), { due, reviewed: 1 });
  refresh();
}

/** Triage "Already done": Claude found work that was finished before the task existed. Noted, so it can be counted. */
export async function doneAtTriage(fd: FormData) {
  const task = getTask(idOf(fd));
  if (!task) return;
  const line = `[done ${localDate()} at triage: already done]`;
  updateTask(task.id, { status: "done", reviewed: 1, notes: task.notes ? `${task.notes}\n${line}` : line });
  refresh();
}

export async function dropTask(fd: FormData) {
  updateTask(idOf(fd), { status: "dropped", reviewed: 1 });
  refresh();
}

/**
 * Why the user dropped: picked in the toast right after a drop, for that task or for all tasks of
 * a bulk drop. Optional; only tasks that are still dropped get it (lib/db.ts recordDropReason).
 */
export async function setDropReason(ids: number[], reason: string) {
  if (!isDropReason(reason) || !Array.isArray(ids)) return 0;
  const n = recordDropReason(ids.map(Number), reason);
  refresh();
  return n;
}

export async function keepAll() {
  // No decision about any single task: recorded as "seen", not "kept" (markAllSeen).
  markAllSeen();
  refresh();
}

/** Form-based add (title may carry #project, !priority, @waiting, due words). */
export async function addTask(fd: FormData) {
  const raw = String(fd.get("title") || "").trim();
  if (raw.length < 2) return;
  const parsed = parseQuickAdd(raw, listProjects({ includeDone: true }), localDate());
  if (parsed.title.length < 2) return;
  const project = parsed.project || String(fd.get("project") || "") || undefined;
  const due = parsed.due || String(fd.get("due") || "") || undefined;
  const priority = parsed.priority || Number(fd.get("priority") || 2);
  createTask({ title: parsed.title, project, due, priority, waiting_on: parsed.waiting_on, created_by: "me" });
  refresh();
}

// ----- called from client components -----

export async function loadTaskDetail(id: number) {
  const d = getTaskDetail(id);
  if (!d) return null;
  // Opening a task counts as having seen it.
  if (d.task.reviewed === 0) {
    // "opened" is not a triage decision yet: what the user does next in the drawer is (lib/activity.ts).
    updateTask(id, { reviewed: 1 }, { event: { kind: "triage", value: "opened" } });
    refresh();
  }
  return { ...d, projects: listProjects({ includeDone: true }).map((p) => ({ slug: p.slug, name: p.name })) };
}

/** "Work on it": the command was copied, so the task is in progress (lib/db.ts startWork). */
export async function startWork(id: number) {
  const task = startTaskWork(id);
  refresh();
  return task;
}

export async function saveTask(
  id: number,
  patch: Partial<Pick<Task, "title" | "notes" | "project" | "status" | "priority" | "due" | "waiting_on" | "recurrence">>,
) {
  const clean = { ...patch };
  if (clean.title !== undefined) clean.title = clean.title.trim() || getTask(id)?.title || "";
  for (const k of ["notes", "project", "due", "waiting_on"] as const) {
    if (clean[k] === "") clean[k] = null;
  }
  const t = updateTask(id, { ...clean, reviewed: 1 });
  refresh();
  return t;
}

export async function moveTask(id: number, status: TaskStatus) {
  updateTask(id, { status, reviewed: 1 });
  refresh();
}

export async function quickAdd(raw: string, defaults: { project?: string; due?: string } = {}) {
  const parsed = parseQuickAdd(raw, listProjects({ includeDone: true }), localDate());
  if (parsed.title.length < 2) return null;
  const { task } = createTask({
    title: parsed.title,
    project: parsed.project || defaults.project,
    due: parsed.due || defaults.due,
    priority: parsed.priority,
    waiting_on: parsed.waiting_on,
    created_by: "me",
  });
  refresh();
  return task;
}

export async function search(q: string) {
  return searchAll(q, 24);
}

/** Follow-up quick actions on a waiting task: got a reply, nudge again, give up (lib/waiting.ts). */
// Read and write in one transaction (changeTask), so a note the MCP server adds at the same time is kept.
export async function followUp(fd: FormData) {
  const action = String(fd.get("action")) as FollowUpAction;
  if (!FOLLOW_UP_ACTIONS.includes(action)) return;
  changeTask(idOf(fd), (task) => (task.status === "waiting" ? followUpPatch(task, action, localDate()) : null), {
    event: { kind: "follow_up", value: action },
  });
  refresh();
}

/** Undo "Give up" from the toast: back to waiting as it was, the "gave up" note removed. */
export async function undoGiveUp(id: number, before: GiveUpUndo) {
  changeTask(id, (task) => undoGiveUpPatch(task, before));
  refresh();
}

// ----- old and undated tasks (weekly review, lib/stale-tasks.ts) -----

/** Drop one old undated task. Returns what it was before (for the Undo toast), or null when it no longer counts. */
export async function dropStale(id: number): Promise<StaleDrop | null> {
  const before = dropStaleTask(Number(id));
  refresh();
  return before;
}

/**
 * "Drop all older than 30 days", after the confirmation in the weekly review. `ids` are the rows
 * the page showed; only those that are still old and undated now are dropped.
 */
export async function dropAllStale(ids: number[]): Promise<StaleDrop[]> {
  const dropped = dropAllStaleTasks(localDate(), DROP_ALL_DAYS, Array.isArray(ids) ? ids.map(Number) : []);
  refresh();
  return dropped;
}

/** Undo from the toast: each task back as it was before the drop. */
export async function undoStaleDrop(drops: StaleDrop[]) {
  undoStaleDrops(drops);
  refresh();
}

// ----- undo the last sync (Today's "Last sync" card, lib/db.ts undoSync) -----

/**
 * "Undo this sync", after the confirmation. `id` is the run the card showed: if another sync has
 * been recorded since, or the run is already undone, nothing happens (false).
 */
export async function undoLastSync(id: number): Promise<boolean> {
  const done = undoSync(Number(id));
  refresh();
  return !!done;
}

/**
 * "Redo" from the toast or the card: the undone run is in effect again, while it is still the last
 * one. Returns how many tasks stayed as they are because they changed since the undo; null when
 * nothing happened.
 */
export async function redoLastSync(id: number): Promise<{ stayed: number } | null> {
  const done = redoSync(Number(id));
  refresh();
  return done ? { stayed: done.stayed } : null;
}

// ----- close the day (/close, lib/day-close.ts) -----

/** One carry-over button on a task left over today: tomorrow, a picked date, no date, or drop. */
export async function carryTask(fd: FormData) {
  const action = String(fd.get("action")) as CarryAction;
  if (!CARRY_ACTIONS.includes(action)) return;
  carryOver(idOf(fd), action, closeDate(), String(fd.get("date") || "") || null);
  refresh();
}

/** The date picker of a left-over task (a client component). */
export async function carryToDate(id: number, date: string) {
  carryOver(id, "date", closeDate(), date);
  refresh();
}

export async function carryAll() {
  carryAllTomorrow();
  refresh();
}

/** Step 3: remember that the day is closed, keep the optional note (an emptied line removes it), and go back to Today. */
export async function closeTheDay(fd: FormData) {
  closeDay(closeDate(), fd.get("note"));
  refresh();
  redirect("/");
}
