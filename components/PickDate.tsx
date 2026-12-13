"use client";

import { useRef, useState, useTransition } from "react";
import { carryToDate } from "@/app/actions";

/**
 * "Pick a date" for a task left over at the end of the day: a labelled button that opens the
 * native date picker (days after today only) and moves the task there. Where the browser cannot
 * open the picker from a button (no showPicker, or it refuses), the button gives way to a visible
 * date field in the row.
 */
export function PickDate({ id, min, label, title, ariaLabel, className }: { id: number; min: string; label: string; title: string; ariaLabel: string; className: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [inline, setInline] = useState(false);
  const [busy, start] = useTransition();
  const pick = (date: string) => {
    if (date && date >= min) start(() => carryToDate(id, date));
  };
  const open = () => {
    const el = input.current;
    if (el && typeof el.showPicker === "function") {
      try {
        el.showPicker();
        return;
      } catch {
        // refused (e.g. not allowed here): fall through to the visible field
      }
    }
    setInline(true);
  };
  if (inline) {
    return (
      <input
        type="date"
        min={min}
        autoFocus
        data-act="pick"
        disabled={busy}
        aria-label={ariaLabel}
        title={title}
        onChange={(e) => pick(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setInline(false)}
        className="h-6 rounded-md bg-panel px-1.5 text-[12px] text-ink ring-1 ring-line-strong/60 ring-inset pointer-coarse:h-9"
      />
    );
  }
  return (
    <span className="relative inline-flex">
      <button type="button" data-act="pick" title={title} aria-label={ariaLabel} disabled={busy} onClick={open} className={className}>
        {label}
      </button>
      <input
        ref={input}
        type="date"
        min={min}
        tabIndex={-1}
        aria-hidden
        onChange={(e) => pick(e.target.value)}
        className="pointer-events-none absolute bottom-0 left-0 size-px opacity-0"
      />
    </span>
  );
}
