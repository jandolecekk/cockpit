import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  CircleDot,
  Flag,
  Hourglass,
  ListTodo,
  Sparkles,
  Activity,
} from "lucide-react";
import { getToday, listProjects } from "@/lib/db";
import { getConfig, localTime } from "@/lib/config";
import { capitalize, greeting, longDate, relTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { keepAll } from "./actions";
import { Card, Empty, KIND_ICON, Markdown, PageTitle, ProjectChip, ProjectDot, SectionTitle } from "@/components/ui";
import { DayStrip } from "@/components/DayStrip";
import { TaskList } from "@/components/TaskRow";
import { QuickAdd } from "@/components/QuickAdd";

export default function TodayPage() {
  const d = getToday();
  const names = Object.fromEntries(listProjects({ includeDone: true }).map((p) => [p.slug, p.name]));
  const overdue = d.dueToday.some((x) => x.due! < d.date);
  const stats = [
    { label: t("dueToday"), value: d.dueToday.length, tone: overdue ? "text-danger" : "text-ink" },
    { label: t("doing"), value: d.doing.length, tone: "text-ink" },
    { label: t("fresh"), value: d.fresh.length, tone: d.fresh.length ? "text-accent" : "text-ink" },
    { label: t("waiting"), value: d.waiting.length, tone: "text-ink" },
  ];
  const now = localTime(new Date()).split(":").map(Number);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[13px] text-ink-3">{capitalize(longDate())}</p>
          <PageTitle className="mt-1">
            {greeting()}, {getConfig().userName}
          </PageTitle>
        </div>
        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] lg:justify-end lg:pb-1">
          {stats.map(({ label, value, tone }) => (
            <div key={label} className="flex items-baseline gap-1.5">
              <dt className="text-ink-3">{label}</dt>
              <dd className={`font-semibold tabular-nums ${tone}`}>{value}</dd>
            </div>
          ))}
        </dl>
      </header>

      <DayStrip events={d.events} now={now[0] * 60 + now[1]} timezone={getConfig().timezone} />

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="flex flex-col gap-5 lg:col-span-2">
          <section className="rounded-panel border border-line bg-panel px-4 pt-3.5 pb-4 sm:px-5">
            <header className="mb-2 flex items-baseline gap-2">
              <SectionTitle>{t("brief")}</SectionTitle>
              {d.brief && <span className="ml-auto text-xs text-ink-3">{relTime(d.brief.created_at)}</span>}
            </header>
            {d.brief ? (
              <Markdown className="max-w-[72ch] text-[15px] text-ink">{d.brief.markdown}</Markdown>
            ) : (
              <Empty>{t("noBrief")}</Empty>
            )}
          </section>

          {d.fresh.length > 0 && (
            <Card
              title={t("fresh")}
              icon={Sparkles}
              count={d.fresh.length}
              action={
                <form action={keepAll}>
                  <button className="rounded-md px-2 py-1 text-xs font-semibold text-accent hover:bg-accent-soft">
                    {t("keepAll")}
                  </button>
                </form>
              }
            >
              <TaskList tasks={d.fresh} projectNames={names} triage />
            </Card>
          )}

          <Card title={t("dueToday")} icon={Flag} count={d.dueToday.length}>
            {d.dueToday.length ? <TaskList tasks={d.dueToday} projectNames={names} /> : <Empty>{t("allClear")}</Empty>}
            <div className="mt-2 border-t border-line pt-3">
              <QuickAdd projects={d.projects.map((p) => ({ slug: p.slug, name: p.name }))} defaultDue={d.date} />
            </div>
          </Card>

          {d.doing.length > 0 && (
            <Card title={t("doing")} icon={CircleDot} count={d.doing.length}>
              <TaskList tasks={d.doing} projectNames={names} />
            </Card>
          )}

          {d.upNext.length > 0 && (
            <Card
              title={t("upNext")}
              icon={ListTodo}
              count={d.todoCount - d.dueToday.filter((x) => x.status === "todo").length}
              action={
                <Link href="/tasks" className="text-xs text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink hover:decoration-ink">
                  {t("allTasks")}
                </Link>
              }
            >
              <TaskList tasks={d.upNext} projectNames={names} />
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-5">
          <Card title={t("calendar")} icon={CalendarDays} count={d.events.length}>
            {d.events.length ? (
              <ol className="flex flex-col divide-y divide-line">
                {d.events.map((e) => (
                  <li key={e.id} className="py-2 first:pt-1 last:pb-0">
                    <div className="clock text-[11.5px] text-ink-3">
                      {e.start}
                      {e.end ? `–${e.end}` : ""}
                    </div>
                    <div className="text-[14px] leading-snug">{e.title}</div>
                    {e.attendees && <div className="truncate text-xs text-ink-3">{e.attendees}</div>}
                  </li>
                ))}
              </ol>
            ) : (
              <Empty>{t("noEvents")}</Empty>
            )}
          </Card>

          <Card title={t("waiting")} icon={Hourglass} count={d.waiting.length}>
            {d.waiting.length ? <TaskList tasks={d.waiting} projectNames={names} /> : <Empty>{t("nothing")}</Empty>}
          </Card>
        </div>
      </div>

      <section className="flex flex-col gap-3 pt-2">
        <div className="flex items-baseline justify-between">
          <SectionTitle>{t("leftOff")}</SectionTitle>
          <Link href="/projects" className="text-xs text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink hover:decoration-ink">
            {t("projects")}
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {d.projects
            .filter((p) => p.status !== "personal")
            .slice(0, 6)
            .map((p) => (
              <Link
                key={p.slug}
                href={`/projects/${p.slug}`}
                className="group flex flex-col gap-2 rounded-panel border border-line bg-panel p-4 transition-colors hover:border-line-strong hover:bg-panel-2/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="display flex min-w-0 items-center gap-2 text-[17px]">
                    <ProjectDot slug={p.slug} className="size-2.5" />
                    <span className="truncate">{p.name}</span>
                  </span>
                  <span className="text-xs text-ink-3">{relTime(p.last_activity)}</span>
                </div>
                <p className="line-clamp-3 text-[13px] leading-relaxed text-ink-2">{p.left_off || t("noLeftOff")}</p>
                {p.next_step && (
                  <p className="mt-auto flex items-start gap-1.5 text-[13px] font-medium text-ink">
                    <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-ink-3" aria-hidden />
                    <span className="line-clamp-2">{p.next_step}</span>
                  </p>
                )}
                <div className="text-xs text-ink-3">
                  {p.open_tasks} {t("openTasks")}
                </div>
              </Link>
            ))}
        </div>
      </section>

      <Card title={t("recent")} icon={Activity}>
        {d.recent.length ? (
          <ul className="flex flex-col">
            {d.recent.slice(0, 10).map((c) => {
              const Icon = KIND_ICON[c.kind] || Activity;
              return (
                <li key={c.id} className="flex items-center gap-3 border-b border-line py-2 last:border-0">
                  <Icon className="size-4 shrink-0 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate text-[14px]">{c.title}</span>
                  {c.project && <ProjectChip slug={c.project} name={names[c.project]} />}
                  <span className="clock w-11 shrink-0 text-right text-[11.5px] text-ink-3">{localTime(c.ts)}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>{t("nothing")}</Empty>
        )}
      </Card>
    </div>
  );
}
