import type { Metadata } from "next";
import { Mona_Sans } from "next/font/google";
import { RefreshCw } from "lucide-react";
import "./globals.css";
import { Suspense } from "react";
import Link from "next/link";
import { Nav } from "@/components/Nav";
import { SearchButton } from "@/components/SearchButton";
import { I18nProvider } from "@/components/I18n";
import { TaskDrawer } from "@/components/TaskDrawer";
import { CommandPalette } from "@/components/CommandPalette";
import { getLastSync, listProjects, listTasks } from "@/lib/db";
import { getConfig, localDate } from "@/lib/config";
import { dictionary, lang, locale, t } from "@/lib/i18n";
import { relTime } from "@/lib/format";

const sans = Mona_Sans({ variable: "--font-mona", subsets: ["latin", "latin-ext"] });

export const metadata: Metadata = { title: "Cockpit", appleWebApp: { capable: true, title: "Cockpit" } };
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const fresh = listTasks({ newOnly: true }).length;
  const sync = getLastSync();
  const projects = listProjects({ includeDone: true }).map((p) => ({ slug: p.slug, name: p.name }));
  return (
    <html lang={lang()} className={`${sans.variable}`}>
      <body className="min-h-screen font-sans">
        <I18nProvider dict={dictionary()} locale={locale()} today={localDate()} timezone={getConfig().timezone}>
        <header className="sticky top-0 z-30 border-b border-line bg-panel-2">
          <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-3 px-4 md:px-6 lg:px-8">
            <Link href="/" className="flex items-center gap-2.5 rounded-md">
              <Logo />
              <span className="text-[15px] font-semibold">cockpit</span>
            </Link>
            <SearchButton label={t("searchAndAdd")} />
            <p className="hidden shrink-0 items-center gap-1.5 text-[12px] text-ink-3 md:ml-auto md:flex" title={!sync ? t("runSync") : undefined}>
              <RefreshCw className="size-3.5" />
              {sync ? `${t("synced")} ${relTime(sync.window_end)}` : t("neverSynced")}
            </p>
          </div>
        </header>
        <div className="mx-auto flex max-w-[1400px] flex-col gap-6 px-4 pt-5 pb-24 md:px-6 lg:flex-row lg:gap-8 lg:px-8 lg:pt-6 lg:pb-10">
          <aside className="lg:sticky lg:top-20 lg:h-fit lg:w-52 lg:shrink-0">
            <Nav
              items={[
                { href: "/", label: t("today"), badge: fresh },
                { href: "/tasks", label: t("tasks") },
                { href: "/projects", label: t("projects") },
                { href: "/review", label: t("week") },
                { href: "/people", label: t("people") },
                { href: "/graph", label: t("graph") },
                { href: "/timeline", label: t("timeline") },
              ]}
            />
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

/** Mark: an instrument dial, drawn like an Octicon. */
function Logo() {
  return (
    <span className="grid size-8 place-items-center rounded-full bg-ink text-bg">
      <svg viewBox="0 0 24 24" className="size-5" fill="none" aria-hidden>
        <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.8" />
        <path d="M12 12l4.2-4.6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="12" cy="12" r="1.7" fill="currentColor" />
      </svg>
    </span>
  );
}
