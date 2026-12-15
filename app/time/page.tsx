import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { localDate } from "@/lib/config";
import { addDays, fmtDate, isDate, isoWeek, mondayOf } from "@/lib/dates";
import { firstWorkBlock, listProjects } from "@/lib/db";
import { capitalize } from "@/lib/format";
import { locale, t } from "@/lib/i18n";
import { durationLabel, projectColor } from "@/lib/ui-format";
import { MEETINGS, type Span } from "@/lib/worktime";
import { weekTime } from "@/lib/worktime-store";
import { PageTitle, SectionTitle } from "@/components/ui";

export const metadata: Metadata = { title: t("timeTitle") };

const dur = (min: number) => durationLabel(Math.round(min));
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((100 * part) / whole) : 0);
const hm = (min: number) => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")}`;

/** Meetings are grey and hatched; folders that are not projects (home, scratch) a quiet grey. */
const MEETING_FILL = "repeating-linear-gradient(135deg, var(--ink-3) 0 3px, color-mix(in oklab, var(--ink-3) 55%, transparent) 3px 6px)";
const OTHER_FILL = "color-mix(in oklab, var(--ink-3) 45%, transparent)";

export default async function TimePage({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const { w } = await searchParams;
  const today = localDate();
  const thisMonday = mondayOf(today);
  const requested = isDate(w) ? mondayOf(w) : thisMonday;
  const monday = requested > thisMonday ? thisMonday : requested;
  const sunday = addDays(monday, 6);
  const first = firstWorkBlock();
  const prev = addDays(monday, -7);
  const next = addDays(monday, 7);
  const hasPrev = !!first && prev >= mondayOf(localDate(new Date(first)));
  const hasNext = next <= thisMonday;
  const isCurrent = monday === thisMonday;

  const week = weekTime(monday);
  const projects = new Map(listProjects({ includeDone: true }).map((p) => [p.slug, p]));
  const name = (label: string) =>
    label === MEETINGS ? t("timeMeetingLabel") : label === "home" ? t("timeHome") : label === "scratch" ? t("timeScratch") : projects.get(label)?.name || label;
  const fill = (label: string) => (label === MEETINGS ? MEETING_FILL : projects.has(label) ? projectColor(label) : OTHER_FILL);

  const lc = locale();
  const range = new Intl.DateTimeFormat(lc, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).formatRange(
    new Date(monday + "T12:00:00Z"),
    new Date(sunday + "T12:00:00Z"),
  );
  const top = week.labels.find((l) => l.label !== MEETINGS);
  const stats: { label: string; value: string; note?: string; text?: boolean }[] = [
    { label: t("timeTotal"), value: dur(week.total) },
    { label: t("timeWork"), value: dur(week.work), note: `${pct(week.work, week.total)} %` },
    { label: t("timeMeetings"), value: dur(week.meetings), note: `${pct(week.meetings, week.total)} %` },
    ...(top ? [{ label: t("timeTop"), value: name(top.label), note: dur(top.minutes), text: true }] : []),
  ];

  // The time axis: whole hours around everything that happened, at least 8:00–18:00.
  const axisStart = Math.min(8 * 60, Math.floor((week.range?.start ?? 8 * 60) / 60) * 60);
  const axisEnd = Math.max(18 * 60, Math.ceil((week.range?.end ?? 18 * 60) / 60) * 60);
  const span = axisEnd - axisStart;
  const hours: number[] = [];
  for (let h = axisStart; h <= axisEnd; h += 60) hours.push(h);
  const step = span > 14 * 60 ? 3 : 2; // hour labels every 2 or 3 hours, so they never crowd
  const at = (min: number) => `${((Math.max(axisStart, Math.min(axisEnd, min)) - axisStart) / span) * 100}%`;
  const width = (s: Span) => `${((Math.min(axisEnd, s.end) - Math.max(axisStart, s.start)) / span) * 100}%`;
  // Weekend rows only when something happened then.
  const days = week.days.filter((d, i) => i < 5 || d.total > 0);

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-[13px] text-ink-3">
            {t("week")} {isoWeek(monday).week}
            <span aria-hidden> · </span>
            {range}
          </p>
          <PageTitle className="mt-0.5">{t("timeTitle")}</PageTitle>
        </div>
        <nav
          aria-label={t("timeTitle")}
          className="flex shrink-0 self-start overflow-hidden rounded-md bg-panel shadow-btn ring-1 ring-line-strong/60 ring-inset sm:self-auto"
        >
          <WeekLink href={hasPrev ? `/time?w=${prev}` : null} label={t("prevWeek")}>
            <ChevronLeft className="size-4" aria-hidden />
          </WeekLink>
          <WeekLink href={isCurrent ? null : "/time"} label={t("thisWeek")} wide>
            {t("thisWeek")}
          </WeekLink>
          <WeekLink href={hasNext ? `/time?w=${next}` : null} label={t("nextWeek")}>
            <ChevronRight className="size-4" aria-hidden />
          </WeekLink>
        </nav>
      </header>

      {week.total === 0 ? (
        <section className="flex flex-col items-center gap-1 py-12 text-center">
          <Clock className="mb-2 size-9 text-ink-3/70" strokeWidth={1.5} aria-hidden />
          <p className="text-[17px] leading-[22px] font-semibold text-ink">{t("timeEmpty")}</p>
          <p className="max-w-[52ch] text-[13px] leading-[18px] text-ink-3">{t("timeEmptyHint")}</p>
          {isCurrent && hasPrev && (
            <Link
              href={`/time?w=${prev}`}
              className="mt-4 inline-flex h-7 items-center gap-1 rounded-md bg-accent-fill pr-3 pl-2 text-[13px] font-medium text-accent-ink transition hover:brightness-110 pointer-coarse:h-9"
            >
              <ChevronLeft className="size-4" aria-hidden />
              {t("lastWeek")}
            </Link>
          )}
        </section>
      ) : (
        <>
          <section aria-label={t("timeShare")} className="flex flex-col gap-4">
            <dl className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
              {stats.map((s) => (
                <div key={s.label} className="flex min-w-0 flex-col gap-0.5">
                  <dt className="text-[12px] text-ink-3">{s.label}</dt>
                  <dd
                    title={s.text ? s.value : undefined}
                    className={clsx(
                      "font-semibold tracking-[-0.01em] text-ink",
                      // A project name may be long: two lines at a smaller size instead of an ellipsis.
                      s.text ? "line-clamp-2 pt-1 text-[17px] leading-[22px] break-words" : "text-[22px] leading-7 tabular-nums",
                    )}
                  >
                    {s.value}
                  </dd>
                  {s.note && <dd className="text-[12px] text-ink-3 tabular-nums">{s.note}</dd>}
                </div>
              ))}
            </dl>
            {/* The whole week as one bar, a part per project and meetings, largest first. */}
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-ink/[0.06]" role="img" aria-label={t("timeShare")}>
              {week.labels.map((l) => (
                <span
                  key={l.label}
                  title={`${name(l.label)}: ${dur(l.minutes)} (${pct(l.minutes, week.total)} %)`}
                  className="h-full not-last:border-r-2 not-last:border-bg"
                  style={{ width: `${(100 * l.minutes) / week.total}%`, background: fill(l.label) }}
                />
              ))}
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <SectionTitle>{t("timeShare")}</SectionTitle>
            <ul className="flex max-w-3xl flex-col">
              {week.labels.map((l) => {
                const label = name(l.label);
                const isProject = projects.has(l.label);
                return (
                  <li key={l.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-b border-line py-2 last:border-0 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]">
                    <span className="flex min-w-0 items-center gap-2 text-[14px] text-ink">
                      <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: fill(l.label) }} />
                      {isProject ? (
                        <Link href={`/projects/${l.label}`} className="truncate hover:underline hover:decoration-ink-3/60 hover:underline-offset-4">
                          {label}
                        </Link>
                      ) : (
                        <span className="truncate">{label}</span>
                      )}
                    </span>
                    <span aria-hidden className="hidden h-1.5 overflow-hidden rounded-full bg-ink/[0.06] sm:block">
                      <span className="block h-full rounded-full" style={{ width: `${(100 * l.minutes) / week.labels[0].minutes}%`, background: fill(l.label) }} />
                    </span>
                    <span className="text-right text-[13px] text-ink-2 tabular-nums">
                      <span className="font-semibold text-ink">{dur(l.minutes)}</span>
                      <span className="ml-2 inline-block w-10 text-ink-3">{pct(l.minutes, week.total)} %</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="flex flex-col gap-2">
            <SectionTitle>{t("timeDays")}</SectionTitle>
            <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] gap-x-3 sm:grid-cols-[7rem_minmax(0,1fr)_5.5rem]">
              {/* Hour labels above the tracks. */}
              <span />
              <div aria-hidden className="relative h-5 text-[11px] text-ink-3 tabular-nums">
                {hours.map((h, i) =>
                  i % step === 0 ? (
                    <span key={h} className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full" style={{ left: at(h) }}>
                      {h / 60}
                    </span>
                  ) : null,
                )}
              </div>
              <span />
              {days.map((d) => {
                const work = d.spans.filter((s) => s.label !== MEETINGS);
                const meetings = d.spans.filter((s) => s.label === MEETINGS);
                const future = d.date > today;
                return (
                  <div key={d.date} className="contents">
                    <span className={clsx("self-center truncate text-[13px]", d.date === today ? "font-semibold text-accent" : "text-ink-2")}>
                      {capitalize(fmtDate(d.date, lc, { weekday: "short", day: "numeric", month: "numeric" }))}
                    </span>
                    <div
                      className={clsx("relative my-1 h-9 rounded-md", future ? "border border-dashed border-line-strong/70" : "bg-ink/[0.035]")}
                      aria-label={`${capitalize(fmtDate(d.date, lc, { weekday: "long", day: "numeric", month: "long" }))}: ${dur(d.total)}`}
                      role="img"
                    >
                      {hours.map((h) => (
                        <span key={h} aria-hidden className="absolute inset-y-0 w-px bg-line/70" style={{ left: at(h) }} />
                      ))}
                      {work.map((s, i) => (
                        <span
                          key={`w${i}`}
                          title={`${name(s.label)} · ${hm(s.start)}–${hm(s.end)}`}
                          className="absolute top-1 h-[18px] min-w-[3px] rounded-[3px] opacity-90 ring-1 ring-bg/60 hover:opacity-100"
                          style={{ left: at(s.start), width: width(s), background: fill(s.label) }}
                        />
                      ))}
                      {meetings.map((s, i) => (
                        <span
                          key={`m${i}`}
                          title={`${s.title || t("timeMeetingLabel")} · ${hm(s.start)}–${hm(s.end)}`}
                          className="absolute bottom-1 h-[7px] min-w-[3px] rounded-[2px]"
                          style={{ left: at(s.start), width: width(s), background: MEETING_FILL }}
                        />
                      ))}
                    </div>
                    <span className={clsx("self-center text-right text-[13px] tabular-nums", d.total ? "font-semibold text-ink" : "text-ink-3")}>
                      {future ? "–" : d.total ? dur(d.total) : "0"}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-3">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className="inline-block h-2.5 w-4 rounded-[2px] bg-ink-3/60" />
                {t("timeWork")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className="inline-block h-[7px] w-4 rounded-[2px]" style={{ background: MEETING_FILL }} />
                {t("timeMeetingLabel")}
              </span>
            </p>
          </section>
        </>
      )}

      <section className="max-w-3xl rounded-lg bg-ink/[0.035] px-4 py-3">
        <h2 className="text-[13px] font-semibold text-ink">
          {t("timeHowTo")}
          <span className="ml-2 rounded bg-ink/[0.07] px-1.5 py-0.5 text-[11px] font-medium text-ink-2">{t("timeEstimate")}</span>
        </h2>
        <p className="mt-1 text-[13px] leading-[18px] text-ink-2">{t("timeHowText")}</p>
      </section>
    </div>
  );
}

function WeekLink({ href, label, wide, children }: { href: string | null; label: string; wide?: boolean; children: React.ReactNode }) {
  const cls = clsx(
    "flex h-6 items-center justify-center text-[12px] font-medium not-first:border-l not-first:border-line-strong/50 pointer-coarse:h-9",
    wide ? "px-2.5" : "w-7 pointer-coarse:w-10",
  );
  return href ? (
    <Link href={href} aria-label={label} title={label} className={clsx(cls, "text-ink transition-colors hover:bg-panel-3")}>
      {children}
    </Link>
  ) : (
    <span aria-disabled="true" aria-label={label} title={label} className={clsx(cls, "cursor-default text-ink-3/50")}>
      {children}
    </span>
  );
}
