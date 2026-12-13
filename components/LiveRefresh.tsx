"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/** How often the open, visible app asks whether anything changed. */
const POLL_MS = 30_000;

const editing = () => !!document.activeElement?.closest("input, textarea, select, [contenteditable]");

/**
 * Keeps the open app current when something else changes the data: a task Claude adds over MCP,
 * a /sync run, the Stop hook. While the window is visible it polls a cheap change stamp
 * (/api/changes, lib/db.ts changeStamp) every 30 s and right away when the window comes back to
 * the front, and calls router.refresh() only when the stamp differs from the one this page was
 * rendered with. router.refresh() re-renders the server components and keeps client state and
 * scroll, so an open drawer or palette stays open. While you type in a field it waits until you
 * leave it.
 */
export function LiveRefresh({ stamp }: { stamp: string }) {
  const router = useRouter();
  const shown = useRef(stamp);
  // Every server render (own actions included) brings the stamp it was made with.
  useEffect(() => {
    shown.current = stamp;
  }, [stamp]);

  useEffect(() => {
    let busy = false;
    let waiting = false; // a change arrived while typing

    const refresh = () => {
      if (editing()) {
        waiting = true;
        return;
      }
      waiting = false;
      router.refresh();
    };

    const check = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const res = await fetch("/api/changes", { cache: "no-store" });
        if (!res.ok) return;
        const { stamp: latest } = (await res.json()) as { stamp: string };
        if (latest !== shown.current) {
          shown.current = latest; // don't refresh twice for the same change
          refresh();
        }
      } catch {
        // server restarting or asleep: try again on the next tick
      } finally {
        busy = false;
      }
    };

    const onVisible = () => document.visibilityState === "visible" && check();
    const onFocusOut = () => setTimeout(() => waiting && refresh(), 0);
    const timer = setInterval(check, POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, [router]);

  return null;
}
