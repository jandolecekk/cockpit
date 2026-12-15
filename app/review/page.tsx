import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { Activity, ArrowRight, CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { activityByDay, dropReasonStats, firstActivityDate, triageStats, weekActivity } from "@/lib/activity";
import { DROP_REASONS, DROP_REASON_LABEL } from "@/lib/drop-reasons";
import { localDate, localTime } from "@/lib/config";
import { addDays, fmtDate, isDate, isoWeek, mondayOf } from "@/lib/dates";
import type { ContextItem, Task } from "@/lib/db";
import { listProjects, resumeFor } from "@/lib/db";
import { sourceUrl } from "@/lib/links";
import { SourceActions } from "@/components/SourceBits";
import { locale, t } from "@/lib/i18n";
import { capitalize } from "@/lib/format";
import { TaskRow } from "@/components/TaskRow";
import { ShowMore } from "@/components/ShowMore";
import { GROUP_LIMIT, hiddenCount } from "@/lib/today-view";
import { StaleTasks } from "@/components/StaleTasks";
import { weekTime } from "@/lib/worktime-store";
import { durationLabel } from "@/lib/ui-format";
import { staleTasks } from "@/lib/stale-tasks";
import { Empty, KIND_ICON, Markdown, PageTitle, ProjectChip, ProjectDot, SectionTitle } from "@/components/ui";

const FIRST_ITEMS = 8;

type Group = { slug: string | null; context: ContextItem[]; done: Task[]; added: Task[] };

/** "Week 50": the week the page shows, as in its heading. */
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ w?: string }> }): Promise<Metadata> {
  const { w } = await searchParams;
  const thisMonday = mondayOf(localDate());
  const requested = isDate(w) ? mondayOf(w) : thisMonday;
  return { title: `${t("week")} ${isoWeek(requested > thisMonday ? thisMonday : requested).week}` };
}

export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const { w } = await searchParams;
  const today = localDate();
  const thisMonday = mondayOf(today);
  const requested = isDate(w) ? mondayOf(w) : thisMonday;
  const monday = requested > thisMonday ? thisMonday : requested;
  const sunday = addDays(monday, 6);
  const first = firstActivityDate();
  const prev = addDays(monday, -7);
  const next = addDays(monday, 7);
  const hasPrev = !!first && prev >= mondayOf(first);
  const hasNext = next <= thisMonday;

  const data = weekActivity(monday);
  const time = weekTime(monday);
  const days = activityByDay({ from: monday, to: sunday });
  const projects = listProjects({ includeDone: true });
  const byslug = new Map(projects.map((p) => [p.slug, p]));

  const groups = new Map<string | null, Group>();
  const group = (slug: string | null) => {
    if (!groups.has(slug)) groups.set(slug, { slug, context: [], done: [], added: [] });
    return groups.get(slug)!;
  };
  for (const c of data.context) group(c.project).context.push(c);
  for (const x of data.done) group(x.project).done.push(x);
  for (const x of data.added) group(x.project).added.push(x);
  const size = (g: Group) => g.context.length + g.done.length + g.added.length;
  const list = [...groups.values()].sort((a, b) => (a.slug === null ? 1 : b.slug === null ? -1 : size(b) - size(a)));
  const quiet = projects.filter((p) => p.status === "active" && !groups.has(p.slug));

  const lc = locale();
  const { week } = isoWeek(monday);
  const range = new Intl.DateTimeFormat(lc, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).formatRange(
    new Date(monday + "T12:00:00Z"),
    new Date(sunday + "T12:00:00Z"),
  );
  const isCurrent = monday === thisMonday;
  const stats = [
    { label: t("contextItems"), value: data.context.length },
    { label: t("tasksDone"), value: data.done.length },
    { label: t("tasksAdded"), value: data.added.length },
    { label: t("activeProjects"), value: list.filter((g) => g.slug !== null).length },
  ];
  // How the week's new tasks were triaged (from the task history); shown once something was triaged.
  const triage = triageStats(monday);
  const triageRows = [
    { label: t("reviewKept"), value: triage.kept },
    { label: t("reviewPlanned"), value: triage.planned },
    { label: t("reviewAlreadyDone"), value: triage.done },
    { label: t("reviewDropped"), value: triage.dropped },
  ];
  // Why the week's dropped tasks from Claude were dropped; nothing when none were.
  const dropStats = dropReasonStats(monday);
  const dropReasons = [
    ...DROP_REASONS.map((r) => ({ label: t(DROP_REASON_LABEL[r]), value: dropStats[r] })),
    { label: t("dropReasonNone"), value: dropStats.none },
  ].filter((r) => r.value > 0);
  const dayMax = Math.max(0, ...days.map((d) => d.context + d.done));
  const level = (n: number) => (n === 0 || dayMax === 0 ? 0 : Math.min(4, Math.ceil((4 * n) / dayMax)));

  // An empty week reads as a state, not as a table of zeros: say why, and offer last week.
  const empty = list.length === 0;
  const lastWeek = empty && isCurrent && hasPrev ? weekActivity(prev) : null;

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-[13px] text-ink-3">
            {t("week")} {week}
            <span aria-hidden> · </span>
            {range}
          </p>
          <PageTitle className="mt-0.5">{t("weekReview")}</PageTitle>
        </div>
        {/* A push-button group as in Calendar: previous, this week, next. */}
        <nav
          aria-label={t("weekReview")}
          className="flex shrink-0 self-start overflow-hidden rounded-md bg-panel shadow-btn ring-1 ring-line-strong/60 ring-inset sm:self-auto"
        >
          <WeekLink href={hasPrev ? `/review?w=${prev}` : null} label={t("prevWeek")}>
            <ChevronLeft className="size-4" aria-hidden />
          </WeekLink>
          <WeekLink href={isCurrent ? null : "/review"} label={t("thisWeek")} wide>
            {t("thisWeek")}
          </WeekLink>
          <WeekLink href={hasNext ? `/review?w=${next}` : null} label={t("nextWeek")}>
            <ChevronRight className="size-4" aria-hidden />
          </WeekLink>
        </nav>
      </header>

      {empty ? (
        <section className="flex flex-col items-center gap-1 py-12 text-center">
          <CalendarDays className="mb-2 size-9 text-ink-3/70" strokeWidth={1.5} aria-hidden />
          <p className="text-[17px] leading-[22px] font-semibold text-ink">{t("weekEmpty")}</p>
          {isCurrent && <p className="max-w-[44ch] text-[13px] leading-[18px] text-ink-3">{hasPrev ? t("weekEmptyNow") : t("runSync")}</p>}
          {lastWeek && (
            <div className="mt-4 flex flex-col items-center gap-1.5">
              <Link
                href={`/review?w=${prev}`}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-accent-fill pr-3 pl-2 text-[13px] font-medium text-accent-ink transition hover:brightness-110 pointer-coarse:h-9"
              >
                <ChevronLeft className="size-4" aria-hidden />
                {t("lastWeek")}
              </Link>
              <span className="text-[12px] text-ink-3 tabular-nums">
                {t("contextItems")} {lastWeek.context.length} · {t("tasksDone")} {lastWeek.done.length} · {t("tasksAdded")}{" "}
                {lastWeek.added.length}
              </span>
            </div>
          )}
        </section>
      ) : (
        <section className="grid gap-x-12 gap-y-6 md:grid-cols-[minmax(0,260px)_minmax(0,1fr)]" aria-label={t("weekHint")}>
          {/* Quiet label/value rows, as in the Last sync card on Today. */}
          <dl className="flex flex-col text-[13px]">
            {stats.map((s) => (
              <div key={s.label} className="flex items-baseline gap-2 border-b border-line py-1.5 last:border-0">
                <dt className="text-ink-2">{s.label}</dt>
                <dd className="ml-auto font-semibold tabular-nums">{s.value}</dd>
              </div>
            ))}
            {time.total > 0 && (
              <div className="flex items-baseline gap-2 border-b border-line py-1.5 last:border-0">
                <dt className="text-ink-2">{t("timeInReview")}</dt>
                <dd className="ml-auto font-semibold tabular-nums">
                  <Link href={isCurrent ? "/time" : `/time?w=${monday}`} className="text-accent hover:underline hover:underline-offset-4">
                    {durationLabel(time.total)}
                  </Link>
                </dd>
              </div>
            )}
          </dl>
          <div className="flex min-w-0 flex-col gap-2">
            <span className="text-[12px] text-ink-3">{t("perDay")}</span>
            <ol className="grid max-w-md grid-cols-7 gap-1.5 sm:gap-2">
              {days.map((d) => {
                const n = d.context + d.done;
                const future = d.date > today;
                return (
                  <li
                    key={d.date}
                    className="flex flex-col items-center gap-1"
                    title={`${capitalize(fmtDate(d.date, lc, { weekday: "long", day: "numeric", month: "long" }))}: ${t("contextItems")} ${d.context} · ${t("tasksDone")} ${d.done}`}
                  >
                    <span className={clsx("text-[11px]", d.date === today ? "font-semibold text-accent" : "text-ink-3")}>
                      {capitalize(fmtDate(d.date, lc, { weekday: "short" }))}
                    </span>
                    <span
                      aria-hidden
                      className={clsx(
                        "h-8 w-full rounded-md",
                        future ? "border border-dashed border-line-strong/70" : "outline outline-1 -outline-offset-1 outline-[var(--heat-edge)]",
                      )}
                      style={future ? undefined : { background: `var(--heat-${level(n)})` }}
                    />
                    <span className="text-[11px] text-ink-3 tabular-nums">{future ? "–" : n}</span>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>
      )}

      {(triage.total > 0 || dropReasons.length > 0) && (
        <section className="flex flex-col gap-2" aria-label={t("reviewTriage")}>
          <SectionTitle count={triage.total || undefined}>{t("reviewTriage")}</SectionTitle>
          {triage.total > 0 && (
            <dl className="grid max-w-2xl grid-cols-2 gap-x-8 text-[13px] sm:grid-cols-4">
              {triageRows.map((s) => (
                <div key={s.label} className="flex items-baseline gap-2 border-b border-line py-1.5">
                  <dt className="text-ink-2">{s.label}</dt>
                  <dd className={clsx("ml-auto tabular-nums", s.value > 0 ? "font-semibold" : "text-ink-3")}>{s.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {triage.dropShare !== null && (
            <p className="max-w-2xl text-[13px] leading-[18px] text-ink-2">
              {t("reviewDropShare")}:{" "}
              <span className="font-semibold text-ink tabular-nums">
                {triage.claudeDropped}/{triage.claudeTotal} ({Math.round(triage.dropShare * 100)} %)
              </span>
              <span className="block text-[12px] leading-4 text-ink-3">{t("reviewDropShareHint")}</span>
            </p>
          )}
          {dropReasons.length > 0 && (
            <p className="max-w-2xl text-[13px] leading-[18px] text-ink-2">
              {t("reviewDropReasons")}:{" "}
              {dropReasons.map((r, i) => (
                <span key={r.label}>
                  {i > 0 && <span aria-hidden> · </span>}
                  {r.label.toLocaleLowerCase(locale())} <span className="font-semibold text-ink tabular-nums">{r.value}</span>
                </span>
              ))}
            </p>
          )}
        </section>
      )}

      {list.map((g) => {
        const p = g.slug ? byslug.get(g.slug) : null;
        return (
          <section key={g.slug ?? "-"} id={g.slug ? `p-${g.slug}` : "p-none"} className="group/sec scroll-mt-20">
            <header className="flex min-h-8 flex-wrap items-baseline gap-x-4 gap-y-0.5 pb-2">
              {g.slug ? (
                <h2 className="min-w-0 self-center text-[17px] leading-[22px] font-semibold tracking-[-0.01em] text-ink group-target/sec:text-accent">
                  <Link href={`/projects/${g.slug}`} className="flex min-w-0 items-center gap-2 rounded hover:underline hover:decoration-ink-3/60 hover:underline-offset-4">
                    <ProjectDot slug={g.slug} className="size-2.5" />
                    <span className="truncate">{p?.name || g.slug}</span>
                  </Link>
                </h2>
              ) : (
                <SectionTitle>{t("noProject")}</SectionTitle>
              )}
              <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12px] text-ink-3 sm:ml-auto">
                <Stat label={t("contextItems")} value={g.context.length} />
                <Stat label={t("tasksDone")} value={g.done.length} />
                <Stat label={t("tasksAdded")} value={g.added.length} />
              </span>
            </header>
            <div className="grid gap-x-10 gap-y-5 lg:grid-cols-5">
              <div className={clsx("min-w-0", g.slug ? "lg:col-span-3" : "lg:col-span-5")}>
                <Sub title={t("contextItems")} />
                {g.context.length ? <WeekItems items={g.context} /> : <Empty>{t("noActivity")}</Empty>}
              </div>
              {(g.slug || g.done.length > 0 || g.added.length > 0) && (
                <div className={clsx("flex min-w-0 flex-col gap-5", g.slug ? "lg:col-span-2" : "lg:col-span-5")}>
                  {g.done.length > 0 && (
                    <div>
                      <Sub title={t("tasksDone")} />
                      <WeekTasks tasks={g.done} />
                    </div>
                  )}
                  {g.added.length > 0 && (
                    <div>
                      <Sub title={t("tasksAdded")} />
                      <WeekTasks tasks={g.added} />
                    </div>
                  )}
                  {p && (
                    <div>
                      <Sub title={t("leftOffNow")} />
                      <p className="text-[14px] leading-5 text-ink-2">{p.left_off || t("noLeftOff")}</p>
                      {p.next_step && (
                        <p className="mt-1.5 flex items-start gap-1.5 text-[13px] leading-[18px] font-medium text-ink">
                          <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-accent" aria-hidden />
                          <span>{p.next_step}</span>
                        </p>
                      )}
                      {!isCurrent && <p className="mt-1.5 text-[12px] leading-4 text-ink-3">{t("leftOffNowHint")}</p>}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        );
      })}

      {/* What sits without a date is a question for now, not for a past week. */}
      {isCurrent && <StaleTasks tasks={staleTasks(today)} today={today} projectNames={Object.fromEntries(projects.map((p) => [p.slug, p.name]))} />}

      {quiet.length > 0 && (
        <section className="flex flex-col gap-2">
          <SectionTitle count={quiet.length}>{t("quietProjects")}</SectionTitle>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {quiet.map((p) => (
              <ProjectChip key={p.slug} slug={p.slug} name={p.name} />
            ))}
          </div>
        </section>
      )}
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

function Stat({ label, value }: { label: string; value: number }) {
  return (
    // A zero stays in the secondary label colour (5.1:1 on white, 6.5:1 in dark); a faded one fell under 3:1.
    // What sets a non-zero count apart is its weight and the darker ink, not a dimmer zero.
    <span className="whitespace-nowrap">
      {label} <span className={clsx("tabular-nums", value > 0 && "font-semibold text-ink-2")}>{value}</span>
    </span>
  );
}

/**
 * The tasks done or added in a project's week: the first five and "Show N more", which opens the
 * rest in place, so a long list does not leave the context column beside it half empty.
 */
function WeekTasks({ tasks }: { tasks: Task[] }) {
  const hidden = hiddenCount(tasks.length, GROUP_LIMIT);
  return (
    <ShowMore limit={hidden ? GROUP_LIMIT : tasks.length} more={t("showMore").replace("{n}", String(hidden))} less={t("showLess")}>
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} showProject={false} />
      ))}
    </ShowMore>
  );
}

function Sub({ title }: { title: string }) {
  return <h3 className="pb-1 text-[13px] leading-[18px] font-semibold text-ink-3">{title}</h3>;
}

/** Compact, chronological list of the week's context items; each expands to its body. */
function WeekItems({ items }: { items: ContextItem[] }) {
  const lc = locale();
  const row = (c: ContextItem) => {
    const Icon = KIND_ICON[c.kind] || Activity;
    const day = localDate(new Date(c.ts));
    return (
      // Inset separator: starts under the title, after the day and the kind icon.
      <li
        key={c.id}
        className="relative after:absolute after:right-0 after:bottom-0 after:left-[62px] after:h-px after:bg-line last:after:hidden"
      >
        <details className="group">
          <summary className="-mx-2 flex min-h-10 cursor-pointer list-none items-center gap-2.5 rounded-lg px-2 py-2 transition-colors hover:bg-panel-2/70 [&::-webkit-details-marker]:hidden">
            <span className="w-7 shrink-0 text-[12px] text-ink-3">{capitalize(fmtDate(day, lc, { weekday: "short" }))}</span>
            <Icon className="size-4 shrink-0 text-ink-3" aria-label={c.kind} />
            <span className="min-w-0 flex-1 truncate text-[14px] leading-5 text-ink">{c.title}</span>
            <span className="clock hidden shrink-0 text-right text-[12px] text-ink-3 sm:inline">{localTime(c.ts)}</span>
            <ChevronRight className="size-3.5 shrink-0 text-ink-3 transition group-open:rotate-90" aria-hidden />
          </summary>
          <div className="mb-2.5 ml-[62px] flex flex-col gap-1.5">
            {c.body ? <Markdown className="text-[13px]">{c.body}</Markdown> : null}
            {(() => {
              const url = sourceUrl(c);
              const resume = c.kind === "session" ? resumeFor(c.source_ref, c.project) : null;
              if (!url && !resume && !c.source_ref) return null;
              return (
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[12px] text-ink-3">
                  <SourceActions url={url} resume={resume} labels={{ open: t("openSource"), resume: t("resume"), copied: t("copied") }} />
                  {!url && !resume && <span className="font-mono">{c.source_ref!.slice(0, 40)}</span>}
                </p>
              );
            })()}
          </div>
        </details>
      </li>
    );
  };
  return (
    <>
      <ul className="flex flex-col">{items.slice(0, FIRST_ITEMS).map(row)}</ul>
      {items.length > FIRST_ITEMS && (
        <details className="group/more">
          <summary className="mt-1.5 inline-flex cursor-pointer list-none items-center gap-1 rounded text-[13px] text-accent hover:underline group-open/more:hidden [&::-webkit-details-marker]:hidden">
            {t("showAll")} ({items.length})
          </summary>
          <ul className="flex flex-col">{items.slice(FIRST_ITEMS).map(row)}</ul>
        </details>
      )}
    </>
  );
}
