import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { THEME_COOKIE, type Theme } from "@/lib/theme";
import { ContextSwitcher, Nav } from "@/components/Nav";
import { I18nProvider } from "@/components/I18n";
import { TaskDrawer } from "@/components/TaskDrawer";
import { CommandPalette } from "@/components/CommandPalette";
import { ShortcutsSheet } from "@/components/ShortcutsSheet";
import { Version } from "@/components/Version";
import { LiveRefresh } from "@/components/LiveRefresh";
import { UndoToast } from "@/components/UndoToast";
import { changeStamp, listProjects, listTasks } from "@/lib/db";
import { getConfig, localDate } from "@/lib/config";
import { dictionary, lang, locale, t } from "@/lib/i18n";
import { projectColorCss } from "@/lib/ui-format";
import { VERSION } from "@/lib/version";
import { availableUpdate } from "@/lib/release-check";

// Each page names itself ("Tasks · Cockpit", a project's or a person's name); anything untitled is plain "Cockpit".
// Today (app/page.tsx) sits in this segment, so the template does not reach it: it writes "Today · Cockpit" itself.
export const metadata: Metadata = { title: { default: "Cockpit", template: "%s · Cockpit" }, appleWebApp: { capable: true, title: "Cockpit" } };
export const dynamic = "force-dynamic";

/**
 * A macOS-style window: a sidebar (sections, then the active projects as coloured lists, as in
 * Reminders) and the content. Below lg the sidebar becomes a bottom tab bar. Both float on
 * Liquid Glass; the content itself stays opaque.
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const saved = (await cookies()).get(THEME_COOKIE)?.value;
  const theme: Theme = saved === "light" || saved === "dark" ? saved : "system";
  const fresh = listTasks({ newOnly: true }).length;
  const all = listProjects({ includeDone: true });
  const projects = all.map((p) => ({ slug: p.slug, name: p.name }));
  const version = { current: VERSION, update: availableUpdate(VERSION) };
  const active = all.filter((p) => p.status === "active").map((p) => ({ slug: p.slug, name: p.name, count: p.open_tasks }));
  return (
    <html lang={lang()} data-theme={theme === "system" ? undefined : theme}>
      <body className="min-h-screen font-sans text-[14px]">
        {/* Each project's stored colour as a CSS variable: projectColor(slug) reads it anywhere, server or client. */}
        <style dangerouslySetInnerHTML={{ __html: projectColorCss(all) }} />
        <I18nProvider dict={dictionary()} locale={locale()} today={localDate()} timezone={getConfig().timezone}>
          <div className="flex min-h-screen">
            <Nav
              searchLabel={t("navSearch")}
              groups={[
                {
                  items: [
                    { href: "/", label: t("today"), badge: fresh },
                    { href: "/tasks", label: t("tasks") },
                    { href: "/review", label: t("week") },
                    { href: "/time", label: t("time") },
                  ],
                },
                {
                  title: t("navContext"),
                  items: [
                    { href: "/projects", label: t("projects") },
                    { href: "/people", label: t("people") },
                    { href: "/graph", label: t("graph") },
                    { href: "/timeline", label: t("timeline") },
                  ],
                },
              ]}
              projectsTitle={t("navProjects")}
              projects={active}
              theme={theme}
              version={version}
            />
            <main className="min-w-0 flex-1 px-5 pt-6 pb-28 sm:px-8 lg:px-10 lg:pt-8 lg:pb-12">
              <div className="mx-auto max-w-[1180px]">
                <ContextSwitcher
                  labels={{ "/projects": t("projects"), "/people": t("people"), "/graph": t("graph"), "/timeline": t("timeline") }}
                />
                {children}
                {/* Phones and tablets have no sidebar: Settings and the version sit at the foot of the page. */}
                <div className="mt-12 flex flex-col items-center gap-2 lg:hidden">
                  <Link href="/settings" className="text-[13px] leading-5 text-ink-3 underline-offset-2 hover:text-ink hover:underline">
                    {t("settings")}
                  </Link>
                  <Version {...version} className="text-center" />
                </div>
              </div>
            </main>
          </div>
          <Suspense>
            <TaskDrawer />
            <CommandPalette projects={projects} />
            <ShortcutsSheet />
          </Suspense>
          {/* After every drop: why (optional), and Undo where the drop can be taken back. Above the drawer. */}
          <UndoToast />
          <LiveRefresh stamp={changeStamp()} />
        </I18nProvider>
      </body>
    </html>
  );
}
