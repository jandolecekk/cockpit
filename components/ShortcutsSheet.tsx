"use client";

import { useEffect, useId, useRef, useState } from "react";
import { globalKeyBlocked, openModals } from "@/lib/keys";
import { SHORTCUTS } from "@/lib/shortcuts";
import { useI18n } from "./I18n";
import { quietButton } from "./styles";

/** Ask the sheet to open (the command palette's "Keyboard shortcuts"). */
export const SHORTCUTS_EVENT = "cockpit:shortcuts";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The shortcuts sheet: every key of the app grouped by where it works, read from the one list in
 * lib/shortcuts.ts. Opens with "?" (not while typing in a field, nor while another dialog or the
 * palette is open: lib/keys.ts) and from the command palette,
 * which is the way in on a phone. A native modal <dialog>: focus stays inside, Esc and a click
 * outside close it, and focus returns to where it was.
 */
export function ShortcutsSheet() {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]")) return;
      // Never on top of another dialog or the palette (over the task drawer it is fine).
      if (globalKeyBlocked("shortcuts", openModals(document))) return;
      e.preventDefault();
      setOpen(true);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(SHORTCUTS_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(SHORTCUTS_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      // Marked as a modal only while open: the row keys (TriageKeys) stand aside when they find one.
      role={open ? "dialog" : undefined}
      aria-modal={open ? "true" : undefined}
      aria-labelledby={titleId}
      onClose={() => setOpen(false)}
      onClick={(e) => e.target === e.currentTarget && setOpen(false)}
      // Esc closes this sheet only, not the task drawer that may be open under it.
      onKeyDown={(e) => e.key === "Escape" && e.stopPropagation()}
      className="glass m-auto max-h-[calc(100dvh-1.5rem)] w-[min(680px,calc(100vw-1.5rem))] overflow-hidden rounded-2xl p-0 text-ink backdrop:bg-[var(--scrim)]"
    >
      {open && (
        <div className="flex max-h-[calc(100dvh-1.5rem)] flex-col">
          <h2 id={titleId} className="px-5 pt-4 pb-1 text-[17px] leading-[22px] font-semibold tracking-[-0.01em]">
            {t("kbTitle")}
          </h2>
          {/* Scrolls on its own, with the keyboard too. */}
          <div tabIndex={0} role="group" aria-labelledby={titleId} className="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-4 outline-none">
            <div className="gap-x-10 sm:columns-2">
              {SHORTCUTS.map((scope) => (
                <section key={scope.id} className="mb-5 break-inside-avoid">
                  <h3 className="pb-1 text-[13px] leading-[18px] font-semibold text-ink">{scope.title.map((k) => t(k)).join(" · ")}</h3>
                  <dl>
                    {scope.items.map((s) => (
                      <div key={s.keys.join(" ")} className="flex items-baseline gap-3 border-b border-line py-1.5 last:border-transparent">
                        <dt className="min-w-0 flex-1 text-[13px] leading-[18px] text-ink-2">{cap(t(s.label))}</dt>
                        <dd className="flex shrink-0 items-center gap-1">
                          {s.keys.map((k) => (
                            <kbd key={k} className="min-w-5 rounded-[5px] bg-ink/[0.06] px-1.5 py-0.5 text-center font-sans text-[11px] leading-[14px] whitespace-nowrap text-ink-2">
                              {k}
                            </kbd>
                          ))}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
            <p className="text-[12px] leading-[18px] text-ink-3">{t("kbRowsNote")}</p>
          </div>
          <footer className="flex justify-end border-t border-line px-5 py-3">
            <button type="button" autoFocus onClick={() => setOpen(false)} className={quietButton}>
              {t("close")}
            </button>
          </footer>
        </div>
      )}
    </dialog>
  );
}
