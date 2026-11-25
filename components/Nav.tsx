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

type Item = { href: keyof typeof ICONS; label: string; badge?: number };

/** Sidebar on desktop, bottom tab bar on phones and tablets. */
export function Nav({ items }: { items: Item[] }) {
  const path = usePathname();
  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <>
      <nav aria-label="Main" className="hidden flex-col lg:flex">
        {items.map(({ href, label, badge }) => {
          const Icon = ICONS[href];
          const active = isActive(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={clsx(
                "relative flex h-9 items-center gap-3 rounded-md pr-2 pl-4 text-[14px] transition-colors",
                active ? "font-semibold text-ink" : "text-ink-2 hover:bg-panel-2/70 hover:text-ink",
              )}
            >
              {active && <span aria-hidden className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-accent" />}
              <Icon className={clsx("size-4", active ? "text-ink" : "text-ink-3")} strokeWidth={active ? 2.2 : 1.8} />
              <span>{label}</span>
              {!!badge && (
                <span className="ml-auto rounded bg-accent px-1.5 text-[11px] leading-[18px] font-semibold text-accent-ink tabular-nums">
                  {badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-panel/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <ul className="mx-auto grid max-w-xl grid-cols-6">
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
                  {active && <span aria-hidden className="absolute top-0 h-0.5 w-8 rounded-b bg-accent" />}
                  <span className="relative">
                    <Icon className="size-5" strokeWidth={active ? 2.2 : 1.8} />
                    {!!badge && (
                      <span className="absolute -top-1.5 -right-2.5 min-w-4 rounded bg-accent px-1 text-center text-[10px] leading-4 font-semibold text-accent-ink tabular-nums">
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
