"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { CheckSquare, FolderKanban, History, Network, Sun, Users } from "lucide-react";

const ICONS = {
  "/": Sun,
  "/tasks": CheckSquare,
  "/projects": FolderKanban,
  "/people": Users,
  "/graph": Network,
  "/timeline": History,
};

export function Nav({ items }: { items: { href: keyof typeof ICONS; label: string; badge?: number }[] }) {
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
      {items.map(({ href, label, badge }) => {
        const Icon = ICONS[href];
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={clsx(
              "flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition",
              active ? "bg-panel font-medium text-ink shadow-card" : "text-ink-2 hover:bg-panel/60 hover:text-ink",
            )}
          >
            <Icon className={clsx("size-4", active ? "text-accent" : "text-ink-3")} />
            <span>{label}</span>
            {!!badge && (
              <span className="ml-auto hidden rounded-full bg-accent px-1.5 text-[11px] font-semibold text-accent-ink tabular-nums md:inline">
                {badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
