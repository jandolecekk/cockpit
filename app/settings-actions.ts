"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { getConfig } from "@/lib/config";
import { checkRequest } from "@/lib/host-check";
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
 * The request must be the app's own page posting to the app: the same check proxy.ts makes on
 * every request (lib/host-check.ts), made here again because this action writes the config, and
 * stricter: a browser always sends Origin with a server action, so one without it is refused too.
 */
async function fromOwnPage(): Promise<boolean> {
  const h = await headers();
  const origin = h.get("origin");
  if (!origin) return false;
  return checkRequest({ host: h.get("host"), origin, method: "POST", port: process.env.PORT ?? null, allowedHosts: getConfig().allowedHosts }).ok;
}

/**
 * Save the Settings page. `raw` holds only the fields the user changed (keys as SettingsValues).
 * The whole of it is checked first; an invalid field writes nothing. Returns the values as the
 * file now has them, so the form shows what was really stored (trimmed, without repeats).
 */
export async function saveSettingsForm(raw: unknown): Promise<SaveSettingsResult> {
  if (!(await fromOwnPage())) return { ok: false, error: "forbidden" };
  const parsed = parseSettings(raw);
  if (!parsed.ok) return parsed;
  const saved = saveSettings(parsed.patch);
  if (!saved.ok) return saved;
  // The whole app reads the config (language, timezone, the name): render every page again.
  if (saved.changed) revalidatePath("/", "layout");
  return { ok: true, changed: saved.changed, values: settingsView().values };
}
