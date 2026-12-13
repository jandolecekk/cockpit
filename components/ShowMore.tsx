"use client";

import { Children, useState } from "react";

/**
 * A list that shows its first `limit` rows and a "Show N more" button for the rest. The folded
 * rows are not in the page until asked for, so keyboard navigation (TriageKeys) never lands on a
 * row that cannot be seen. Stays open across live refreshes.
 */
export function ShowMore({
  limit,
  more,
  less,
  children,
}: {
  limit: number;
  /** Button text with the count already in it, e.g. "Show 4 more". */
  more: string;
  less: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rows = Children.toArray(children);
  const folded = rows.length > limit;
  return (
    <>
      <ul className="flex flex-col">{open || !folded ? rows : rows.slice(0, limit)}</ul>
      {folded && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="mt-1 ml-[30px] inline-flex min-h-6 items-center rounded text-[13px] text-accent hover:underline pointer-coarse:min-h-9"
        >
          {open ? less : more}
        </button>
      )}
    </>
  );
}
