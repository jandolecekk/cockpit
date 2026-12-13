"use client";

import { useEffect, useState, useTransition } from "react";
import { undoGiveUp, undoStaleDrop } from "@/app/actions";
import { GAVE_UP_EVENT, type GaveUpDetail } from "./FollowUpActions";
import { useI18n } from "./I18n";
import { STALE_DROPPED_EVENT, type StaleDroppedDetail } from "./StaleDrop";
import { redoLastSync } from "@/app/actions";
import { SYNC_UNDONE_EVENT, type SyncUndoneDetail } from "./SyncUndo";

const SHOW_MS = 8000;

type Last = { text: string; undo: () => Promise<unknown>; /** The button's text; default "Undo". */ label?: string };

/**
 * A short-lived "<what happened> · Undo" above the tab bar, one per page: after "Give up" on a
 * waiting task, and after a drop (one task or all older than 30 days) in the weekly review.
 * After "Undo this sync" on Today it offers "Redo" instead.
 */
export function UndoToast() {
  const { t } = useI18n();
  const [last, setLast] = useState<Last | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const gaveUp = (e: Event) => {
      const d = (e as CustomEvent<GaveUpDetail>).detail;
      setLast({ text: `${t("gaveUp")} ${d.title}`, undo: () => undoGiveUp(d.id, d.before) });
    };
    const dropped = (e: Event) => {
      const d = (e as CustomEvent<StaleDroppedDetail>).detail;
      if (!d.drops.length) return;
      const text = d.drops.length === 1 && d.title ? `${t("droppedOne")} ${d.title}` : t("droppedMany").replace("{n}", String(d.drops.length));
      setLast({ text, undo: () => undoStaleDrop(d.drops) });
    };
    const syncUndone = (e: Event) => {
      const d = (e as CustomEvent<SyncUndoneDetail>).detail;
      setLast({ text: t("syncUndoneToast"), undo: () => redoLastSync(d.id), label: t("syncRedo") });
    };
    window.addEventListener(GAVE_UP_EVENT, gaveUp);
    window.addEventListener(STALE_DROPPED_EVENT, dropped);
    window.addEventListener(SYNC_UNDONE_EVENT, syncUndone);
    return () => {
      window.removeEventListener(SYNC_UNDONE_EVENT, syncUndone);
      window.removeEventListener(GAVE_UP_EVENT, gaveUp);
      window.removeEventListener(STALE_DROPPED_EVENT, dropped);
    };
    // Once: the dictionary does not change while the page is open.
  }, []);

  useEffect(() => {
    if (!last) return;
    const timer = setTimeout(() => setLast(null), SHOW_MS);
    return () => clearTimeout(timer);
  }, [last]);

  if (!last) return null;
  return (
    <div
      role="status"
      className="glass fixed inset-x-3 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+64px)] z-40 mx-auto flex max-w-md items-center gap-3 rounded-xl px-4 py-2.5 text-[13px] text-ink shadow-lg lg:bottom-6"
    >
      <span className="min-w-0 flex-1 truncate">
        {last.text}
      </span>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            await last.undo();
            setLast(null);
          })
        }
        className="shrink-0 rounded-md px-2 py-1 font-medium text-accent hover:bg-ink/[0.06] pointer-coarse:py-2"
      >
        {last.label ?? t("undoGiveUp")}
      </button>
    </div>
  );
}
