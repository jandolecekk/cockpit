"use client";

import { useEffect, useRef } from "react";

/**
 * Keyboard triage for the "New from Claude" list: J/K move between rows, E keep, S tomorrow,
 * X drop, Enter opens (handled by the row itself). Active when focus is in the list; J or K
 * from anywhere on the page (outside inputs) jumps into it. After an action the next row gets
 * focus once the list re-renders.
 */
export function TriageKeys({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const pending = useRef<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const rows = () => [...el.querySelectorAll<HTMLElement>("[data-row]")];
    const focusAt = (i: number) => {
      const r = rows();
      if (r.length) r[Math.max(0, Math.min(i, r.length - 1))].focus();
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable]")) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return; // drawer or palette open
      const key = e.key.toLowerCase();
      const r = rows();
      const current = target.closest<HTMLElement>("[data-row]");
      const idx = current && el.contains(current) ? r.indexOf(current) : -1;

      if (key === "j" || key === "k") {
        if (!r.length) return;
        e.preventDefault();
        focusAt(idx === -1 ? 0 : idx + (key === "j" ? 1 : -1));
        return;
      }
      if (idx === -1) return;
      const act = { e: "keep", s: "snooze", x: "drop" }[key];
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
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      mo.disconnect();
    };
  }, []);

  return <div ref={box}>{children}</div>;
}
