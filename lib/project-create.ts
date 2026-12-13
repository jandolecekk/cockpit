// "New project" in the UI: validate the form, derive a safe unique slug from the name, respect the
// config's `exclude` and the names projects have or had, then create it. Server only.
import path from "node:path";
import { expandHome, getConfig } from "./config.ts";
import { formerProjectNames, getDb, listProjects, slugify, upsertProject, type Project } from "./db.ts";
import { PROJECT_LIMITS } from "./project-edit.ts";
import { isProjectColor, type ProjectColorName } from "./ui-format.ts";

export const PROJECT_FOLDER_MAX = 300;
const SLUG_MAX = 60;

export type ProjectCreate = { name: string; summary?: string; color?: ProjectColorName; folder?: string };
export type ProjectCreateError = "nameRequired" | "nameChars" | "tooLong" | "badColor" | "badFolder" | "badInput" | "nameTaken" | "excluded";
type Field = "name" | "summary" | "color" | "folder";
export type ProjectCreateParsed = { ok: true; project: ProjectCreate } | { ok: false; error: ProjectCreateError; field?: Field };
export type ProjectCreateResult = { ok: true; project: Project } | { ok: false; error: ProjectCreateError; field?: Field; other?: string };

/**
 * The slug of a new project: slugify, then only letters, digits and hyphens are kept (a name in
 * another script keeps its letters; "?", "/" or "#" can never reach a URL), at most 60 characters.
 * "" when the name has no letter or digit.
 */
export function projectSlug(name: string): string {
  return slugify(name)
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .slice(0, SLUG_MAX)
    .replace(/^-+|-+$/g, "");
}

/** Check what the form sent: known keys only, text trimmed and capped, the colour from the palette, the folder a full path. */
export function parseProjectCreate(raw: unknown): ProjectCreateParsed {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "badInput" };
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== "string") return { ok: false, error: r.name === undefined ? "nameRequired" : "badInput", field: "name" };
  const name = r.name.replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, error: "nameRequired", field: "name" };
  if (name.length > PROJECT_LIMITS.name) return { ok: false, error: "tooLong", field: "name" };
  if (!projectSlug(name)) return { ok: false, error: "nameChars", field: "name" };
  const project: ProjectCreate = { name };

  if (r.summary !== undefined && r.summary !== null) {
    if (typeof r.summary !== "string") return { ok: false, error: "badInput", field: "summary" };
    const summary = r.summary.trim();
    if (summary.length > PROJECT_LIMITS.summary) return { ok: false, error: "tooLong", field: "summary" };
    if (summary) project.summary = summary;
  }
  if (r.color !== undefined && r.color !== null && r.color !== "") {
    if (!isProjectColor(r.color)) return { ok: false, error: "badColor", field: "color" };
    project.color = r.color;
  }
  if (r.folder !== undefined && r.folder !== null) {
    if (typeof r.folder !== "string") return { ok: false, error: "badInput", field: "folder" };
    const folder = r.folder.trim();
    if (folder.length > PROJECT_FOLDER_MAX) return { ok: false, error: "tooLong", field: "folder" };
    if (folder) {
      // A full path, or one from the home folder; no control characters (it ends up in a shell command).
      if (!/^(\/|~\/|~$)/.test(folder) || /[\u0000-\u001f\u007f]/.test(folder)) return { ok: false, error: "badFolder", field: "folder" };
      project.folder = folder.length > 1 ? folder.replace(/\/+$/, "") : folder;
    }
  }
  return { ok: true, project };
}

/** The config's `exclude`, lower case: each entry as written and as a slug (a folder name and its slug both count). */
function excluded(): Set<string> {
  const list = getConfig().exclude;
  return new Set((Array.isArray(list) ? list : []).filter((x): x is string => typeof x === "string" && !!x.trim()).flatMap((x) => [x.trim().toLowerCase(), slugify(x)]));
}

/**
 * Create a project from the form. Refused: a name (or folder) on the config's exclude list, and a
 * name a project has or had: its current name, its former names (they stay blocked, as in the git
 * guard) and its slug, which is the name it was first known under and what /sync files a folder
 * of that name under. So the slug derived from the name is always free, and no "-2" is ever made up.
 * The new project is active and, without a picked colour, takes the first free one.
 */
export function createProject(raw: unknown): ProjectCreateResult {
  const parsed = parseProjectCreate(raw);
  if (!parsed.ok) return parsed;
  const { name, summary, color, folder } = parsed.project;
  const base = projectSlug(name);
  const hidden = excluded();
  const isHidden = (s: string) => hidden.has(s.toLowerCase()) || hidden.has(slugify(s));
  if (isHidden(name) || isHidden(base)) return { ok: false, error: "excluded", field: "name" };
  // Any part of the resolved path: a folder inside an excluded folder is excluded too.
  if (folder && path.resolve(expandHome(folder)).split(path.sep).some((part) => part && isHidden(part))) return { ok: false, error: "excluded", field: "folder" };

  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const all = listProjects({ includeDone: true });
    const same = (other: string) => other.toLowerCase() === name.toLowerCase() || projectSlug(other) === base;
    const holder = all.find((p) => p.slug.toLowerCase() === base || same(p.name) || formerProjectNames(p).some(same));
    if (holder) {
      db.exec("ROLLBACK");
      return { ok: false, error: "nameTaken", field: "name", other: holder.name };
    }
    const project = upsertProject({ slug: base, name, status: "active", summary, color, folder: folder ? expandHome(folder) : undefined });
    db.exec("COMMIT");
    return { ok: true, project };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
