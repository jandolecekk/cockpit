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
  if (h < 12) return t("goodMorning");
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

/** Whole days from an ISO timestamp to now. */
export function daysSince(iso: string | null): number {
  if (!iso) return 0;
  return Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / DAY));
}

/**
 * Age tag for a task row. "created": open tasks carried for 2+ days ("since Mon", warn after a
 * week). "updated": waiting-on items by days without change (warn 4+, danger 14+).
 */
export function ageLabel(
  iso: string | null,
  mode: "created" | "updated",
): { text: string; tone: "muted" | "warn" | "danger"; days: number } | null {
  const days = daysSince(iso);
  if (mode === "updated") {
    if (days < 1) return null;
    return { text: `${days} d`, tone: days >= 14 ? "danger" : days >= 4 ? "warn" : "muted", days };
  }
  if (days < 2 || !iso) return null;
  const d = new Date(iso);
  const tz = getConfig().timezone;
  const when =
    days < 7
      ? d.toLocaleDateString(locale(), { weekday: "short", timeZone: tz })
      : d.toLocaleDateString(locale(), { day: "numeric", month: "numeric", timeZone: tz });
  return { text: `${t("since")} ${when}`, tone: days >= 7 ? "warn" : "muted", days };
}

/** "2 h 30 min" style duration. */
export function durationLabel(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

/** First sentence-ish of a markdown brief, plain text, for the page header. */
export function briefLead(md: string, max = 240): string {
  const para = md
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .find((p) => p && !p.startsWith("#") && !/^([-*+]\s|\d+[.)]\s)/.test(p));
  if (!para) return "";
  const text = para.replace(/\*\*|__|`|\[([^\]]*)\]\([^)]*\)/g, (_, link) => link ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  return end > max * 0.5 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "") + "…";
}
