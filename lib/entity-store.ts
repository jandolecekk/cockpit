// People and topics edited from the UI (the editor on a person's or topic's page): rename,
// description, kind, and merging one into another. The MCP tools keep using upsertEntity and
// mergeEntities in lib/db.ts; this adds the edit by id and the checks a form needs.
import { getDb, getEntity, mergeEntities, slugify, type Entity } from "./db.ts";
import type { EntityEdit, EntityEditError } from "./entity-edit.ts";

export type EntitySaveResult = { ok: true; entity: Entity } | { ok: false; error: EntityEditError; field?: keyof EntityEdit; other?: string };

const aliasesOf = (e: Pick<Entity, "aliases">) => (e.aliases || "").split(",").map((a) => a.trim()).filter(Boolean);

/** Another entity of `kind` that already answers to `name` (its stored slug, its current name or one of its other names), if any. */
function holderOf(kind: string, name: string, exceptId: number): Entity | null {
  const slug = slugify(name);
  const rows = getDb().prepare("SELECT * FROM entities WHERE kind = ? AND id != ?").all(kind, exceptId) as unknown as Entity[];
  return rows.map((r) => ({ ...r })).find((e) => e.slug === slug || slugify(e.name) === slug || aliasesOf(e).some((x) => slugify(x) === slug)) ?? null;
}

/**
 * Save the editor. A new name or kind that another person or topic already has is refused
 * ("nameTaken", with that entry's name): merging is the way to join two. The old name stays
 * findable (it becomes another name of the entry, and the stored slug keeps it), so the next /sync
 * that still uses it tags this entry.
 * A name that was one of the aliases stops being listed as an alias.
 */
export function updateEntity(id: number, patch: EntityEdit): EntitySaveResult {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const current = getEntity(id);
    if (!current) {
      db.exec("ROLLBACK");
      return { ok: false, error: "notFound" };
    }
    const name = patch.name ?? current.name;
    const kind = patch.kind ?? current.kind;
    if (name !== current.name || kind !== current.kind) {
      // Under the new kind this entry must be the only one with its name, and with its stored slug.
      const other = holderOf(kind, name, id) ?? (kind !== current.kind ? holderOf(kind, current.slug, id) : null);
      if (other) {
        db.exec("ROLLBACK");
        return { ok: false, error: "nameTaken", field: patch.name !== undefined && name !== current.name ? "name" : "kind", other: other.name };
      }
    }
    // The old name becomes another name: tasks waiting on it, lookups and a later merge keep finding this entry.
    const renamed = name.toLowerCase() !== current.name.toLowerCase();
    const aliases = [...aliasesOf(current), ...(renamed ? [current.name] : [])].filter((a, i, all) => a.toLowerCase() !== name.toLowerCase() && all.findIndex((b) => b.toLowerCase() === a.toLowerCase()) === i);
    const notes = patch.notes !== undefined ? patch.notes : current.notes;
    db.prepare("UPDATE entities SET name = ?, kind = ?, notes = ?, aliases = ?, updated_at = ? WHERE id = ?").run(
      name,
      kind,
      notes,
      aliases.length ? aliases.join(", ") : null,
      new Date().toISOString(),
      id,
    );
    db.exec("COMMIT");
    return { ok: true, entity: getEntity(id)! };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** How many context items mention an entity; with `into`, only those that do not mention that one already: what a merge moves. */
export function mentionCount(id: number, into?: number): number {
  const also = into === undefined ? "" : " AND context_id NOT IN (SELECT context_id FROM context_entities WHERE entity_id = ?)";
  return Number((getDb().prepare(`SELECT COUNT(*) AS n FROM context_entities WHERE entity_id = ?${also}`).get(...(into === undefined ? [id] : [id, into])) as { n: number }).n);
}

export type MergeResult = { ok: true; into: Entity; moved: number } | { ok: false; error: "notFound" | "sameEntity" | "kindMismatch" };

/**
 * Merge `fromId` into `intoId` in one transaction: its mentions move, its name and aliases become
 * aliases of the target, and it is removed. Both must exist and be of the same kind.
 */
export function mergeEntityInto(fromId: number, intoId: number): MergeResult {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const from = getEntity(fromId);
    const into = getEntity(intoId);
    const error = !from || !into ? "notFound" : from.id === into.id ? "sameEntity" : from.kind !== into.kind ? "kindMismatch" : null;
    const moved = error ? 0 : mentionCount(fromId, intoId);
    const merged = error ? null : mergeEntities(fromId, intoId);
    if (error || !merged) {
      db.exec("ROLLBACK");
      return { ok: false, error: error ?? "notFound" };
    }
    db.exec("COMMIT");
    return { ok: true, into: merged, moved };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
