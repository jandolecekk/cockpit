// Why a task was dropped: four fixed reasons the user picks with one click right after a drop
// (optional), and Claude can pass with update_task. Stored in the task's history as a
// "drop_reason" line (lib/db.ts); /sync reads the recent ones before it creates tasks.
// Pure and dependency-free, so client components can use it.

export const DROP_REASONS = ["done", "not_mine", "duplicate", "irrelevant"] as const;
/** done = it was already done · not_mine = someone else's · duplicate = the same task exists · irrelevant = not worth a task. */
export type DropReason = (typeof DROP_REASONS)[number];

export function isDropReason(v: unknown): v is DropReason {
  return typeof v === "string" && (DROP_REASONS as readonly string[]).includes(v);
}

/** The kind of source a task came from: the first word of its `source` ("meeting 2026-11-24 Website sync" → "meeting"), or null. */
export function sourceKind(source: string | null | undefined): string | null {
  const m = (source || "").trim().match(/^[\p{L}]+/u);
  return m ? m[0].toLowerCase() : null;
}

/** The i18n key of each reason's label (lib/i18n.ts). */
export const DROP_REASON_LABEL = {
  done: "dropReasonDone",
  not_mine: "dropReasonNotMine",
  duplicate: "dropReasonDuplicate",
  irrelevant: "dropReasonIrrelevant",
} as const satisfies Record<DropReason, string>;
