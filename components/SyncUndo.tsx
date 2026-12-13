"use client";

import { useTransition } from "react";
import { redoLastSync, undoLastSync } from "@/app/actions";
import { ConfirmAction } from "./ConfirmAction";
import { quietButton } from "./styles";

/** Announced after "Undo this sync", so the page's UndoToast can offer "Redo". */
export const SYNC_UNDONE_EVENT = "cockpit:sync-undone";
export type SyncUndoneDetail = { id: number };
/** Announced after a redo, so the toast can say how many tasks stayed as they are. */
export const SYNC_REDONE_EVENT = "cockpit:sync-redone";
export type SyncRedoneDetail = { stayed: number };

/** Redo the undo of a run and announce the outcome. Shared by the toast and the card. */
export async function redoAndAnnounce(id: number) {
  const done = await redoLastSync(id);
  if (done) window.dispatchEvent(new CustomEvent<SyncRedoneDetail>(SYNC_REDONE_EVENT, { detail: done }));
}

/**
 * "Undo this sync" on the Last sync card: asks first (the question says what will happen, with
 * counts), then undoes the run the card showed. Rendered only when that run can be undone.
 */
export function SyncUndo({ id, label, question, confirm, cancel }: { id: number; label: string; question: string; confirm: string; cancel: string }) {
  return (
    <ConfirmAction
      label={label}
      question={question}
      confirm={confirm}
      cancel={cancel}
      action={async () => {
        if (await undoLastSync(id)) window.dispatchEvent(new CustomEvent<SyncUndoneDetail>(SYNC_UNDONE_EVENT, { detail: { id } }));
      }}
    />
  );
}

/** "Redo" on the card of an undone sync: the same as the toast's, for after the toast is gone. */
export function SyncRedo({ id, label }: { id: number; label: string }) {
  const [busy, start] = useTransition();
  return (
    <button type="button" disabled={busy} onClick={() => start(() => redoAndAnnounce(id))} className={quietButton}>
      {label}
    </button>
  );
}
