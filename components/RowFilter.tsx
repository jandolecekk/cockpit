"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ListFilter, X } from "lucide-react";
import { matchesQuery } from "@/lib/entity-edit";

/**
 * A filter box over rows the server rendered: every element with `data-filter-text` inside is
 * shown only while its text matches what is typed (all words, accents and case ignored), and a
 * `data-filter-group` (a section) hides once none of its rows is left. The rows stay in the page,
 * so nothing is fetched and a live refresh keeps the filter. Esc clears; the field keeps the focus.
 */
export function RowFilter({
  label,
  none,
  clear,
  count,
  children,
  className,
}: {
  /** Placeholder and accessible name of the field. */
  label: string;
  /** "Nothing matches “{q}”." */
  none: string;
  clear: string;
  /** "{n} of {total}", announced and shown next to the field while a filter is on. */
  count: string;
  children: React.ReactNode;
  className?: string;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [shown, setShown] = useState<{ n: number; total: number } | null>(null);

  // After every render: rows that arrived with a refresh are filtered too.
  useEffect(() => {
    const root = box.current;
    if (!root) return;
    const rows = [...root.querySelectorAll<HTMLElement>("[data-filter-text]")];
    let n = 0;
    for (const row of rows) {
      const on = matchesQuery(q, row.dataset.filterText || "");
      row.hidden = !on;
      if (on) n++;
    }
    for (const group of root.querySelectorAll<HTMLElement>("[data-filter-group]")) {
      group.hidden = !!q.trim() && !group.querySelector("[data-filter-text]:not([hidden])");
    }
    setShown((s) => (s?.n === n && s.total === rows.length ? s : { n, total: rows.length }));
  });

  const active = q.trim().length > 0;
  const reset = () => {
    setQ("");
    input.current?.focus();
  };

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="relative w-full max-w-xs">
          <ListFilter className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
          <input
            ref={input}
            id={id}
            type="text"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape" || !q) return;
              e.preventDefault();
              e.stopPropagation();
              setQ("");
            }}
            placeholder={label}
            aria-label={label}
            className="h-8 w-full rounded-lg bg-panel-2 pr-8 pl-8 text-[14px] text-ink transition-colors placeholder:text-ink-3 hover:bg-panel-3/70 focus:bg-panel pointer-coarse:h-10"
          />
          {q && (
            <button
              type="button"
              onClick={reset}
              aria-label={clear}
              title={clear}
              className="absolute top-1/2 right-1 grid size-6 -translate-y-1/2 place-items-center rounded-md text-ink-3 hover:bg-ink/[0.06] hover:text-ink pointer-coarse:size-9 pointer-coarse:right-0.5"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          )}
        </div>
        <p role="status" className="text-[12px] leading-4 text-ink-3 tabular-nums">
          {active && shown ? count.replace("{n}", String(shown.n)).replace("{total}", String(shown.total)) : ""}
        </p>
      </div>
      <div ref={box} className="contents">
        {children}
      </div>
      {active && shown?.n === 0 && (
        <p className="py-2.5 text-[13px] text-ink-3">
          {none.replace("{q}", q.trim())}{" "}
          <button type="button" onClick={reset} className="text-accent hover:underline pointer-coarse:py-2">
            {clear}
          </button>
        </p>
      )}
    </div>
  );
}
