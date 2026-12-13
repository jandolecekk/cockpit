// Formatting that works in client components too (no config / fs access).
const DAY = 86400000;

export function hueOf(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY);
}

export type DueTone = "danger" | "warn" | "muted";

const isCs = (locale: string) => locale.startsWith("cs");

/** "1 day" / "3 days"; cs "1 den" / "3 dny" / "5 dní". */
export function dayCount(n: number, locale: string): string {
  if (isCs(locale)) return `${n} ${n === 1 ? "den" : n >= 2 && n <= 4 ? "dny" : "dní"}`;
  return `${n} ${n === 1 ? "day" : "days"}`;
}

/** The one short date format: en "1 Dec", cs "1. 12.". Takes YYYY-MM-DD; no timezone shift. */
export function shortDate(date: string, locale: string): string {
  const opts: Intl.DateTimeFormatOptions = isCs(locale)
    ? { day: "numeric", month: "numeric", timeZone: "UTC" }
    : { day: "numeric", month: "short", timeZone: "UTC" };
  return new Date(date.slice(0, 10) + "T12:00:00Z").toLocaleDateString(locale, opts);
}

/** Long form for tooltips: en "Wednesday 16 December", cs "středa 16. prosince". */
export function fullDate(date: string, locale: string): string {
  return new Date(date.slice(0, 10) + "T12:00:00Z").toLocaleDateString(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}

export function dueInfo(
  due: string | null,
  today: string,
  locale: string,
  words: { overdue: string; today: string; tomorrow: string },
): { text: string; tone: DueTone; title: string } | null {
  if (!due) return null;
  const diff = daysBetween(today, due);
  const title = fullDate(due, locale);
  if (diff < 0) return { text: `${dayCount(-diff, locale)} ${words.overdue}`, tone: "danger", title };
  if (diff === 0) return { text: words.today, tone: "warn", title };
  if (diff === 1) return { text: words.tomorrow, tone: "muted", title };
  return { text: shortDate(due, locale), tone: "muted", title };
}

/** "3 hours ago" up to a week, then the short date. dateOf maps the instant to a local YYYY-MM-DD. */
export function relativeTime(iso: string | null, locale: string, dateOf?: (iso: string) => string): string {
  if (!iso) return "–";
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const diff = (Date.parse(iso) - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 7) return rtf.format(Math.round(diff / 86400), "day");
  return shortDate(dateOf ? dateOf(iso) : new Date(iso).toLocaleDateString("sv-SE"), locale);
}

/** Eleven OKLCH hues spread around the wheel, so neighbouring projects don't land on the same colour. */
const CHART_HUES = [25, 55, 85, 125, 150, 185, 215, 245, 275, 305, 335];

/** Map a raw slug hash (0–359, see hueOf) to a chart colour with theme lightness/chroma (--proj-l in globals.css). */
export function chartColor(rawHue: number): string {
  return `oklch(var(--proj-l) var(--proj-c) ${CHART_HUES[rawHue % CHART_HUES.length]})`;
}

export function projectColor(slug: string): string {
  return chartColor(hueOf(slug));
}

/** Avatar background for people: muted, white text stays ≥ 4.5:1. */
export function avatarColor(name: string): string {
  return `oklch(var(--avatar-l) var(--avatar-c) ${hueOf(name)})`;
}
