"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import clsx from "clsx";
import { ListFilter, X } from "lucide-react";
import { taskMatches } from "@/lib/task-filter";
import { useI18n } from "./I18n";

// What is typed in the filter, shared by the field, the board and the "nothing matches" line.
let query = "";
const listeners = new Set<() => void>();
function setQuery(q: string) {
  if (q === query) return;
  query = q;
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** The current filter text ("" on the server and until something is typed). */
export function useTaskFilter(): string {
  return useSyncExternalStore(subscribe, () => query, () => "");
}

const count = (q: string, index: Record<number, string>) => Object.values(index).filter((text) => taskMatches(q, text)).length;

/**
 * The filter field of the Tasks page. `index` holds the searched text (title, notes, waiting on)
 * of every task the page renders. List rows come from the server, so they are hidden in place:
 * each row inside `[data-task-lists]` whose task does not match, and each `[data-filter-group]`
 * (a section) left with no row. The board filters its own cards (useTaskFilter). Esc clears, a
 * second Esc leaves the field; J/K and the other keys never fire while typing here.
 */
export function TaskFilter({ index }: { index: Record<number, string> }) {
  const { t } = useI18n();
  const q = useTaskFilter();
  const input = useRef<HTMLInputElement>(null);
  const active = q.trim().length > 0;

  // After every render, so rows that a refresh brought in are filtered too.
  useEffect(() => {
    for (const root of document.querySelectorAll<HTMLElement>("[data-task-lists]")) {
      for (const el of root.querySelectorAll<HTMLElement>("li [data-task-id]")) {
        const row = el.closest("li");
        const text = index[Number(el.dataset.taskId)];
        // A row the index does not know (it arrived this instant) stays visible.
        if (row) row.hidden = text !== undefined && !taskMatches(q, text);
      }
      for (const group of root.querySelectorAll<HTMLElement>("[data-filter-group]")) {
        group.hidden = active && !group.querySelector("li:not([hidden]) [data-task-id]");
      }
    }
  });
  // Leaving the page drops the filter and un-hides what it hid.
  useEffect(
    () => () => {
      setQuery("");
      for (const el of document.querySelectorAll<HTMLElement>("[data-task-lists] [hidden]")) el.hidden = false;
    },
    [],
  );

  const total = Object.keys(index).length;
  return (
    // No gap while the count is empty, so on a phone the field is as wide as quick add under it.
    <div className="flex items-center max-sm:order-last max-sm:w-full">
      <p role="status" className={clsx("text-[12px] leading-4 whitespace-nowrap text-ink-3 tabular-nums max-sm:order-last", active && "mr-2 max-sm:mr-0 max-sm:ml-2")}>
        {active ? t("filterCount").replace("{n}", String(count(q, index))).replace("{total}", String(total)) : ""}
      </p>
      <div className="relative w-44 max-sm:w-full max-sm:flex-1">
        <ListFilter className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
        <input
          ref={input}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          value={q}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            if (q) setQuery("");
            else e.currentTarget.blur();
          }}
          placeholder={t("taskFilter")}
          aria-label={t("taskFilterLabel")}
          title={t("taskFilterLabel")}
          className="h-7 w-full rounded-md bg-ink/[0.06] pr-7 pl-7 text-[13px] text-ink transition-colors placeholder:text-ink-3 hover:bg-ink/[0.08] focus:bg-panel pointer-coarse:h-9 pointer-coarse:text-[14px]"
        />
        {q && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              input.current?.focus();
            }}
            aria-label={t("filterClear")}
            title={t("filterClear")}
            className="absolute top-1/2 right-0.5 grid size-6 -translate-y-1/2 place-items-center rounded-md text-ink-3 hover:bg-ink/[0.06] hover:text-ink pointer-coarse:size-9 pointer-coarse:right-0"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}

/** "Nothing matches …" above the lists or the board, with a way out. */
export function TaskFilterEmpty({ index }: { index: Record<number, string> }) {
  const { t } = useI18n();
  const q = useTaskFilter();
  if (!q.trim() || count(q, index) > 0) return null;
  return (
    <p className="text-[13px] text-ink-3">
      {t("filterNone").replace("{q}", q.trim())}{" "}
      <button type="button" onClick={() => setQuery("")} className="text-accent hover:underline pointer-coarse:py-2">
        {t("filterClear")}
      </button>
    </p>
  );
}
