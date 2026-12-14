"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import clsx from "clsx";
import { Bell, ChevronLeft, ChevronRight, Folder, HardDrive, RefreshCw, Search, Smartphone, SquareTerminal, Sun, UserRound, type LucideIcon } from "lucide-react";
import { FIRST_SECTION, matchSections, type SettingsSectionId } from "@/lib/settings-sections";
import { PageTitle } from "../ui";
import { useI18n } from "../I18n";

/** Each category's icon on a coloured square, as in macOS System Settings. */
const ICON: Record<SettingsSectionId, { icon: LucideIcon; color: string }> = {
  general: { icon: UserRound, color: "#8e8e93" },
  projects: { icon: Folder, color: "#0a84ff" },
  day: { icon: Sun, color: "#ff9f0a" },
  notifications: { icon: Bell, color: "#ff3b30" },
  sync: { icon: RefreshCw, color: "#af52de" },
  agent: { icon: SquareTerminal, color: "#636366" },
  phone: { icon: Smartphone, color: "#34c759" },
  data: { icon: HardDrive, color: "#5e5ce6" },
};

export function SectionIcon({ id, className }: { id: SettingsSectionId; className?: string }) {
  const { icon: Icon, color } = ICON[id];
  return (
    <span aria-hidden className={clsx("grid shrink-0 place-items-center rounded-[6px] text-white", className ?? "size-[22px]")} style={{ background: color }}>
      <Icon className="size-[14px]" strokeWidth={2} />
    </span>
  );
}

/**
 * Settings: the list of categories beside the open one. On a narrow screen it works like the
 * iPhone's Settings: /settings is the list alone, a category opens on its own with a way back.
 */
export function SettingsShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  // null at /settings: the list on a phone, the first category beside it on a wide screen.
  const open = (path.split("/")[2] as SettingsSectionId | undefined) ?? null;
  const active = open ?? FIRST_SECTION;
  const sections = matchSections(query, t);

  return (
    <div className="max-w-[920px] md:grid md:grid-cols-[210px_minmax(0,1fr)] md:items-start md:gap-8">
      <nav aria-label={t("settings")} className={clsx("md:sticky md:top-8", open && "hidden md:block")}>
        <PageTitle className={clsx(open && "sr-only md:not-sr-only")}>{t("settings")}</PageTitle>
        <label className="mt-3 flex h-8 items-center gap-1.5 rounded-lg bg-ink/[0.06] px-2.5 text-ink-3 focus-within:bg-ink/[0.08] pointer-coarse:h-10">
          <Search className="size-3.5 shrink-0" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("setSearch")}
            aria-label={t("setSearch")}
            className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3"
          />
        </label>
        <ul className="mt-3 flex flex-col gap-0.5 max-md:divide-y max-md:divide-line max-md:rounded-xl max-md:bg-ink/[0.04]">
          {sections.map((s) => {
            const current = s.id === active;
            return (
              <li key={s.id}>
                <Link
                  href={`/settings/${s.id}`}
                  aria-current={open === s.id || (!open && current) ? "page" : undefined}
                  className={clsx(
                    "flex items-center gap-2.5 px-2 py-1.5 text-[13px] leading-5 transition-colors max-md:min-h-11 max-md:px-3 max-md:text-[15px]",
                    "md:rounded-md",
                    current ? "md:bg-accent-fill md:font-medium md:text-accent-ink" : "md:hover:bg-ink/[0.05]",
                  )}
                >
                  <SectionIcon id={s.id} className="size-[22px] max-md:size-[28px] max-md:rounded-[7px]" />
                  <span className={clsx("min-w-0 flex-1 truncate text-ink", current && "md:text-accent-ink")}>{t(s.title)}</span>
                  <ChevronRight className="size-4 shrink-0 text-ink-3 md:hidden" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
        {!sections.length && <p className="mt-3 px-2 text-[13px] text-ink-3">{t("setNoMatch")}</p>}
        <p className="mt-4 px-2 text-[12px] leading-[17px] text-ink-3 max-md:px-3">{t("setIntro")}</p>
      </nav>

      <div className={clsx("min-w-0", !open && "hidden md:block")}>
        {open && (
          <Link href="/settings" className="-ml-1 mb-3 inline-flex items-center gap-0.5 text-[15px] text-accent md:hidden">
            <ChevronLeft className="size-5" aria-hidden />
            {t("settings")}
          </Link>
        )}
        {children}
      </div>
    </div>
  );
}
