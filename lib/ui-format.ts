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

export function dueInfo(
  due: string | null,
  today: string,
  locale: string,
  words: { overdue: string; today: string; tomorrow: string },
): { text: string; tone: DueTone } | null {
  if (!due) return null;
  const diff = daysBetween(today, due);
  if (diff < 0) return { text: `${words.overdue} ${-diff} d`, tone: "danger" };
  if (diff === 0) return { text: words.today, tone: "warn" };
  if (diff === 1) return { text: words.tomorrow, tone: "muted" };
  return {
    text: new Date(due + "T12:00:00").toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "numeric" }),
    tone: "muted",
  };
}

export function relativeTime(iso: string | null, locale: string): string {
  if (!iso) return "–";
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const diff = (Date.parse(iso) - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 7) return rtf.format(Math.round(diff / 86400), "day");
  return new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short" });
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
