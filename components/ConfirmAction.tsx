"use client";

import { useState, useTransition } from "react";
import clsx from "clsx";
import { quietButton } from "./styles";

/**
 * A button that asks before it acts, in place: the first click swaps it for the question with a
 * labelled confirm and Cancel (Esc cancels too). Cancel has the focus, so Enter or Space held a
 * moment too long never confirms, and a repeating key on the confirm button is ignored. For
 * actions that touch many rows at once.
 */
export function ConfirmAction({
  label,
  question,
  confirm,
  cancel,
  action,
}: {
  label: string;
  question: string;
  confirm: string;
  cancel: string;
  action: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, start] = useTransition();
  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className={quietButton}>
        {label}
      </button>
    );
  }
  return (
    <div
      role="group"
      aria-label={label}
      onKeyDown={(e) => e.key === "Escape" && setAsking(false)}
      className="flex flex-wrap items-center gap-x-3 gap-y-2"
    >
      <p className="text-[13px] leading-[18px] text-ink">{question}</p>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onKeyDown={(e) => e.repeat && e.preventDefault()}
          onClick={() =>
            start(async () => {
              await action();
              setAsking(false);
            })
          }
          className={clsx(quietButton, "[&]:text-danger disabled:opacity-60")}
        >
          {confirm}
        </button>
        <button type="button" autoFocus disabled={busy} onClick={() => setAsking(false)} className={quietButton}>
          {cancel}
        </button>
      </div>
    </div>
  );
}
