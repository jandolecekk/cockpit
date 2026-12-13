// Editing a project from the UI: the allowed values and the validation of what a form sends.
// No fs or database access, so client components can import it too.
import { isProjectColor, type ProjectColorName } from "./ui-format.ts";

export type ProjectStatus = "active" | "paused" | "done" | "personal";
/** "done" is the archived state: the project leaves the lists of active work but keeps its history. */
export const PROJECT_STATUSES: ProjectStatus[] = ["active", "paused", "personal", "done"];

/** Dictionary key (lib/i18n.ts) of each status label. */
export const PROJECT_STATUS_LABEL = {
  active: "projStatusActive",
  paused: "projStatusPaused",
  personal: "projStatusPersonal",
  done: "projStatusArchived",
} as const satisfies Record<ProjectStatus, string>;

export function isProjectStatus(v: unknown): v is ProjectStatus {
  return typeof v === "string" && (PROJECT_STATUSES as string[]).includes(v);
}

/** Longest accepted value of each text field, in characters. */
export const PROJECT_LIMITS = { name: 80, summary: 200, left_off: 2000, next_step: 300 } as const;

export type ProjectEdit = {
  name?: string;
  status?: ProjectStatus;
  color?: ProjectColorName;
  summary?: string | null;
  left_off?: string | null;
  next_step?: string | null;
};

export type ProjectEditError = "nameRequired" | "tooLong" | "badStatus" | "badColor" | "badInput";
export type ProjectEditResult = { ok: true; patch: ProjectEdit } | { ok: false; error: ProjectEditError; field?: keyof ProjectEdit };

/**
 * Check what the edit form sent. Only known keys are read; text is trimmed, an empty optional
 * text becomes null (clears the field). Nothing is written when any field is invalid.
 */
export function parseProjectEdit(raw: unknown): ProjectEditResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "badInput" };
  const r = raw as Record<string, unknown>;
  const patch: ProjectEdit = {};

  if (r.name !== undefined) {
    if (typeof r.name !== "string") return { ok: false, error: "badInput", field: "name" };
    const name = r.name.trim();
    if (!name) return { ok: false, error: "nameRequired", field: "name" };
    if (name.length > PROJECT_LIMITS.name) return { ok: false, error: "tooLong", field: "name" };
    patch.name = name;
  }
  if (r.status !== undefined) {
    if (!isProjectStatus(r.status)) return { ok: false, error: "badStatus", field: "status" };
    patch.status = r.status;
  }
  if (r.color !== undefined) {
    if (!isProjectColor(r.color)) return { ok: false, error: "badColor", field: "color" };
    patch.color = r.color;
  }
  for (const k of ["summary", "left_off", "next_step"] as const) {
    const v = r[k];
    if (v === undefined) continue;
    if (v !== null && typeof v !== "string") return { ok: false, error: "badInput", field: k };
    const text = (v ?? "").trim();
    if (text.length > PROJECT_LIMITS[k]) return { ok: false, error: "tooLong", field: k };
    patch[k] = text || null;
  }
  return { ok: true, patch };
}
