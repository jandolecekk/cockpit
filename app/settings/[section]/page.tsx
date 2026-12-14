import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { t } from "@/lib/i18n";
import { phoneView } from "@/lib/phone-view";
import { sectionById } from "@/lib/settings-sections";
import { settingsView } from "@/lib/settings";
import { SettingsPane } from "@/components/settings/SettingsPane";

export async function generateMetadata({ params }: { params: Promise<{ section: string }> }): Promise<Metadata> {
  const s = sectionById((await params).section);
  return { title: s ? `${t(s.title)} · ${t("settings")}` : t("notFoundTitle") };
}

/** One category of Settings (lib/settings-sections.ts), e.g. /settings/notifications. */
export default async function SettingsSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const s = sectionById((await params).section);
  if (!s) notFound();
  return <SettingsPane section={s.id} view={settingsView()} phone={phoneView()} />;
}
