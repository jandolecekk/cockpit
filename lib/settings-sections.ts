// The categories of the Settings page (app/settings), in the order the sidebar lists them. Each
// has its own address (/settings/<id>), a title, and the texts of its rows, so the search above the
// list finds a category by any setting in it. Plain data: the server pages and the client sidebar
// both read it.
import type { Key } from "./i18n.ts";

export type SettingsSectionId = "general" | "projects" | "day" | "notifications" | "sync" | "agent" | "phone" | "data";

export type SettingsSection = {
  id: SettingsSectionId;
  title: Key;
  /** The texts of the settings in it: the search matches them as well as the title. */
  search: Key[];
};

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: "general", title: "setGeneral", search: ["setYou", "setName", "setEmails", "setLanguage", "setTimezone"] },
  { id: "projects", title: "setProjects", search: ["setProjectsRoot", "setExclude"] },
  { id: "day", title: "setDay", search: ["setCloseDayFrom", "setWorkday"] },
  {
    id: "notifications",
    title: "setNotifications",
    search: [
      "setNotifyEnabled",
      "setNotifyNewTasks",
      "setNotifyDueChanges",
      "setNotifyWeekends",
      "setMorningAt",
      "setAfternoonAt",
      "setSyncCheckAt",
      "setWeeklyReviewAt",
      "setCloseDayAt",
      "setQuietHours",
    ],
  },
  { id: "sync", title: "setSync", search: ["setSources", "setSourceCalendar", "setSourceMeetings", "setSourceChat", "setSyncTools"] },
  { id: "agent", title: "setAgent", search: ["setAgentCommand", "setAgentName"] },
  { id: "phone", title: "setPhone", search: ["setPhoneEnable", "setPhonePair", "setPhoneDevices"] },
  { id: "data", title: "setData", search: ["setBackups", "setUpdateCheck", "setExport", "setFile", "setAllowedHosts", "setGuardBlock"] },
];

/** The first category: what /settings shows beside the list on a wide window. */
export const FIRST_SECTION: SettingsSectionId = "general";

export function sectionById(id: string): SettingsSection | null {
  return SETTINGS_SECTIONS.find((s) => s.id === id) ?? null;
}

/** Lower case, without accents: "oznámení" and "Oznameni" match each other. */
export function foldText(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

/** The categories whose title or settings contain every word of the query, in the sidebar's order. All when the query is empty. */
export function matchSections(query: string, t: (key: Key) => string, sections = SETTINGS_SECTIONS): SettingsSection[] {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  if (!words.length) return sections;
  return sections.filter((s) => {
    const text = foldText([s.title, ...s.search].map((k) => t(k)).join(" "));
    return words.every((w) => text.includes(w));
  });
}
