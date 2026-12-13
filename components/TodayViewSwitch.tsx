"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { TODAY_VIEW_COOKIE, type TodayView } from "@/lib/today-view";
import { useI18n } from "./I18n";

/**
 * List / By project for Today's task lists: a macOS segmented control. The choice is kept in a
 * cookie, so the server renders the chosen view on the next load (no flash), as the appearance is.
 */
export function TodayViewSwitch({ initial }: { initial: TodayView }) {
  const { t } = useI18n();
  const router = useRouter();
  const [view, setView] = useState<TodayView>(initial);
  const choose = (next: TodayView) => {
    if (next === view) return;
    setView(next);
    document.cookie = `${TODAY_VIEW_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  };
  const options = [
    { value: "list" as const, label: t("list") },
    { value: "project" as const, label: t("groupProject") },
  ];
  return (
    <div role="radiogroup" aria-label={t("todayView")} className="flex rounded-md bg-ink/[0.06] p-0.5">
      {options.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={view === value}
          onClick={() => choose(value)}
          className={clsx(
            "inline-flex h-6 items-center rounded-[5px] px-2.5 text-[12px] font-medium whitespace-nowrap transition-colors pointer-coarse:h-8",
            view === value ? "bg-segment text-ink shadow-btn" : "text-ink-2 hover:text-ink",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
