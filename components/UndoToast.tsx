"use client";

import { useEffect, useState, useTransition } from "react";
import { undoGiveUp } from "@/app/actions";
import { GAVE_UP_EVENT, type GaveUpDetail } from "./FollowUpActions";
import { useI18n } from "./I18n";

const SHOW_MS = 8000;

/** After "Give up": a short-lived "Gave up: <task> · Undo" above the tab bar. One per page. */
export function UndoToast() {
  const { t } = useI18n();
  const [last, setLast] = useState<GaveUpDetail | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const on = (e: Event) => setLast((e as CustomEvent<GaveUpDetail>).detail);
    window.addEventListener(GAVE_UP_EVENT, on);
    return () => window.removeEventListener(GAVE_UP_EVENT, on);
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
        {t("gaveUp")} {last.title}
      </span>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            await undoGiveUp(last.id, last.before);
            setLast(null);
          })
        }
        className="shrink-0 rounded-md px-2 py-1 font-medium text-accent hover:bg-ink/[0.06] pointer-coarse:py-2"
      >
        {t("undoGiveUp")}
      </button>
    </div>
  );
}
