"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import clsx from "clsx";

/** Clipboard API first; the old execCommand route where it is not allowed (some embedded browsers). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

/** A shell command as a small secondary button, copied with one click (e.g. to resume a Claude Code session). */
export function CopyCommand({ command, label, copied: copiedLabel, className }: { command: string; label: string; copied: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  // No clipboard access: show the whole command selected, ready for ⌘C.
  if (failed)
    return (
      <input
        readOnly
        autoFocus
        value={command}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => setFailed(false)}
        aria-label={label}
        className={clsx("h-6 w-full max-w-md rounded-md bg-panel px-2 font-mono text-[12px] text-ink ring-2 ring-accent/50 outline-none ring-inset", className)}
      />
    );
  return (
    <button
      type="button"
      title={command}
      aria-label={`${label}: ${command}`}
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!(await copyText(command))) return setFailed(true);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className={clsx(
        "inline-flex h-6 max-w-full items-center gap-1.5 rounded-md bg-panel px-2 text-[12px] font-medium text-ink-2 shadow-btn ring-1 ring-line-strong/60 transition-colors ring-inset hover:bg-panel-3 hover:text-ink pointer-coarse:h-9 pointer-coarse:px-3",
        className,
      )}
    >
      {copied ? <Check className="size-3 shrink-0 text-ok" /> : <Copy className="size-3 shrink-0" />}
      <span className="truncate font-mono">{copied ? copiedLabel : label}</span>
    </button>
  );
}
