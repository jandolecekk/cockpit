"use server";

import { revalidatePath } from "next/cache";
import { createTask, getTask, listTasks, updateTask, type TaskStatus } from "@/lib/db";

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
  updateTask(task.id, { status: task.status === "done" ? "todo" : "done", reviewed: 1 });
  refresh();
}

export async function keepTask(fd: FormData) {
  updateTask(idOf(fd), { reviewed: 1 });
  refresh();
}

export async function dropTask(fd: FormData) {
  updateTask(idOf(fd), { status: "dropped", reviewed: 1 });
  refresh();
}

export async function keepAll() {
  for (const task of listTasks({ newOnly: true })) updateTask(task.id, { reviewed: 1 });
  refresh();
}

export async function addTask(fd: FormData) {
  const title = String(fd.get("title") || "").trim();
  if (title.length < 2) return;
  const project = String(fd.get("project") || "") || undefined;
  const due = String(fd.get("due") || "") || undefined;
  const priority = Number(fd.get("priority") || 2);
  createTask({ title, project, due, priority, created_by: "me" });
  refresh();
}
