"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { setDropReason, undoGiveUp, undoStaleDrop } from "@/app/actions";
import { DROP_REASONS, DROP_REASON_LABEL, type DropReason } from "@/lib/drop-reasons";
import { DROPPED_EVENT, type DroppedDetail } from "./DropAnnounce";
import { GAVE_UP_EVENT, type GaveUpDetail } from "./FollowUpActions";
import { useI18n } from "./I18n";
import { STALE_DROPPED_EVENT, type StaleDroppedDetail } from "./StaleDrop";

const SHOW_MS = 10_000;

type Last = {
  text: string;
  /** The dropped tasks: a reason picked in the toast is recorded for all of them. */
  ids: number[];
  /** Only drops that can be taken back: give up, and the drops in "Old and undated". */
  undo?: () => Promise<void>;
};

/**
 * A short-lived note above the tab bar after every drop, one for the whole app (app/layout.tsx):
 * "<what was dropped>" with the question why (four reasons, one click or the keys 1–4; optional,
 * the task is already dropped) and, after "Give up" on a waiting task and after a drop in the
 * weekly review (one task or all older than 30 days), Undo. A bulk drop gets one reason for all.
 */
export function UndoToast() {
  const { t } = useI18n();
  const [last, setLast] = useState<Last | null>(null);
  const [picked, setPicked] = useState<DropReason | null>(null);
  const [pending, start] = useTransition();
  const lastRef = useRef<Last | null>(null);
  lastRef.current = picked ? null : last;

  const show = (next: Last) => {
    setPicked(null);
    setLast(next);
  };
  const pick = (reason: DropReason) => {
    const cur = lastRef.current;
    if (!cur) return;
    setPicked(reason);
    // Not awaited by the UI: the choice shows at once, as the drop did.
    void setDropReason(cur.ids, reason);
  };

  useEffect(() => {
    const gaveUp = (e: Event) => {
      const d = (e as CustomEvent<GaveUpDetail>).detail;
      show({ text: `${t("gaveUp")} ${d.title}`, ids: [d.id], undo: () => undoGiveUp(d.id, d.before) });
    };
    const many = (n: number) => t("droppedMany").replace("{n}", String(n));
    const stale = (e: Event) => {
      const d = (e as CustomEvent<StaleDroppedDetail>).detail;
      if (!d.drops.length) return;
      const text = d.drops.length === 1 && d.title ? `${t("droppedOne")} ${d.title}` : many(d.drops.length);
      show({ text, ids: d.drops.map((x) => x.id), undo: () => undoStaleDrop(d.drops) });
    };
    const dropped = (e: Event) => {
      const d = (e as CustomEvent<DroppedDetail>).detail;
      if (!d.ids.length) return;
      show({ text: d.ids.length === 1 && d.title ? `${t("droppedOne")} ${d.title}` : many(d.ids.length), ids: d.ids });
    };
    // 1–4 pick a reason while the question is shown. Capture phase, and the key is consumed, so
    // no other shortcut sees it; never while typing or with a modifier.
    const onKey = (e: KeyboardEvent) => {
      if (!lastRef.current || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
      const reason = DROP_REASONS[["1", "2", "3", "4"].indexOf(e.key)];
      if (!reason) return;
      e.preventDefault();
      e.stopPropagation();
      pick(reason);
    };
    window.addEventListener(GAVE_UP_EVENT, gaveUp);
    window.addEventListener(STALE_DROPPED_EVENT, stale);
    window.addEventListener(DROPPED_EVENT, dropped);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener(GAVE_UP_EVENT, gaveUp);
      window.removeEventListener(STALE_DROPPED_EVENT, stale);
      window.removeEventListener(DROPPED_EVENT, dropped);
      window.removeEventListener("keydown", onKey, true);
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
      className="glass fixed inset-x-3 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+64px)] z-[45] mx-auto flex max-w-md flex-col gap-1.5 rounded-xl px-4 py-2.5 text-[13px] text-ink shadow-lg lg:bottom-6"
    >
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 truncate">{last.text}</span>
        {last.undo && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                await last.undo!();
                setLast(null);
              })
            }
            className="shrink-0 rounded-md px-2 py-1 font-medium text-accent hover:bg-ink/[0.06] pointer-coarse:py-2"
          >
            {t("undoGiveUp")}
          </button>
        )}
      </div>
      {picked ? (
        <p className="text-[12px] leading-4 text-ink-3">
          {t("dropReasonSaved")} {t(DROP_REASON_LABEL[picked])}
        </p>
      ) : (
        <div role="group" aria-label={t("dropWhy")} className="flex flex-wrap items-center gap-1.5">
          <span className="text-[12px] text-ink-3">{t("dropWhy")}</span>
          {DROP_REASONS.map((reason, i) => (
            <button
              key={reason}
              type="button"
              data-reason={reason}
              aria-keyshortcuts={String(i + 1)}
              onClick={() => pick(reason)}
              className="inline-flex h-6 items-center gap-1 rounded-md bg-ink/[0.06] px-2 text-[12px] font-medium whitespace-nowrap text-ink-2 transition-colors hover:bg-ink/[0.1] hover:text-ink pointer-coarse:h-9 pointer-coarse:px-3"
            >
              <kbd aria-hidden className="font-sans text-[11px] text-ink-3 pointer-coarse:hidden">
                {i + 1}
              </kbd>
              {t(DROP_REASON_LABEL[reason])}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
