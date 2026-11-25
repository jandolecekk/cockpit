import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  CircleDot,
  Flag,
  Hourglass,
  ListTodo,
  Sparkles,
  Sun,
  Activity,
} from "lucide-react";
import { getToday, listProjects } from "@/lib/db";
import { getConfig, localTime } from "@/lib/config";
import { capitalize, greeting, longDate, relTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { keepAll } from "./actions";
import { Card, Empty, KIND_ICON, Markdown, ProjectChip } from "@/components/ui";
import { TaskList } from "@/components/TaskRow";
import { QuickAdd } from "@/components/QuickAdd";

export default function TodayPage() {
  const d = getToday();
  const names = Object.fromEntries(listProjects({ includeDone: true }).map((p) => [p.slug, p.name]));
  const stats = [
    { label: t("dueToday"), value: d.dueToday.length, icon: Flag, tone: d.dueToday.some((x) => x.due! < d.date) ? "text-danger" : "text-ink" },
    { label: t("doing"), value: d.doing.length, icon: CircleDot, tone: "text-ink" },
    { label: t("fresh"), value: d.fresh.length, icon: Sparkles, tone: d.fresh.length ? "text-accent" : "text-ink" },
    { label: t("waiting"), value: d.waiting.length, icon: Hourglass, tone: "text-ink" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1 pt-1">
        <p className="text-sm text-ink-3">{capitalize(longDate())}</p>
        <h1 className="text-[24px] font-semibold tracking-tight">
          {greeting()}, {getConfig().userName}
        </h1>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(({ label, value, icon: Icon, tone }) => (
          <div key={label} className="rounded-2xl border border-line bg-panel px-4 py-3 shadow-card">
            <div className="flex items-center gap-1.5 text-xs text-ink-3">
              <Icon className="size-3.5" />
              {label}
            </div>
            <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{value}</div>
          </div>
        ))}
      </div>

      <section className="relative overflow-hidden rounded-2xl border border-line bg-panel p-5 shadow-card">
        <div className="absolute inset-y-0 left-0 w-1 bg-accent" />
        <div className="mb-2 flex items-center gap-2">
          <Sun className="size-4 text-accent" />
          <h2 className="text-[13px] font-semibold tracking-wide text-ink-2 uppercase">{t("brief")}</h2>
          {d.brief && <span className="ml-auto text-xs text-ink-3">{relTime(d.brief.created_at)}</span>}
        </div>
        {d.brief ? <Markdown className="text-[15px] text-ink">{d.brief.markdown}</Markdown> : <Empty>{t("noBrief")}</Empty>}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          {d.fresh.length > 0 && (
            <Card
              title={t("fresh")}
              icon={Sparkles}
              count={d.fresh.length}
              action={
                <form action={keepAll}>
                  <button className="rounded-lg px-2 py-1 text-xs font-medium text-accent hover:bg-accent-soft">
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
                <Link href="/tasks" className="inline-flex items-center gap-1 text-xs text-ink-3 hover:text-ink">
                  {t("allTasks")} <ArrowRight className="size-3" />
                </Link>
              }
            >
              <TaskList tasks={d.upNext} projectNames={names} />
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-6">
          <Card title={t("calendar")} icon={CalendarDays} count={d.events.length}>
            {d.events.length ? (
              <ol className="relative flex flex-col gap-3 border-l border-line pl-4">
                {d.events.map((e) => (
                  <li key={e.id} className="relative">
                    <span className="absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-panel bg-accent" />
                    <div className="text-xs font-medium text-ink-3 tabular-nums">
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

      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between px-1">
          <h2 className="text-[13px] font-semibold tracking-wide text-ink-2 uppercase">{t("leftOff")}</h2>
          <Link href="/projects" className="inline-flex items-center gap-1 text-xs text-ink-3 hover:text-ink">
            {t("projects")} <ArrowRight className="size-3" />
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
                className="group flex flex-col gap-2 rounded-2xl border border-line bg-panel p-4 shadow-card transition hover:-translate-y-0.5 hover:border-accent/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">
                    <ProjectChip slug={p.slug} name={p.name} link={false} />
                  </span>
                  <span className="text-xs text-ink-3">{relTime(p.last_activity)}</span>
                </div>
                <p className="line-clamp-3 text-[13px] leading-relaxed text-ink-2">{p.left_off || t("noLeftOff")}</p>
                {p.next_step && (
                  <p className="mt-auto flex items-start gap-1.5 text-[13px] text-ink">
                    <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-accent" />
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
                  <span className="w-12 shrink-0 text-right text-xs text-ink-3 tabular-nums">{localTime(c.ts)}</span>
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
