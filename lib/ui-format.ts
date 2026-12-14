// Formatting that works in client components too (no config / fs access).
const DAY = 86400000;

/**
 * Pick the form for a count from "one|many" (English) or "one|few|many" (Czech: 1, 2 to 4, the
 * rest), and put the count in for {n}.
 */
export function pluralForm(forms: string, n: number): string {
  const list = forms.split("|");
  const i = n === 1 ? 0 : list.length > 2 && n >= 2 && n <= 4 ? 1 : list.length - 1;
  return list[Math.min(i, list.length - 1)].replace("{n}", String(n));
}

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

const yearNow = () => new Date().getFullYear();

/**
 * The one short date format: en "1 Dec", cs "1. 12."; with the year when it is not `thisYear`
 * ("1 Dec 2025", "1. 12. 2025"). Takes YYYY-MM-DD; no timezone shift.
 */
export function shortDate(date: string, locale: string, thisYear: number = yearNow()): string {
  const day = date.slice(0, 10);
  const opts: Intl.DateTimeFormatOptions = isCs(locale)
    ? { day: "numeric", month: "numeric", timeZone: "UTC" }
    : { day: "numeric", month: "short", timeZone: "UTC" };
  if (Number(day.slice(0, 4)) !== thisYear) opts.year = "numeric";
  return new Date(day + "T12:00:00Z").toLocaleDateString(locale, opts);
}

/** Long form for tooltips: en "Wednesday 16 December", cs "středa 16. prosince"; with the year when it is not `thisYear`. */
export function fullDate(date: string, locale: string, thisYear: number = yearNow()): string {
  const day = date.slice(0, 10);
  const opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" };
  if (Number(day.slice(0, 4)) !== thisYear) opts.year = "numeric";
  // English puts a comma after the weekday once there is a year; keep both forms alike.
  return new Date(day + "T12:00:00Z").toLocaleDateString(locale, opts).replace(",", "");
}

/** "2 h 30 min" style duration; the same in English and Czech. */
export function durationLabel(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

/** YYYY-MM-DD of an instant in a timezone (the configured one), for client components. */
export function dateIn(iso: string, timezone: string): string {
  return new Date(iso).toLocaleDateString("sv-SE", { timeZone: timezone });
}

/**
 * A task's search subtitle is "Project · YYYY-MM-DD" (either part may be missing): show the due
 * date in the app's format. Only a last segment that is exactly a date counts.
 */
export function taskSubtitle(subtitle: string | undefined, locale: string): string | undefined {
  if (!subtitle) return subtitle;
  const parts = subtitle.split(" · ");
  const last = parts[parts.length - 1];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(last) || Number.isNaN(Date.parse(last + "T00:00:00Z"))) return subtitle;
  return [...parts.slice(0, -1), shortDate(last, locale)].join(" · ");
}

export function dueInfo(
  due: string | null,
  today: string,
  locale: string,
  words: { overdue: string; today: string; tomorrow: string },
): { text: string; tone: DueTone; title: string } | null {
  if (!due) return null;
  const diff = daysBetween(today, due);
  const year = Number(today.slice(0, 4));
  const title = fullDate(due, locale, year);
  if (diff < 0) return { text: `${dayCount(-diff, locale)} ${words.overdue}`, tone: "danger", title };
  if (diff === 0) return { text: words.today, tone: "warn", title };
  if (diff === 1) return { text: words.tomorrow, tone: "muted", title };
  return { text: shortDate(due, locale, year), tone: "muted", title };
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

/**
 * The project palette: ten named colours. Lightness and chroma come from the appearance
 * (--proj-l / --proj-c in globals.css), so one stored name works in light and dark; `dl` makes a
 * few of them darker, which keeps neighbours on the wheel apart (teal from sky, indigo from blue).
 * Every pair is at least 0.08 apart in OKLab and at least 3:1 against the window and the sidebar
 * in both appearances. The order is the order new projects take colours in: the first five are
 * spread around the wheel, the rest fill the gaps, and the blues come late because blue already
 * means "interactive" and "new" in the UI. `projects.color` stores the name.
 */
export const PROJECT_PALETTE = [
  { name: "purple", hue: 312, dl: 0 },
  { name: "green", hue: 148, dl: -0.05 },
  { name: "yellow", hue: 95, dl: 0 },
  { name: "red", hue: 27, dl: -0.04 },
  { name: "sky", hue: 230, dl: 0 },
  { name: "teal", hue: 195, dl: -0.07 },
  { name: "pink", hue: 350, dl: 0 },
  { name: "orange", hue: 60, dl: 0 },
  { name: "indigo", hue: 286, dl: -0.12 },
  { name: "blue", hue: 260, dl: -0.05 },
] as const;

export type ProjectColorName = (typeof PROJECT_PALETTE)[number]["name"];
export const PROJECT_COLORS: ProjectColorName[] = PROJECT_PALETTE.map((c) => c.name);

export function isProjectColor(v: unknown): v is ProjectColorName {
  return typeof v === "string" && (PROJECT_COLORS as string[]).includes(v);
}

/** A palette colour by name, for swatches and legends. */
export function paletteColor(name: ProjectColorName): string {
  const c = PROJECT_PALETTE.find((x) => x.name === name)!;
  const l = c.dl ? `calc(var(--proj-l) - ${-c.dl})` : "var(--proj-l)";
  return `oklch(${l} var(--proj-c) ${c.hue})`;
}

/**
 * The first palette colour none of `used` has; when all are taken, the least used one.
 * `used` = the colours of the projects that must stay distinct (everything not archived).
 */
export function pickProjectColor(used: (string | null | undefined)[]): ProjectColorName {
  const count = new Map<string, number>();
  for (const u of used) if (u) count.set(u, (count.get(u) || 0) + 1);
  let best: ProjectColorName = PROJECT_COLORS[0];
  for (const c of PROJECT_COLORS) {
    const n = count.get(c) || 0;
    if (n === 0) return c;
    if (n < (count.get(best) || 0)) best = c;
  }
  return best;
}

/** CSS custom property carrying a project's colour. Anything outside [a-z0-9-] is encoded, so any slug is a safe name. */
export function projectVar(slug: string): string {
  return "--pc-" + slug.replace(/[^a-z0-9-]/g, (ch) => `_${ch.codePointAt(0)!.toString(16)}_`);
}

/**
 * The one way to colour a project. The colour is the stored one, published by the root layout
 * as a CSS variable per project (projectColorCss), so server and client components need only
 * the slug. A project the layout does not know yet falls back to a colour hashed from its slug.
 */
export function projectColor(slug: string): string {
  return `var(${projectVar(slug)}, ${paletteColor(PROJECT_COLORS[hueOf(slug) % PROJECT_COLORS.length])})`;
}

/** The stylesheet behind projectColor: one colour variable per project with a stored colour. */
export function projectColorCss(projects: { slug: string; color: string | null }[]): string {
  const vars = projects.filter((p) => isProjectColor(p.color)).map((p) => `${projectVar(p.slug)}:${paletteColor(p.color as ProjectColorName)}`);
  return `:root{${vars.join(";")}}`;
}

/** Avatar background for people: muted, white text stays ≥ 4.5:1. */
export function avatarColor(name: string): string {
  return `oklch(var(--avatar-l) var(--avatar-c) ${hueOf(name)})`;
}

/**
 * What the empty Today list says, as i18n keys in reading order. Before the first sync there is
 * nothing to be "all clear" about and nothing was triaged: say that nothing has been synced yet.
 */
export function todayEmptyText(s: { synced: boolean; open: number; fresh: number }): ("nothingYet" | "nothingToday" | "notSyncedHint" | "allClear" | "triageDone")[] {
  if (!s.synced) return s.open ? ["nothingToday", "notSyncedHint"] : ["nothingYet"];
  return s.fresh ? ["allClear"] : ["allClear", "triageDone"];
}

const cut = (s: string, max: number) => (s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s);

/**
 * A graph label as one or two lines: a name longer than `max` characters breaks at the space
 * nearest its middle, and each line is cut to `max` with an ellipsis. Two short lines take half
 * the width of one long one, so labels fit a phone-wide graph.
 */
export function wrapLabel(label: string, max = 16): string[] {
  const text = label.trim().replace(/\s+/g, " ");
  if (text.length <= max) return [text];
  const mid = text.length / 2;
  let at = -1;
  for (let i = text.indexOf(" "); i !== -1; i = text.indexOf(" ", i + 1)) {
    if (at === -1 || Math.abs(i - mid) < Math.abs(at - mid)) at = i;
  }
  if (at === -1) return [cut(text, max)];
  return [cut(text.slice(0, at), max), cut(text.slice(at + 1), max)];
}
