import Link from "next/link";
import clsx from "clsx";
import { Activity, ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { activityByDay, firstActivityDate, weekActivity } from "@/lib/activity";
import { localDate, localTime } from "@/lib/config";
import { addDays, fmtDate, isDate, isoWeek, mondayOf } from "@/lib/dates";
import type { ContextItem, Task } from "@/lib/db";
import { listProjects } from "@/lib/db";
import { locale, t } from "@/lib/i18n";
import { capitalize } from "@/lib/format";
import { TaskList } from "@/components/TaskRow";
import { Counter, Empty, KIND_ICON, Markdown, PageTitle, ProjectChip, ProjectDot } from "@/components/ui";

const FIRST_ITEMS = 8;

type Group = { slug: string | null; context: ContextItem[]; done: Task[]; added: Task[] };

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
  const dayMax = Math.max(0, ...days.map((d) => d.context + d.done));
  const level = (n: number) => (n === 0 || dayMax === 0 ? 0 : Math.min(4, Math.ceil((4 * n) / dayMax)));

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <PageTitle>{t("weekReview")}</PageTitle>
          <p className="mt-1.5 text-sm text-ink-3">
            <span className="font-semibold text-ink">
              {t("week")} {week}
            </span>{" "}
            · {range}
          </p>
        </div>
        <nav aria-label={t("weekReview")} className="flex shrink-0 self-start overflow-hidden rounded-md border border-line bg-panel-2 shadow-btn sm:self-auto">
          <WeekLink href={hasPrev ? `/review?w=${prev}` : null} label={t("prevWeek")}>
            <ChevronLeft className="size-4" />
          </WeekLink>
          <WeekLink href={isCurrent ? null : "/review"} label={t("thisWeek")} wide>
            {t("thisWeek")}
          </WeekLink>
          <WeekLink href={hasNext ? `/review?w=${next}` : null} label={t("nextWeek")}>
            <ChevronRight className="size-4" />
          </WeekLink>
        </nav>
      </header>

      <section className="flex flex-col gap-4 rounded-panel border border-line bg-panel p-4 md:flex-row md:items-center md:justify-between md:gap-8">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4 md:flex md:gap-8">
          {stats.map((s) => (
            <div key={s.label} className="flex flex-col">
              <dt className="order-2 text-[12px] text-ink-3">{s.label}</dt>
              <dd className="order-1 text-[20px] leading-7 font-semibold">{s.value}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] text-ink-3">{t("perDay")}</span>
          <ol className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {days.map((d) => {
              const n = d.context + d.done;
              const future = d.date > today;
              return (
                <li
                  key={d.date}
                  className="flex flex-col items-center gap-1"
                  title={`${capitalize(fmtDate(d.date, lc, { weekday: "long", day: "numeric", month: "long" }))}: ${t("contextItems")} ${d.context} · ${t("tasksDone")} ${d.done}`}
                >
                  <span className={clsx("text-[11px]", d.date === today ? "font-semibold text-ink" : "text-ink-3")}>
                    {capitalize(fmtDate(d.date, lc, { weekday: "short" }))}
                  </span>
                  <span
                    aria-hidden
                    className={clsx("size-7 rounded-[4px]", future ? "border border-dashed border-line" : "outline outline-1 -outline-offset-1 outline-[var(--heat-edge)]")}
                    style={future ? undefined : { background: `var(--heat-${level(n)})` }}
                  />
                  <span className="text-[11px] text-ink-3">{future ? "–" : n}</span>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {list.length === 0 ? (
        <section className="rounded-panel border border-line bg-panel px-4 py-2">
          <Empty>{t("weekEmpty")}</Empty>
        </section>
      ) : (
        list.map((g) => {
          const p = g.slug ? byslug.get(g.slug) : null;
          return (
            <section
              key={g.slug ?? "-"}
              id={g.slug ? `p-${g.slug}` : "p-none"}
              className="scroll-mt-20 overflow-hidden rounded-panel border border-line bg-panel target:border-accent"
            >
              <header className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-line bg-panel-2 px-4 py-2">
                {g.slug ? (
                  <Link href={`/projects/${g.slug}`} className="flex min-w-0 items-center gap-2 text-[14px] font-semibold text-accent hover:underline">
                    <ProjectDot slug={g.slug} className="size-2.5" />
                    <span className="truncate">{p?.name || g.slug}</span>
                  </Link>
                ) : (
                  <span className="text-[14px] font-semibold text-ink">{t("noProject")}</span>
                )}
                <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3">
                  <Stat label={t("contextItems")} value={g.context.length} />
                  <Stat label={t("tasksDone")} value={g.done.length} />
                  <Stat label={t("tasksAdded")} value={g.added.length} />
                </span>
              </header>
              <div className="grid gap-x-8 gap-y-4 px-4 py-3 lg:grid-cols-5">
                <div className={clsx("min-w-0", g.slug ? "lg:col-span-3" : "lg:col-span-5")}>
                  <Sub title={t("contextItems")} />
                  {g.context.length ? <WeekItems items={g.context} /> : <Empty>{t("noActivity")}</Empty>}
                </div>
                {(g.slug || g.done.length > 0 || g.added.length > 0) && (
                  <div className={clsx("flex min-w-0 flex-col gap-4", g.slug ? "lg:col-span-2" : "lg:col-span-5")}>
                    {g.done.length > 0 && (
                      <div>
                        <Sub title={t("tasksDone")} />
                        <TaskList tasks={g.done} showProject={false} />
                      </div>
                    )}
                    {g.added.length > 0 && (
                      <div>
                        <Sub title={t("tasksAdded")} />
                        <TaskList tasks={g.added} showProject={false} />
                      </div>
                    )}
                    {p && (
                      <div>
                        <Sub title={t("leftOffNow")} />
                        <p className="text-[13.5px] leading-relaxed text-ink-2">{p.left_off || t("noLeftOff")}</p>
                        {p.next_step && (
                          <p className="mt-1.5 flex items-start gap-1.5 text-[13px] font-medium">
                            <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-ink-3" aria-hidden />
                            <span>{p.next_step}</span>
                          </p>
                        )}
                        {!isCurrent && <p className="mt-1.5 text-[12px] text-ink-3">{t("leftOffNowHint")}</p>}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>
          );
        })
      )}

      {quiet.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-[14px] font-semibold text-ink">
            {t("quietProjects")} <Counter>{quiet.length}</Counter>
          </h2>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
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
    "flex h-8 items-center justify-center border-line text-[13px] font-medium not-first:border-l",
    wide ? "px-3" : "w-9",
  );
  return href ? (
    <Link href={href} aria-label={label} title={label} className={clsx(cls, "text-ink hover:bg-panel-3")}>
      {children}
    </Link>
  ) : (
    <span aria-disabled="true" aria-label={label} title={label} className={clsx(cls, "cursor-not-allowed text-ink-3/50")}>
      {children}
    </span>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <span className={clsx("inline-flex items-center gap-1.5", value === 0 && "opacity-60")}>
      {label}
      <Counter>{value}</Counter>
    </span>
  );
}

function Sub({ title }: { title: string }) {
  return <h3 className="mb-1 text-[12px] font-semibold text-ink-3">{title}</h3>;
}

/** Compact, chronological list of the week's context items; each expands to its body. */
function WeekItems({ items }: { items: ContextItem[] }) {
  const lc = locale();
  const row = (c: ContextItem) => {
    const Icon = KIND_ICON[c.kind] || Activity;
    const day = localDate(new Date(c.ts));
    return (
      <li key={c.id} className="border-b border-line last:border-0">
        <details className="group py-1.5">
          <summary className="flex cursor-pointer list-none items-center gap-2.5 [&::-webkit-details-marker]:hidden">
            <span className="w-6 shrink-0 text-[11.5px] text-ink-3">{capitalize(fmtDate(day, lc, { weekday: "short" }))}</span>
            <Icon className="size-4 shrink-0 text-ink-3" aria-label={c.kind} />
            <span className="min-w-0 flex-1 truncate text-[13.5px]">{c.title}</span>
            <span className="clock hidden w-11 shrink-0 text-right text-[11.5px] text-ink-3 sm:inline">{localTime(c.ts)}</span>
            <ChevronRight className="size-3.5 shrink-0 text-ink-3 transition group-open:rotate-90" />
          </summary>
          <div className="mt-1.5 mb-1 ml-[60px] flex flex-col gap-1.5">
            {c.body ? <Markdown className="text-[13px]">{c.body}</Markdown> : null}
            {c.source_ref && (
              <p className="text-xs text-ink-3">
                {c.source_ref.startsWith("http") ? (
                  <a href={c.source_ref} target="_blank" className="underline underline-offset-2 hover:text-ink">
                    {t("source")}
                  </a>
                ) : (
                  <span className="font-mono">{c.source_ref.slice(0, 40)}</span>
                )}
              </p>
            )}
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
          <summary className="mt-1 inline-flex cursor-pointer list-none items-center gap-1 text-[12px] font-medium text-accent hover:underline group-open/more:hidden [&::-webkit-details-marker]:hidden">
            {t("showAll")} ({items.length})
          </summary>
          <ul className="flex flex-col border-t border-line">{items.slice(FIRST_ITEMS).map(row)}</ul>
        </details>
      )}
    </>
  );
}
