import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { phoneView } from "@/lib/phone-view";
import { FIRST_SECTION } from "@/lib/settings-sections";
import { settingsView } from "@/lib/settings";
import { SettingsPane } from "@/components/settings/SettingsPane";

export function generateMetadata(): Metadata {
  return { title: t("settings") };
}

/** /settings: on a phone the list of categories alone (SettingsShell); on a wide screen the first category beside it. */
export default function SettingsPage() {
  return <SettingsPane section={FIRST_SECTION} view={settingsView()} phone={phoneView()} />;
}
