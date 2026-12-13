"use client";

import { useEffect, useRef } from "react";
import { goPending } from "@/lib/keys";
import { ROW_KEYS } from "@/lib/shortcuts";

/**
 * Keyboard triage for a task list ("New from Claude", "Up next"): J/K move between rows, then
 * E keep, D already done, X drop, T today, S tomorrow, W by Friday, and on a waiting task whose
 * follow-up date has come R got a reply, N nudge again, Q give up, and when closing the day P pick a date, U no date: whichever buttons the row has. Enter opens (handled by the row itself). Active when focus is in the list; J or K from
 * anywhere on the page (outside inputs) jumps into the first list on the page. After an action
 * the next row gets focus once the list re-renders.
 *
 * It listens in the capture phase, before the global shortcuts (CommandPalette): a key it handles
 * is marked (preventDefault) so it never completes a "g" go-to, and while "g" is pending the next
 * letter is left to the go-to alone (g t goes to Tasks; it does not also plan the focused task).
 */
export function TriageKeys({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const pending = useRef<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // Rows a filter hid (the Tasks page) are not there for the keys either.
    const rows = () => [...el.querySelectorAll<HTMLElement>("[data-row]")].filter((r) => !r.hidden);
    const focusAt = (i: number) => {
      const r = rows();
      if (r.length) r[Math.max(0, Math.min(i, r.length - 1))].focus();
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable]")) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return; // drawer or palette open
      if (goPending()) return; // the second letter of "g + letter" belongs to the go-to
      const key = e.key.toLowerCase();
      const r = rows();
      const current = target.closest<HTMLElement>("[data-row]");
      const idx = current && el.contains(current) ? r.indexOf(current) : -1;

      if (key === "j" || key === "k") {
        if (!r.length) return;
        // From outside every list, only the first list on the page takes J/K.
        if (idx === -1 && (target.closest("[data-triage]") || document.querySelector("[data-triage]") !== el)) return;
        e.preventDefault();
        focusAt(idx === -1 ? 0 : idx + (key === "j" ? 1 : -1));
        return;
      }
      if (idx === -1) return;
      const act = ROW_KEYS[key]; // the shared list, lib/shortcuts.ts
      if (!act) return;
      const btn = r[idx].querySelector<HTMLButtonElement>(`[data-act="${act}"]`);
      if (!btn) return;
      e.preventDefault();
      pending.current = idx;
      btn.click();
    };

    // Refocus the row that took the place of the one just triaged.
    const mo = new MutationObserver(() => {
      if (pending.current === null) return;
      const i = pending.current;
      pending.current = null;
      focusAt(i);
    });
    mo.observe(el, { childList: true, subtree: true });
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      mo.disconnect();
    };
  }, []);

  return (
    <div ref={box} data-triage="">
      {children}
    </div>
  );
}
