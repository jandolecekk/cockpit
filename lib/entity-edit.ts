// Editing a person or topic from the UI: the allowed values and the validation of what the form
// sends. No fs or database access, so client components can import it too.

export type EntityKindName = "person" | "topic";
export const ENTITY_KINDS: EntityKindName[] = ["person", "topic"];

/** Longest accepted value of each text field, in characters. */
export const ENTITY_LIMITS = { name: 80, notes: 300 } as const;

export type EntityEdit = { name?: string; notes?: string | null; kind?: EntityKindName };
export type EntityEditError = "nameRequired" | "tooLong" | "badKind" | "badInput" | "nameTaken" | "notFound";
export type EntityEditResult = { ok: true; patch: EntityEdit } | { ok: false; error: EntityEditError; field?: keyof EntityEdit };

export function isEntityKind(v: unknown): v is EntityKindName {
  return typeof v === "string" && (ENTITY_KINDS as string[]).includes(v);
}

/** An id as a form or a client sends it: a positive whole number, or null. */
export function entityId(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * Check what the editor sent. Only known keys are read; text is trimmed, inner whitespace of a
 * name collapsed, an empty description becomes null (clears it). Nothing is written when a field is invalid.
 */
export function parseEntityEdit(raw: unknown): EntityEditResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "badInput" };
  const r = raw as Record<string, unknown>;
  const patch: EntityEdit = {};
  if (r.name !== undefined) {
    if (typeof r.name !== "string") return { ok: false, error: "badInput", field: "name" };
    const name = r.name.replace(/\s+/g, " ").trim();
    if (!name) return { ok: false, error: "nameRequired", field: "name" };
    if (name.length > ENTITY_LIMITS.name) return { ok: false, error: "tooLong", field: "name" };
    patch.name = name;
  }
  if (r.notes !== undefined) {
    if (r.notes !== null && typeof r.notes !== "string") return { ok: false, error: "badInput", field: "notes" };
    const notes = (r.notes ?? "").trim();
    if (notes.length > ENTITY_LIMITS.notes) return { ok: false, error: "tooLong", field: "notes" };
    patch.notes = notes || null;
  }
  if (r.kind !== undefined) {
    if (!isEntityKind(r.kind)) return { ok: false, error: "badKind", field: "kind" };
    patch.kind = r.kind;
  }
  return { ok: true, patch };
}

/** Lower case without accents, for matching what is typed against names ("zoe" finds "Zoë"). */
export function foldText(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Every word typed must appear somewhere in the text (both folded). An empty query matches all. */
export function matchesQuery(query: string, text: string): boolean {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = foldText(text);
  return words.every((w) => hay.includes(w));
}
