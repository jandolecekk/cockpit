"use server";

import { revalidatePath } from "next/cache";
import { getProject, updateProject } from "@/lib/db";
import { parseProjectEdit, type ProjectEditError } from "@/lib/project-edit";
import { createProject, type ProjectCreateError } from "@/lib/project-create";

const refresh = () => revalidatePath("/", "layout");

export type SaveProjectResult = { ok: true } | { ok: false; error: ProjectEditError | "notFound"; field?: string };

/** Save the project editor. The whole form is checked first; an invalid field writes nothing. */
export async function saveProject(slug: string, raw: unknown): Promise<SaveProjectResult> {
  if (typeof slug !== "string" || !getProject(slug)) return { ok: false, error: "notFound" };
  const parsed = parseProjectEdit(raw);
  if (!parsed.ok) return parsed;
  updateProject(slug, parsed.patch);
  refresh();
  return { ok: true };
}

/** Archive (status "done") or bring back (status "active") a project; form fields: slug, archived = "1" | "0". */
export async function setProjectArchived(fd: FormData) {
  const slug = String(fd.get("slug") || "");
  if (!getProject(slug)) return;
  updateProject(slug, { status: fd.get("archived") === "1" ? "done" : "active" });
  refresh();
}

export type NewProjectResult = { ok: true; slug: string } | { ok: false; error: ProjectCreateError; field?: string; other?: string };

/** "New project" on the Projects page. Everything is checked in lib/project-create.ts; an invalid form creates nothing. */
export async function newProject(raw: unknown): Promise<NewProjectResult> {
  const r = createProject(raw);
  if (!r.ok) return r;
  refresh();
  return { ok: true, slug: r.project.slug };
}
