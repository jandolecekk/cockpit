"use server";

import { revalidatePath } from "next/cache";
import { fromThisMac } from "@/lib/own-page";
import {
  parseSettings,
  saveSettings,
  settingsView,
  type SettingsError,
  type SettingsField,
  type SettingsSaveError,
  type SettingsValues,
} from "@/lib/settings";

export type SaveSettingsResult =
  | { ok: true; changed: boolean; values: SettingsValues }
  | { ok: false; error: SettingsError | SettingsSaveError | "forbidden"; field?: SettingsField };

/**
 * Save the Settings page. `raw` holds only the fields the user changed (keys as SettingsValues).
 * The whole of it is checked first; an invalid field writes nothing. Returns the values as the
 * file now has them, so the form shows what was really stored (trimmed, without repeats).
 */
export async function saveSettingsForm(raw: unknown): Promise<SaveSettingsResult> {
  if (!(await fromThisMac())) return { ok: false, error: "forbidden" };
  const parsed = parseSettings(raw);
  if (!parsed.ok) return parsed;
  const saved = saveSettings(parsed.patch);
  if (!saved.ok) return saved;
  // The whole app reads the config (language, timezone, the name): render every page again.
  if (saved.changed) revalidatePath("/", "layout");
  return { ok: true, changed: saved.changed, values: settingsView().values };
}
