"use client";

import { useTransition } from "react";
import { dropAllStale, dropStale } from "@/app/actions";
import type { StaleDrop } from "@/lib/stale";
import { ConfirmAction } from "./ConfirmAction";

/** Announced after a drop in "Old and undated", so the page's UndoToast can offer to take it back. */
export const STALE_DROPPED_EVENT = "cockpit:stale-dropped";
export type StaleDroppedDetail = { drops: StaleDrop[]; title?: string };

const announce = (detail: StaleDroppedDetail) => {
  if (detail.drops.length) window.dispatchEvent(new CustomEvent(STALE_DROPPED_EVENT, { detail }));
};

/** Drop on one old undated row (key X through TriageKeys). */
export function StaleDropButton({ id, title, label, className }: { id: number; title: string; label: string; className: string }) {
  const [busy, start] = useTransition();
  return (
    <button
      type="button"
      data-act="drop"
      title={`${label} (X)`}
      aria-label={`${label}: ${title}`}
      disabled={busy}
      onClick={() =>
        start(async () => {
          const before = await dropStale(id);
          announce({ drops: before ? [before] : [], title });
        })
      }
      className={className}
    >
      {label}
    </button>
  );
}

/** "Drop all older than 30 days (N)": asks first, then drops the rows that were on the page (`ids`). */
export function DropAllStale({ ids, label, question, confirm, cancel }: { ids: number[]; label: string; question: string; confirm: string; cancel: string }) {
  return (
    <ConfirmAction
      label={label}
      question={question}
      confirm={confirm}
      cancel={cancel}
      action={async () => announce({ drops: await dropAllStale(ids) })}
    />
  );
}
