import { getConfig, localDate } from "./config.ts";
import { lang, locale, t } from "./i18n.ts";

const DAY = 24 * 3600 * 1000;

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY);
}

export function dueLabel(due: string | null): { text: string; tone: "danger" | "warn" | "muted" } | null {
  if (!due) return null;
  const today = localDate();
  const diff = daysBetween(today, due);
  if (diff < 0) {
    const d = -diff;
    return { text: `${t("overdue")} ${d} ${lang() === "cs" ? "d" : "d"}`, tone: "danger" };
  }
  if (diff === 0) return { text: t("dueTodayShort"), tone: "warn" };
  if (diff === 1) return { text: t("tomorrow"), tone: "muted" };
  return {
    text: new Date(due + "T12:00:00").toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "numeric" }),
    tone: "muted",
  };
}

export function relTime(iso: string | null): string {
  if (!iso) return "–";
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" });
  const diff = (Date.parse(iso) - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 7) return rtf.format(Math.round(diff / 86400), "day");
  return new Date(iso).toLocaleDateString(locale(), { day: "numeric", month: "short", timeZone: getConfig().timezone });
}

export function longDate(d: Date = new Date()): string {
  return d.toLocaleDateString(locale(), {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: getConfig().timezone,
  });
}

export function dayHeading(isoDate: string): string {
  const today = localDate();
  const diff = daysBetween(isoDate, today);
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" });
  if (diff === 0 || diff === 1) return capitalize(rtf.format(-diff, "day"));
  return capitalize(
    new Date(isoDate + "T12:00:00").toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" }),
  );
}

export function greeting(): string {
  const h = Number(
    new Date().toLocaleTimeString("en-GB", { hour: "2-digit", hour12: false, timeZone: getConfig().timezone }),
  );
  if (h < 11) return t("goodMorning");
  if (h < 18) return t("goodAfternoon");
  return t("goodEvening");
}

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Stable hue per project slug. */
export function projectHue(slug: string): number {
  let h = 0;
  for (const c of slug) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}
