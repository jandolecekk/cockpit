// Where the time went: work blocks from the prompts the user typed in Claude Code, and the week
// they make together with the meetings in the calendar. Pure functions on plain data (no database,
// no config), so the collector script, the Stop hook, the page, the MCP server and the tests share
// one reading. Every figure here is an estimate and is shown as one.

/** A gap between two prompts longer than this ends a block: the user was doing something else. */
export const IDLE_MIN = 20;
/** After the last prompt of a block the user is taken to read the answer for this long. */
export const TAIL_MIN = 5;

const MS = 60_000;

/** One stretch of work in one session: from the first prompt to the last one plus the tail. */
export type WorkBlock = { start: string; end: string; prompts: number };

/**
 * The blocks of work in one session, from the times (ISO) of the prompts the user typed. Prompts at
 * most `idleMin` apart belong to one block; each block ends `tailMin` after its last prompt. Times
 * that do not parse are left out; the order of the input does not matter.
 */
export function blocksFromPrompts(times: string[], opts: { idleMin?: number; tailMin?: number } = {}): WorkBlock[] {
  const idle = (opts.idleMin ?? IDLE_MIN) * MS;
  const tail = (opts.tailMin ?? TAIL_MIN) * MS;
  const ms = times
    .map((t) => Date.parse(t))
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => a - b);
  const out: WorkBlock[] = [];
  let first = NaN;
  let last = NaN;
  let count = 0;
  const close = () => {
    if (count) out.push({ start: new Date(first).toISOString(), end: new Date(last + tail).toISOString(), prompts: count });
  };
  for (const t of ms) {
    if (count && t - last <= idle) {
      last = t;
      count++;
      continue;
    }
    close();
    first = last = t;
    count = 1;
  }
  close();
  return out;
}

/** The label of meeting time in a breakdown; projects use their slug. */
export const MEETINGS = "@meetings";

/** One piece of a day's time line: `label` (a project slug, or MEETINGS) from `start` to `end`, minutes from local midnight. */
export type Span = { label: string; start: number; end: number; title?: string };

export type DayTime = {
  /** YYYY-MM-DD, local. */
  date: string;
  /** What happened that day, in start order: work blocks (per project) and meetings, as they were. */
  spans: Span[];
  /** Minutes per label. Overlapping time (two sessions at once, a session during a meeting) is shared equally, so the labels add up to `total`. */
  minutes: Record<string, number>;
  /** Minutes with anything going on: the union of all spans. */
  total: number;
};

/** Converts an instant to its local date and minute of the day (the configured timezone). */
export type ToLocal = (ms: number) => { date: string; min: number };

const DAY_MIN = 24 * 60;

/**
 * Splits a block (UTC instants) into local per-day spans. A block over local midnight is cut there;
 * a block longer than a day (a clock jump, a bad transcript) is left out rather than counted.
 */
export function localSpans(b: { start: string; end: string }, label: string, toLocal: ToLocal): { date: string; span: Span }[] {
  const s = Date.parse(b.start);
  const e = Date.parse(b.end);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s || e - s > DAY_MIN * MS) return [];
  const a = toLocal(s);
  const z = toLocal(e);
  if (a.date === z.date) return [{ date: a.date, span: { label, start: a.min, end: Math.max(a.min, z.min) } }];
  const out = [{ date: a.date, span: { label, start: a.min, end: DAY_MIN } }];
  if (z.min > 0) out.push({ date: z.date, span: { label, start: 0, end: z.min } });
  return out;
}

/**
 * Minutes per label for one day's spans. The day is cut at every start and end; each piece goes to
 * the labels running in it, in equal shares. Two sessions of one project at once count once.
 */
export function shareMinutes(spans: Span[]): { minutes: Record<string, number>; total: number } {
  const cuts = [...new Set(spans.flatMap((s) => [s.start, s.end]))].sort((a, b) => a - b);
  const minutes: Record<string, number> = {};
  let total = 0;
  for (let i = 0; i < cuts.length - 1; i++) {
    const lo = cuts[i];
    const hi = cuts[i + 1];
    const labels = [...new Set(spans.filter((s) => s.start <= lo && s.end >= hi).map((s) => s.label))];
    if (!labels.length) continue;
    const len = hi - lo;
    total += len;
    for (const l of labels) minutes[l] = (minutes[l] ?? 0) + len / labels.length;
  }
  return { minutes, total };
}

/** A meeting as the breakdown needs it: its day and window (lib/events.ts eventWindow). */
export type MeetingIn = { date: string; start: number; end: number; title?: string };

/**
 * The days from `from` to `to` (inclusive, YYYY-MM-DD) with their spans and minutes, from work
 * blocks (UTC, with their project) and meetings (local). Days without anything are kept, empty.
 */
export function buildDays(
  days: string[],
  blocks: { project: string; start: string; end: string }[],
  meetings: MeetingIn[],
  toLocal: ToLocal,
): DayTime[] {
  const byDay = new Map<string, Span[]>(days.map((d) => [d, []]));
  for (const b of blocks) {
    for (const { date, span } of localSpans(b, b.project, toLocal)) byDay.get(date)?.push(span);
  }
  for (const m of meetings) {
    const end = Math.min(m.end, DAY_MIN);
    if (end > m.start) byDay.get(m.date)?.push({ label: MEETINGS, start: m.start, end, title: m.title });
  }
  return days.map((date) => {
    const spans = byDay.get(date)!.sort((a, b) => a.start - b.start || a.end - b.end);
    return { date, spans, ...shareMinutes(spans) };
  });
}

export type WeekTime = {
  days: DayTime[];
  /** Minutes per label over the days, largest first, rounded to whole minutes. */
  labels: { label: string; minutes: number }[];
  total: number;
  meetings: number;
  /** Everything but meetings. */
  work: number;
  /** The earliest start and latest end of any span, in minutes, for the time axis; null on an empty week. */
  range: { start: number; end: number } | null;
};

/** The days added up. */
export function summarize(days: DayTime[]): WeekTime {
  const sum: Record<string, number> = {};
  let total = 0;
  for (const d of days) {
    total += d.total;
    for (const [l, m] of Object.entries(d.minutes)) sum[l] = (sum[l] ?? 0) + m;
  }
  const labels = Object.entries(sum)
    .map(([label, m]) => ({ label, minutes: Math.round(m) }))
    .filter((x) => x.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes || a.label.localeCompare(b.label));
  const spans = days.flatMap((d) => d.spans);
  const meetings = Math.round(sum[MEETINGS] ?? 0);
  return {
    days,
    labels,
    total: Math.round(total),
    meetings,
    work: Math.round(total) - meetings,
    range: spans.length ? { start: Math.min(...spans.map((s) => s.start)), end: Math.max(...spans.map((s) => s.end)) } : null,
  };
}
