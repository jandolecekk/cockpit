import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { RefreshCw } from "lucide-react";
import "./globals.css";
import { Suspense } from "react";
import { Nav } from "@/components/Nav";
import { I18nProvider } from "@/components/I18n";
import { TaskDrawer } from "@/components/TaskDrawer";
import { CommandPalette } from "@/components/CommandPalette";
import { getLastSync, listProjects, listTasks } from "@/lib/db";
import { getConfig, localDate } from "@/lib/config";
import { dictionary, lang, locale, t } from "@/lib/i18n";
import { relTime } from "@/lib/format";

const sans = Geist({ variable: "--font-geist-sans", subsets: ["latin", "latin-ext"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = { title: "Cockpit" };
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const fresh = listTasks({ newOnly: true }).length;
  const sync = getLastSync();
  const projects = listProjects({ includeDone: true }).map((p) => ({ slug: p.slug, name: p.name }));
  return (
    <html lang={lang()} className={`${sans.variable} ${mono.variable}`}>
      <body className="min-h-screen font-sans">
        <I18nProvider dict={dictionary()} locale={locale()} today={localDate()} timezone={getConfig().timezone}>
        <div className="mx-auto flex max-w-[1400px] flex-col gap-6 px-4 py-4 md:flex-row md:gap-8 md:px-6 md:py-6">
          <aside className="md:sticky md:top-6 md:h-[calc(100vh-3rem)] md:w-52 md:shrink-0">
            <div className="flex h-full flex-col gap-6">
              <div className="flex items-center gap-2.5 px-3">
                <div className="grid size-8 place-items-center rounded-xl bg-accent text-accent-ink shadow-card">
                  <svg viewBox="0 0 24 24" className="size-4.5" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <circle cx="12" cy="12" r="8" />
                    <path d="M12 12l4-3" strokeLinecap="round" />
                    <circle cx="12" cy="12" r="1.2" fill="currentColor" />
                  </svg>
                </div>
                <span className="text-[15px] font-semibold tracking-tight">cockpit</span>
              </div>
              <Nav
                items={[
                  { href: "/", label: t("today"), badge: fresh },
                  { href: "/tasks", label: t("tasks") },
                  { href: "/projects", label: t("projects") },
                  { href: "/people", label: t("people") },
                  { href: "/graph", label: t("graph") },
                  { href: "/timeline", label: t("timeline") },
                ]}
              />
              <div className="mt-auto hidden px-3 text-xs leading-relaxed text-ink-3 md:block">
                <p className="mb-3 flex items-center gap-1.5">
                  <kbd className="rounded border border-line px-1 py-px text-[10px]">⌘K</kbd> {t("searchAndAdd")}
                </p>
                <div className="flex items-center gap-1.5">
                  <RefreshCw className="size-3" />
                  {sync ? `${t("synced")} ${relTime(sync.window_end)}` : t("neverSynced")}
                </div>
                {!sync && <p className="mt-1">{t("runSync")}</p>}
              </div>
            </div>
          </aside>
          <main className="min-w-0 flex-1 pb-16">{children}</main>
        </div>
        <Suspense>
          <TaskDrawer />
          <CommandPalette projects={projects} />
        </Suspense>
        </I18nProvider>
      </body>
    </html>
  );
}
