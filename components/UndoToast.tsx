"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { setDropReason, undoGiveUp, undoStaleDrop } from "@/app/actions";
import { DROP_REASONS, DROP_REASON_LABEL, type DropReason } from "@/lib/drop-reasons";
import { DROPPED_EVENT, type DroppedDetail } from "./DropAnnounce";
import { GAVE_UP_EVENT, type GaveUpDetail } from "./FollowUpActions";
import { useI18n } from "./I18n";
import { STALE_DROPPED_EVENT, type StaleDroppedDetail } from "./StaleDrop";
import { pluralForm } from "@/lib/ui-format";
import { SYNC_REDONE_EVENT, SYNC_UNDONE_EVENT, redoAndAnnounce, type SyncRedoneDetail, type SyncUndoneDetail } from "./SyncUndo";

const SHOW_MS = 10_000;

type Last = {
  text: string;
  /** The dropped tasks: a reason picked in the toast is recorded for all of them. Absent: no question (not a drop). */
  ids?: number[];
  /** Only what can be taken back: give up, the drops in "Old and undated", an undone sync. Absent: the toast only says what happened. */
  undo?: () => Promise<unknown>;
  /** The button's text; default "Undo". */
  label?: string;
};

/**
 * A short-lived note above the tab bar, one for the whole app (app/layout.tsx). After every drop:
 * "<what was dropped>" with the question why (four reasons, one click or the keys 1–4; optional,
 * the task is already dropped) and, after "Give up" on a waiting task and after a drop in the
 * weekly review (one task or all older than 30 days), Undo. A bulk drop gets one reason for all.
 * After "Undo this sync" on Today it offers "Redo" instead, and after a redo it says that the sync
 * is back and how many tasks stayed as they are (changed since the undo), with no button.
 *
 * It goes away 10 seconds after it appeared, but not while the pointer is over it or the focus is
 * in it (then the 10 seconds start again when it is left). When it goes, or its buttons do, with
 * the focus inside, the focus returns to where it was before. The keys 1–4 are left alone while a
 * modal dialog is open (drawer, command palette) and while typing. What was saved is said only
 * once the server answered: the reason, or that nothing was saved (the task is no longer dropped).
 */
export function UndoToast() {
  const { t } = useI18n();
  const [last, setLast] = useState<Last | null>(null);
  // The answer to "why": being saved, saved, or not saved (the drop was taken back meanwhile, or the request failed).
  const [answer, setAnswer] = useState<{ reason: DropReason; state: "saving" | "saved" | "lost" } | null>(null);
  const [held, setHeld] = useState(false); // pointer over it or focus in it: don't close
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  const cameFrom = useRef<HTMLElement | null>(null);
  const lastRef = useRef<Last | null>(null);
  lastRef.current = answer || !last?.ids?.length ? null : last; // the question is open

  /** Before the focused control goes away: give the focus back to where it was. */
  const restoreFocus = () => {
    const el = cameFrom.current;
    cameFrom.current = null;
    if (!box.current?.contains(document.activeElement)) return;
    if (el?.isConnected) el.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
  };
  const close = () => {
    restoreFocus();
    setHeld(false);
    setLast(null);
  };
  const show = (next: Last) => {
    setAnswer(null);
    setLast(next);
  };
  const pick = async (reason: DropReason) => {
    const cur = lastRef.current;
    if (!cur?.ids?.length) return;
    restoreFocus(); // the four buttons are about to be replaced by a line of text
    setHeld(!!box.current?.matches(":hover"));
    setAnswer({ reason, state: "saving" });
    let saved = 0;
    try {
      saved = await setDropReason(cur.ids, reason);
    } catch {
      saved = 0;
    }
    // Unless another drop took the toast over meanwhile.
    setAnswer((a) => (a && a.reason === reason && a.state === "saving" ? { reason, state: saved > 0 ? "saved" : "lost" } : a));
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
    // no other shortcut sees it; never while typing, with a modifier, or under a modal dialog
    // (drawer, command palette), as in TriageKeys.
    const onKey = (e: KeyboardEvent) => {
      if (!lastRef.current || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const reason = DROP_REASONS[["1", "2", "3", "4"].indexOf(e.key)];
      if (!reason) return;
      e.preventDefault();
      e.stopPropagation();
      void pick(reason);
    };
    const syncUndone = (e: Event) => {
      const d = (e as CustomEvent<SyncUndoneDetail>).detail;
      show({ text: t("syncUndoneToast"), undo: () => redoAndAnnounce(d.id), label: t("syncRedo") });
    };
    const syncRedone = (e: Event) => {
      const d = (e as CustomEvent<SyncRedoneDetail>).detail;
      show({ text: d.stayed > 0 ? pluralForm(t("syncRedoneStayed"), d.stayed) : t("syncRedone") });
    };
    window.addEventListener(GAVE_UP_EVENT, gaveUp);
    window.addEventListener(STALE_DROPPED_EVENT, stale);
    window.addEventListener(DROPPED_EVENT, dropped);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener(SYNC_UNDONE_EVENT, syncUndone);
    window.addEventListener(SYNC_REDONE_EVENT, syncRedone);
    return () => {
      window.removeEventListener(SYNC_REDONE_EVENT, syncRedone);
      window.removeEventListener(SYNC_UNDONE_EVENT, syncUndone);
      window.removeEventListener(GAVE_UP_EVENT, gaveUp);
      window.removeEventListener(STALE_DROPPED_EVENT, stale);
      window.removeEventListener(DROPPED_EVENT, dropped);
      window.removeEventListener("keydown", onKey, true);
    };
    // Once: the dictionary does not change while the page is open.
  }, []);

  // Counts from the drop, and again from the moment the pointer or the focus leaves the toast.
  useEffect(() => {
    if (!last || held) return;
    const timer = setTimeout(close, SHOW_MS);
    return () => clearTimeout(timer);
  }, [last, held]);

  if (!last) return null;
  return (
    <div
      ref={box}
      role="status"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(!!box.current?.contains(document.activeElement))}
      onFocus={(e) => {
        // Coming in from outside: remember where from.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) cameFrom.current = e.relatedTarget as HTMLElement | null;
        setHeld(true);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHeld(e.currentTarget.matches(":hover"));
      }}
      className="glass fixed inset-x-3 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+64px)] z-[45] mx-auto flex max-w-md flex-col gap-1.5 rounded-xl px-4 py-2.5 text-[13px] text-ink shadow-lg lg:bottom-6"
    >
      <div className="flex items-center gap-3">
        {/* A toast with no button is a short report: it may wrap instead of being cut. */}
        <span className={last.undo ? "min-w-0 flex-1 truncate" : "min-w-0 flex-1"}>{last.text}</span>
        {last.undo && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                await last.undo?.();
                restoreFocus();
                setHeld(false);
                // Keep a toast the action itself put up (the report after a redo).
                setLast((now) => (now === last ? null : now));
              })
            }
            className="shrink-0 rounded-md px-2 py-1 font-medium text-accent hover:bg-ink/[0.06] pointer-coarse:py-2"
          >
            {last.label ?? t("undoGiveUp")}
          </button>
        )}
      </div>
      {!last.ids?.length ? null : answer ? (
        <p aria-busy={answer.state === "saving"} className={answer.state === "lost" ? "text-[12px] leading-4 text-warn" : "text-[12px] leading-4 text-ink-3"}>
          {answer.state === "saving" ? "…" : answer.state === "saved" ? `${t("dropReasonSaved")} ${t(DROP_REASON_LABEL[answer.reason])}` : t("dropReasonNotSaved")}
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
              onClick={() => void pick(reason)}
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
