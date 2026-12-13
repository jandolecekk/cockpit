"use client";

import { useState } from "react";
import { Check, Terminal } from "lucide-react";
import { startWork } from "@/app/actions";
import { copyText } from "./CopyCommand";
import { useI18n } from "./I18n";

/**
 * The drawer's primary action: copy the command that opens the agent on this task in the
 * project's folder, show it, and move the task to "in progress". The command is built on the
 * server (lib/agent.ts) and carries the task's number only, never its text.
 */
export function WorkOnTask({
  taskId,
  work,
  onStarted,
}: {
  taskId: number;
  work: { command: string; hasFolder: boolean; agent: string; templateProblem: string | null };
  onStarted: () => void;
}) {
  const { t } = useI18n();
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  return (
    <section className="flex flex-col gap-2 px-1">
      <button
        type="button"
        onClick={async () => {
          // Copy first: the clipboard needs the click itself.
          setState((await copyText(work.command)) ? "copied" : "manual");
          await startWork(taskId);
          onStarted();
        }}
        className="inline-flex h-8 items-center gap-2 self-start rounded-md bg-accent-fill px-3 text-[13px] font-medium text-accent-ink transition hover:brightness-110 pointer-coarse:h-10"
      >
        {state === "copied" ? <Check className="size-4" aria-hidden /> : <Terminal className="size-4" aria-hidden />}
        {t("workOn").replace("{x}", work.agent)}
      </button>
      {state !== "idle" && (
        <>
          <p role="status" className="text-[13px] leading-[18px] text-ink-2">
            {t(state === "copied" ? "workCopied" : "workCopyManual")}
            {!work.hasFolder && <span className="block text-ink-3">{t("workNoFolder")}</span>}
            {work.templateProblem && <span className="block text-warn">{t("workBadTemplate")}</span>}
          </p>
          <textarea
            readOnly
            rows={2}
            value={work.command}
            aria-label={t("workCommand")}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full resize-y rounded-lg bg-ink/[0.04] px-3 py-2 font-mono text-[12px] leading-[17px] break-all text-ink-2 outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          />
        </>
      )}
    </section>
  );
}
