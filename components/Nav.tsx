"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { CalendarRange, CheckCircle2, Clock, FolderClosed, History, Network, Search, Settings, Sun, Users } from "lucide-react";
import { leaveBlocked } from "@/lib/leave-guard";
import { projectColor } from "@/lib/ui-format";
import type { Theme } from "@/lib/theme";
import { Appearance } from "./Appearance";
import { Version, type VersionInfo } from "./Version";
import { useI18n } from "./I18n";

const ICONS = {
  "/": Sun,
  "/tasks": CheckCircle2,
  "/projects": FolderClosed,
  "/review": CalendarRange,
  "/time": Clock,
  "/people": Users,
  "/graph": Network,
  "/timeline": History,
};

type Item = { href: keyof typeof ICONS; label: string; badge?: number };
type Group = { title?: string; items: Item[] };
type ProjectItem = { slug: string; name: string; count: number };

const CONTEXT = ["/projects", "/people", "/graph", "/timeline"] as const;

/** Phones and tablets: Projects / People / Graph / Timeline as a segmented control on those pages. */
export function ContextSwitcher({ labels }: { labels: Record<(typeof CONTEXT)[number], string> }) {
  const path = usePathname();
  const { t } = useI18n();
  if (!CONTEXT.some((c) => path.startsWith(c))) return null;
  return (
    <nav aria-label={t("navContext")} className="mb-5 flex rounded-md bg-ink/[0.06] p-0.5 lg:hidden">
      {CONTEXT.map((href) => {
        const active = path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={clsx(
              "flex h-8 flex-1 items-center justify-center rounded-[5px] text-[13px] font-medium transition-colors",
              active ? "bg-segment text-ink shadow-btn" : "text-ink-3 hover:text-ink",
            )}
          >
            {labels[href]}
          </Link>
        );
      })}
    </nav>
  );
}

/** A page with unsaved changes (Settings) asks before a link leaves it. */
const askFirst = (href: string) => (e: { preventDefault: () => void }) => {
  if (leaveBlocked(href)) e.preventDefault();
};

const openPalette = () => window.dispatchEvent(new Event("cockpit:palette"));

/**
 * Sidebar on desktop (search, sections, active projects with their open counts, as in Reminders);
 * a five-tab bar on phones and tablets: Today, Tasks, Week, Projects and Search. People, Graph and
 * Timeline stay one click away on desktop and in the ⌘K palette everywhere. Settings sits at the
 * foot of the sidebar, above the appearance switch; on a phone it is in the palette (the Search
 * tab) and beside the version at the foot of every page.
 */
export function Nav({
  groups,
  projects,
  projectsTitle,
  searchLabel,
  theme,
  version,
}: {
  theme: Theme;
  version: VersionInfo;
  groups: Group[];
  projects: ProjectItem[];
  projectsTitle: string;
  searchLabel: string;
}) {
  const path = usePathname();
  const { t } = useI18n();
  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const items = groups.flatMap((g) => g.items);
  // On phones the Projects tab stands for the whole Context group (ContextSwitcher moves between them).
  const tabActive = (href: string) =>
    href === "/projects" ? CONTEXT.some((c) => path.startsWith(c)) : isActive(href);
  const tabs = (["/", "/tasks", "/review", "/projects"] as const).map((h) => items.find((i) => i.href === h)!).filter(Boolean);
  return (
    <>
      {/* A floating glass sidebar, inset from the window edges as in macOS 26. */}
      <aside className="hidden w-64 shrink-0 lg:block">
        <div className="glass sticky top-2 m-2 flex h-[calc(100vh-1rem)] flex-col gap-5 overflow-y-auto rounded-2xl px-3 pt-4 pb-3">
        <button
          type="button"
          onClick={openPalette}
          aria-label={`${searchLabel} (⌘K)`}
          className="flex h-7 items-center gap-1.5 rounded-md bg-ink/[0.06] px-2 text-[13px] text-ink-3 transition-colors hover:bg-ink/[0.09]"
        >
          <Search className="size-3.5 shrink-0" aria-hidden />
          <span>{searchLabel}</span>
          <kbd className="ml-auto font-sans text-[11px] text-ink-3">⌘K</kbd>
        </button>

        {groups.map((g, gi) => (
          <nav key={gi} aria-label={g.title ?? "Main"} className="flex flex-col gap-px">
            {g.title && <h2 className="px-2 pb-1 text-[11px] font-semibold text-ink-3">{g.title}</h2>}
            {g.items.map(({ href, label, badge }) => {
              const Icon = ICONS[href];
              const active = isActive(href);
              return (
                <Link
                  key={href}
                  href={href}
                  onNavigate={askFirst(href)}
                  aria-current={active ? "page" : undefined}
                  className={clsx(
                    "flex h-7 items-center gap-2 rounded-md px-2 text-[13px] text-ink transition-colors",
                    active ? "bg-ink/[0.08] font-medium" : "hover:bg-ink/[0.05]",
                  )}
                >
                  <Icon className={clsx("size-4", active ? "text-accent" : "text-ink-3")} strokeWidth={1.75} aria-hidden />
                  <span>{label}</span>
                  {!!badge && (
                    <span className="ml-auto min-w-5 rounded-full bg-accent-fill px-1.5 text-center text-[11px] leading-[18px] font-semibold text-accent-ink tabular-nums">
                      {badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        ))}

        {projects.length > 0 && (
          <nav aria-label={projectsTitle} className="flex flex-col gap-px">
            <h2 className="px-2 pb-1 text-[11px] font-semibold text-ink-3">{projectsTitle}</h2>
            {projects.map((p) => {
              const active = path === `/projects/${p.slug}`;
              return (
                <Link
                  key={p.slug}
                  href={`/projects/${p.slug}`}
                  onNavigate={askFirst(`/projects/${p.slug}`)}
                  aria-current={active ? "page" : undefined}
                  className={clsx(
                    "flex h-7 items-center gap-2 rounded-md px-2 text-[13px] text-ink transition-colors",
                    active ? "bg-ink/[0.08] font-medium" : "hover:bg-ink/[0.05]",
                  )}
                >
                  <span aria-hidden className="grid size-4 place-items-center">
                    <span className="size-2.5 rounded-full" style={{ background: projectColor(p.slug) }} />
                  </span>
                  <span className="truncate">{p.name}</span>
                  {p.count > 0 && <span className="ml-auto text-[12px] text-ink-3 tabular-nums">{p.count}</span>}
                </Link>
              );
            })}
          </nav>
        )}
          <div className="mt-auto pt-2">
            <Link
              href="/settings"
              onNavigate={askFirst("/settings")}
              aria-current={isActive("/settings") ? "page" : undefined}
              className={clsx(
                "mb-2 flex h-7 items-center gap-2 rounded-md px-2 text-[13px] text-ink transition-colors",
                isActive("/settings") ? "bg-ink/[0.08] font-medium" : "hover:bg-ink/[0.05]",
              )}
            >
              <Settings className={clsx("size-4", isActive("/settings") ? "text-accent" : "text-ink-3")} strokeWidth={1.75} aria-hidden />
              <span>{t("settings")}</span>
            </Link>
            <Appearance initial={theme} />
            <Version {...version} className="px-2 pt-2" />
          </div>
        </div>
      </aside>

      {/* A floating glass tab bar, as in iOS 26. */}
      <nav
        aria-label={t("navMain")}
        className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 mx-auto max-w-lg lg:hidden"
      >
        <ul className="glass grid grid-cols-5 rounded-full px-1">
          {tabs.map(({ href, label, badge }) => {
            const Icon = ICONS[href];
            const active = tabActive(href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  onNavigate={askFirst(href)}
                  aria-current={active ? "page" : undefined}
                  className={clsx(
                    "flex h-[52px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium",
                    active ? "text-accent" : "text-ink-3",
                  )}
                >
                  <span className="relative">
                    <Icon className="size-[22px]" strokeWidth={active ? 2.25 : 1.75} aria-hidden />
                    {!!badge && (
                      <span className="absolute -top-1 -right-2.5 min-w-4 rounded-full bg-accent-fill px-1 text-center text-[10px] leading-4 font-semibold text-white tabular-nums">
                        {badge}
                      </span>
                    )}
                  </span>
                  <span>{label}</span>
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={openPalette}
              className="flex h-[52px] w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-ink-3"
            >
              <Search className="size-[22px]" strokeWidth={1.75} aria-hidden />
              <span>{searchLabel}</span>
            </button>
          </li>
        </ul>
      </nav>
    </>
  );
}
