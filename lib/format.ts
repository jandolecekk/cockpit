import { getConfig, localDate } from "./config.ts";
import { locale, t } from "./i18n.ts";
import { dayCount, daysBetween, dueInfo, relativeTime, shortDate, type DueTone } from "./ui-format.ts";

const DAY = 24 * 3600 * 1000;

export function dueLabel(due: string | null): { text: string; tone: DueTone; title: string } | null {
  return dueInfo(due, localDate(), locale(), { overdue: t("overdue"), today: t("dueTodayShort"), tomorrow: t("tomorrow") });
}

export function relTime(iso: string | null): string {
  return relativeTime(iso, locale(), (i) => localDate(new Date(i)));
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

/** Whole days from an ISO timestamp to now. */
export function daysSince(iso: string | null): number {
  if (!iso) return 0;
  return Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / DAY));
}

/**
 * Age tag for a task row. "created": open tasks carried for 2+ days ("since 9 Dec", warn after a
 * week). "updated": waiting-on items by days without change ("waiting 8 days", warn 4+, danger 14+).
 */
export function ageLabel(
  iso: string | null,
  mode: "created" | "updated" | "idle",
): { text: string; tone: "muted" | "warn" | "danger"; days: number; title: string } | null {
  if (!iso) return null;
  const days = daysSince(iso);
  if (mode === "updated") {
    if (days < 1) return null;
    return {
      text: `${t("waitingFor")} ${dayCount(days, locale())}`,
      title: `${t("waitingDays")} ${dayCount(days, locale())}`,
      tone: days >= 14 ? "danger" : days >= 4 ? "warn" : "muted",
      days,
    };
  }
  if (mode === "idle") {
    // Old and undated: days since the last change, which is what makes the task old.
    const text = `${t("waitingDays")} ${dayCount(days, locale())}`;
    return days < 1 ? null : { text, title: text, tone: "warn", days };
  }
  if (days < 2) return null;
  return {
    text: `${t("since")} ${shortDate(localDate(new Date(iso)), locale())}`,
    title: `${t("openFor")} ${dayCount(days, locale())}`,
    tone: days >= 7 ? "warn" : "muted",
    days,
  };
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
