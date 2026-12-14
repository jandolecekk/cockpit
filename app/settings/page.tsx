import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { phoneView } from "@/lib/phone-view";
import { settingsView } from "@/lib/settings";
import { PageTitle } from "@/components/ui";
import { SettingsForm } from "@/components/SettingsForm";

export function generateMetadata(): Metadata {
  return { title: t("settings") };
}

/** Everything in cockpit.config.json a person may want to change, as a form (lib/settings.ts). */
export default function SettingsPage() {
  return (
    <div className="max-w-[680px]">
      <PageTitle>{t("settings")}</PageTitle>
      <p className="mt-1 text-[13px] leading-[18px] text-ink-3">{t("setIntro")}</p>
      <SettingsForm view={settingsView()} phone={phoneView()} />
    </div>
  );
}
