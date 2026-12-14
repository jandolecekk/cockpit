"use client";

import { followUp } from "@/app/actions";
import type { GiveUpUndo } from "@/lib/waiting";
import { useI18n } from "./I18n";

export const GAVE_UP_EVENT = "cockpit:gave-up";
export type GaveUpDetail = { id: number; title: string; before: GiveUpUndo };

/**
 * Got a reply / Nudge again / Give up on a waiting task whose follow-up date has come. Labelled
 * buttons, keys in the tooltip (R, N, Q via TriageKeys). Give up announces itself so the page's
 * UndoToast can offer to take it back.
 */
export function FollowUpActions({
  task,
  className,
  primary,
  secondary,
  quiet,
}: {
  task: { id: number; title: string; due: string | null; waiting_on: string | null };
  className: string;
  primary: string;
  secondary: string;
  quiet: string;
}) {
  const { t } = useI18n();
  const actions = [
    { action: "reply", label: t("gotReply"), key: "R", cls: primary },
    { action: "nudge", label: t("nudgeAgain"), key: "N", cls: secondary },
    { action: "giveup", label: t("giveUp"), key: "Q", cls: quiet },
  ];
  const announce = () => {
    const detail: GaveUpDetail = { id: task.id, title: task.title, before: { due: task.due, waiting_on: task.waiting_on } };
    window.dispatchEvent(new CustomEvent(GAVE_UP_EVENT, { detail }));
  };
  return (
    <div className={className}>
      {actions.map(({ action, label, key, cls }) => (
        <form key={action} action={followUp} onSubmit={action === "giveup" ? announce : undefined}>
          <input type="hidden" name="id" value={task.id} />
          <input type="hidden" name="action" value={action} />
          <button
            data-act={action}
            // The default action: accent label, filled only on the row the keyboard is on (app/globals.css).
            data-default={action === "reply" ? "" : undefined}
            title={`${label} (${key})`}
            aria-label={`${label}: ${task.title}`}
            className={cls}
          >
            {label}
          </button>
        </form>
      ))}
    </div>
  );
}
