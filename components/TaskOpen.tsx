"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

/** Opens the task drawer by setting ?task=<id> on the current page. */
export function useOpenTask() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  return useCallback(
    (id: number | null) => {
      const sp = new URLSearchParams(params.toString());
      if (id === null) sp.delete("task");
      else sp.set("task", String(id));
      const qs = sp.toString();
      router.push(qs ? `${path}?${qs}` : path, { scroll: false });
    },
    [router, path, params],
  );
}

export function TaskOpen({ id, className, children }: { id: number; className?: string; children: React.ReactNode }) {
  const open = useOpenTask();
  return (
    <div
      role="button"
      tabIndex={0}
      data-task-id={id}
      className={className}
      onClick={() => open(id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open(id);
        }
      }}
    >
      {children}
    </div>
  );
}
