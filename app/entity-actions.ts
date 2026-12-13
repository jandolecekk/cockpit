"use server";

import { revalidatePath } from "next/cache";
import { entityId, parseEntityEdit, type EntityEdit, type EntityEditError } from "@/lib/entity-edit";
import { mergeEntityInto, updateEntity } from "@/lib/entity-store";

const refresh = () => revalidatePath("/", "layout");

export type SaveEntityResult = { ok: true } | { ok: false; error: EntityEditError; field?: keyof EntityEdit; other?: string };

/** Save the person/topic editor. The whole form is checked first; an invalid field writes nothing. */
export async function saveEntity(id: unknown, raw: unknown): Promise<SaveEntityResult> {
  const entity = entityId(id);
  if (!entity) return { ok: false, error: "notFound" };
  const parsed = parseEntityEdit(raw);
  if (!parsed.ok) return parsed;
  const saved = updateEntity(entity, parsed.patch);
  if (!saved.ok) return saved;
  refresh();
  return { ok: true };
}

export type MergeEntityResult = { ok: true; id: number } | { ok: false; error: "notFound" | "sameEntity" | "kindMismatch" };

/** "Merge into…": `from` disappears into `into`; the client then opens the target's page. */
export async function mergeEntity(from: unknown, into: unknown): Promise<MergeEntityResult> {
  const a = entityId(from);
  const b = entityId(into);
  if (!a || !b) return { ok: false, error: "notFound" };
  const merged = mergeEntityInto(a, b);
  if (!merged.ok) return merged;
  refresh();
  return { ok: true, id: merged.into.id };
}
