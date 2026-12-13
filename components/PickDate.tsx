"use client";

import { useRef, useTransition } from "react";
import { carryToDate } from "@/app/actions";

/**
 * "Pick a date" for a task left over at the end of the day: a labelled button that opens the
 * native date picker (days after today only) and moves the task there.
 */
export function PickDate({ id, min, label, title, ariaLabel, className }: { id: number; min: string; label: string; title: string; ariaLabel: string; className: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, start] = useTransition();
  const open = () => {
    const el = input.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus(); // no programmatic picker: the field itself takes over
    }
  };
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
        onChange={(e) => {
          const date = e.target.value;
          if (date) start(() => carryToDate(id, date));
        }}
        className="pointer-events-none absolute bottom-0 left-0 size-px opacity-0"
      />
    </span>
  );
}
