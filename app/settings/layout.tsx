import { SettingsShell } from "@/components/settings/SettingsShell";

/** Settings: the categories (lib/settings-sections.ts) beside the open one, as in macOS System Settings. */
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return <SettingsShell>{children}</SettingsShell>;
}
