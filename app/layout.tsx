import type { Metadata } from "next";
import { B612, Instrument_Sans } from "next/font/google";
import { RefreshCw } from "lucide-react";
import "./globals.css";
import { Suspense } from "react";
import Link from "next/link";
import { Nav } from "@/components/Nav";
import { I18nProvider } from "@/components/I18n";
import { TaskDrawer } from "@/components/TaskDrawer";
import { CommandPalette } from "@/components/CommandPalette";
import { getLastSync, listProjects, listTasks } from "@/lib/db";
import { getConfig, localDate } from "@/lib/config";
import { dictionary, lang, locale, t } from "@/lib/i18n";
import { relTime } from "@/lib/format";

const sans = Instrument_Sans({ variable: "--font-instrument", subsets: ["latin", "latin-ext"], axes: ["wdth"] });
const clock = B612({ variable: "--font-b612", subsets: ["latin"], weight: ["400", "700"] });

export const metadata: Metadata = { title: "Cockpit" };
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const fresh = listTasks({ newOnly: true }).length;
  const sync = getLastSync();
  const projects = listProjects({ includeDone: true }).map((p) => ({ slug: p.slug, name: p.name }));
  return (
    <html lang={lang()} className={`${sans.variable} ${clock.variable}`}>
      <body className="min-h-screen font-sans">
        <I18nProvider dict={dictionary()} locale={locale()} today={localDate()} timezone={getConfig().timezone}>
        <div className="mx-auto flex max-w-[1400px] flex-col gap-5 px-4 pt-4 pb-24 lg:flex-row lg:gap-10 lg:px-8 lg:py-7 lg:pb-10 md:px-6 md:pt-6">
          <aside className="lg:sticky lg:top-7 lg:h-[calc(100vh-3.5rem)] lg:w-48 lg:shrink-0">
            <div className="flex h-full flex-col gap-7">
              <Link href="/" className="flex w-fit items-center gap-2.5 lg:pl-1">
                <Logo />
                <span className="display text-[19px] leading-none tracking-tight">cockpit</span>
              </Link>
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
              <div className="mt-auto hidden flex-col gap-3 pl-4 text-[12px] leading-snug text-ink-3 lg:flex">
                <p className="flex items-center gap-2">
                  <kbd className="rounded border border-line-strong bg-panel px-1 font-sans text-[11px] text-ink-2">⌘K</kbd>
                  {t("searchAndAdd")}
                </p>
                <p className="flex items-start gap-2">
                  <RefreshCw className="mt-0.5 size-3 shrink-0" />
                  <span>
                    {sync ? `${t("synced")} ${relTime(sync.window_end)}` : t("neverSynced")}
                    {!sync && <span className="mt-1 block">{t("runSync")}</span>}
                  </span>
                </p>
              </div>
            </div>
          </aside>
          <main className="min-w-0 flex-1">{children}</main>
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

/** Mark: an instrument dial with a magenta needle. */
function Logo() {
  return (
    <span className="grid size-7 place-items-center rounded-md bg-ink text-bg">
      <svg viewBox="0 0 24 24" className="size-5" fill="none" aria-hidden>
        <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12 4.5v1.8M19.5 12h-1.8M12 19.5v-1.8M4.5 12h1.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M12 12l4.2-4.6" stroke="var(--accent)" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="12" cy="12" r="1.6" fill="currentColor" />
      </svg>
    </span>
  );
}
