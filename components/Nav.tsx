"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { CalendarRange, CheckSquare, FolderKanban, History, Network, Sun, Users } from "lucide-react";

const ICONS = {
  "/": Sun,
  "/tasks": CheckSquare,
  "/projects": FolderKanban,
  "/review": CalendarRange,
  "/people": Users,
  "/graph": Network,
  "/timeline": History,
};

type Item = { href: keyof typeof ICONS; label: string; badge?: number };

/** Sidebar on desktop, bottom tab bar on phones and tablets. */
export function Nav({ items }: { items: Item[] }) {
  const path = usePathname();
  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <>
      <nav aria-label="Main" className="hidden flex-col gap-0.5 pl-2 lg:flex">
        {items.map(({ href, label, badge }) => {
          const Icon = ICONS[href];
          const active = isActive(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={clsx(
                "relative flex h-8 items-center gap-2 rounded-md px-2 text-[14px] text-ink transition-colors",
                active ? "bg-panel-3 font-semibold" : "hover:bg-panel-2",
              )}
            >
              {active && <span aria-hidden className="absolute inset-y-1 -left-2 w-1 rounded-full bg-accent" />}
              <Icon className="size-4 text-ink-3" strokeWidth={2} />
              <span>{label}</span>
              {!!badge && (
                <span className="ml-auto min-w-5 rounded-full bg-accent px-1.5 text-center text-[12px] leading-5 font-medium text-accent-ink tabular-nums">
                  {badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-panel-2 pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="mx-auto grid max-w-xl grid-cols-7">
          {items.map(({ href, label, badge }) => {
            const Icon = ICONS[href];
            const active = isActive(href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={clsx(
                    "relative flex h-14 flex-col items-center justify-center gap-1 text-[10.5px] leading-none",
                    active ? "font-semibold text-ink" : "text-ink-3",
                  )}
                >
                  {active && <span aria-hidden className="absolute top-0 h-0.5 w-10 rounded-b bg-accent" />}
                  <span className="relative">
                    <Icon className="size-5" strokeWidth={2} />
                    {!!badge && (
                      <span className="absolute -top-1.5 -right-2.5 min-w-4 rounded-full bg-accent px-1 text-center text-[10px] leading-4 font-semibold text-accent-ink tabular-nums">
                        {badge}
                      </span>
                    )}
                  </span>
                  <span className="max-w-full truncate px-0.5">{label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
