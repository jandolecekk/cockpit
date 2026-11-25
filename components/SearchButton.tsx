"use client";

import { Search } from "lucide-react";

/** GitHub-style search field in the header; opens the command palette (same as ⌘K). */
export function SearchButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("cockpit:palette"))}
      aria-label={`${label} (⌘K)`}
      className="ml-auto flex h-8 items-center gap-2 rounded-md border border-line bg-panel px-2 text-[13px] text-ink-3 transition-colors hover:border-line-strong max-sm:w-8 max-sm:justify-center sm:w-64 md:ml-6 md:w-80"
    >
      <Search className="size-4 shrink-0" />
      <span className="hidden truncate sm:inline">{label}</span>
      <kbd className="ml-auto hidden rounded border border-line px-1 font-sans text-[11px] leading-4 sm:inline">⌘K</kbd>
    </button>
  );
}
