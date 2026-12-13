"use server";

import { revalidatePath } from "next/cache";
import {
  createTask,
  changeTask,
  getTask,
  getTaskDetail,
  listProjects,
  markAllSeen,
  searchAll,
  updateTask,
  type Task,
  type TaskStatus,
} from "@/lib/db";
import { parseQuickAdd } from "@/lib/parse";
import { localDate } from "@/lib/config";
import { addDays, fridayAhead } from "@/lib/dates";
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

/** "Work on it": the command was copied, so the task is in progress (unless it is closed). Recorded in its history. */
export async function startWork(id: number) {
  const task = changeTask(id, (t) => (t.status === "done" || t.status === "dropped" || t.status === "doing" ? null : { status: "doing", reviewed: 1 }));
  refresh();
  return task;
}

export async function saveTask(
  id: number,
  patch: Partial<Pick<Task, "title" | "notes" | "project" | "status" | "priority" | "due" | "waiting_on">>,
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
