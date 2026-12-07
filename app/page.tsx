import Link from "next/link";
import { AlertTriangle, ArrowRight, ChevronRight } from "lucide-react";
import { getSyncActivity, getToday, listProjects, listSessions, type SessionRow, type Task } from "@/lib/db";
import { getConfig, localDate, localTime } from "@/lib/config";
import { fridayAhead, missedWorkdays } from "@/lib/dates";
import { briefLead, capitalize, daysSince, durationLabel, greeting, longDate, relTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { keepAll } from "./actions";
import { Card, Empty, Markdown, PageTitle, Pill, ProjectDot, SectionTitle } from "@/components/ui";
import { DayStrip } from "@/components/DayStrip";
import { TaskList } from "@/components/TaskRow";
import { TaskOpen } from "@/components/TaskOpen";
import { TriageKeys } from "@/components/TriageKeys";
import { QuickAdd } from "@/components/QuickAdd";

const toMin = (hhmm: string | null) => {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(":").map(Number);
  return Number.isFinite(h) ? h * 60 + (m || 0) : null;
};

/**
 * Today, in the order of a morning: what Claude added (triage), what is on today, the day's
 * meetings, who I'm waiting on, what the last sync did, and where each project stands.
 * See docs/prior-art.md, "UI: the Today page".
 */
export default function TodayPage() {
  const d = getToday();
  const allProjects = listProjects({ includeDone: true });
  const names = Object.fromEntries(allProjects.map((p) => [p.slug, p.name]));
  const sync = getSyncActivity(d.lastSync);
  // A fresh install: no sync has run yet, so show how to start instead of empty boxes.
  const firstRun = !d.lastSync;
  const now = localTime(new Date()).split(":").map(Number);

  // One "Today" list: overdue and due first (oldest due on top), then what is in progress.
  const dueSorted = [...d.dueToday].sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : a.priority - b.priority));
  // New tasks are triaged in their own section first, so they don't repeat in the lists below.
  const seen = (x: Task) => x.reviewed !== 0;
  const todayList = [...dueSorted, ...d.doing].filter(seen);
  // Not planned yet, most important and oldest first (getToday sorts), with Today / Tomorrow / By Friday.
  const laterTodo = d.later.filter(seen);
  const upNext = laterTodo.slice(0, 8);
  const overdue = d.open.filter((x) => x.due && x.due < d.date && x.status !== "waiting");
  const waiting = d.waiting; // follow-ups due first
  const plan = { week: fridayAhead(d.date) !== null };

  const meetingMin = d.events.reduce((sum, e) => {
    const s = toMin(e.start);
    const end = toMin(e.end);
    return s !== null && end !== null && end > s ? sum + (end - s) : sum;
  }, 0);

  const lead = d.brief ? briefLead(d.brief.markdown) : "";
  const stats = [
    { label: t("meetings"), value: d.events.length ? `${d.events.length} · ${durationLabel(meetingMin)}` : "0", tone: "text-ink" },
    { label: t("fresh"), value: d.fresh.length, tone: d.fresh.length ? "text-accent" : "text-ink" },
    { label: t("overdueCount"), value: overdue.length, tone: overdue.length ? "text-danger" : "text-ink" },
    { label: t("waiting"), value: d.waiting.length, tone: "text-ink" },
  ];

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between lg:gap-8">
        <div className="min-w-0 max-w-[78ch]">
          <p className="text-[13px] text-ink-3">{capitalize(longDate())}</p>
          <PageTitle className="mt-1">
            {greeting()}, {getConfig().userName}
          </PageTitle>
          {lead && <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{lead}</p>}
        </div>
        <dl className="flex shrink-0 flex-wrap gap-x-5 gap-y-1 text-[13px] lg:max-w-80 lg:justify-end lg:pt-6">
          {stats.map(({ label, value, tone }) => (
            <div key={label} className="flex items-baseline gap-1.5">
              <dt className="text-ink-3">{capitalize(label)}</dt>
              <dd className={`font-semibold tabular-nums ${tone}`}>{value}</dd>
            </div>
          ))}
        </dl>
      </header>

      <DayStrip events={d.events} now={now[0] * 60 + now[1]} timezone={getConfig().timezone} />

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-5 lg:col-span-2">
          {d.fresh.length > 0 && (
            <section className="overflow-hidden rounded-panel border border-accent/50 bg-panel">
              <header className="flex min-h-11 items-center gap-2 border-b border-line bg-accent-soft px-4 py-2">
                <SectionTitle count={d.fresh.length}>{t("fresh")}</SectionTitle>
                <form action={keepAll} className="ml-auto">
                  <button className="inline-flex h-7 items-center rounded-md border border-line bg-panel px-2.5 text-[12px] font-medium text-ink shadow-btn transition-colors hover:bg-panel-3">
                    {t("keepAll")}
                  </button>
                </form>
              </header>
              <div className="px-4 py-2">
                <TriageKeys>
                  <TaskList tasks={d.fresh} projectNames={names} triage />
                </TriageKeys>
                <p className="hidden pt-2 pb-1 text-[11.5px] text-ink-3 pointer-fine:block">{t("triageKeys")}</p>
              </div>
            </section>
          )}

          {firstRun && <GetStarted />}

          <Card title={t("today")} count={todayList.length}>
            {todayList.length ? (
              <TaskList tasks={todayList} projectNames={names} age="created" />
            ) : (
              <Empty>
                {firstRun && !d.open.length
                  ? t("nothingYet")
                  : d.fresh.length
                    ? t("allClear")
                    : `${t("allClear")} ${t("triageDone")}`}
              </Empty>
            )}
            <div className="mt-2 border-t border-line pt-3">
              <QuickAdd projects={d.projects.map((p) => ({ slug: p.slug, name: p.name }))} defaultDue={d.date} />
            </div>
          </Card>

          {upNext.length > 0 && (
            <Card
              title={t("upNext")}
              count={laterTodo.length}
              action={
                <Link href="/tasks" className="text-[13px] text-accent hover:underline">
                  {t("allTasks")}
                </Link>
              }
            >
              <TriageKeys>
                <TaskList tasks={upNext} projectNames={names} plan={plan} age="created" />
              </TriageKeys>
              {laterTodo.length > upNext.length && (
                <p className="pt-1 text-[12px] text-ink-3">
                  + {laterTodo.length - upNext.length} {t("moreInTasks")}
                </p>
              )}
              <p className="hidden pt-1 pb-1 text-[11.5px] text-ink-3 pointer-fine:block">{t("planKeys")}</p>
            </Card>
          )}

          {d.brief && (
            <details className="group overflow-hidden rounded-panel border border-line bg-panel">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 bg-panel-2 px-4 py-2 select-none [&::-webkit-details-marker]:hidden">
                <ChevronRight className="size-4 text-ink-3 transition-transform group-open:rotate-90" aria-hidden />
                <SectionTitle as="h3">{t("fullBrief")}</SectionTitle>
                <span className="ml-auto text-xs text-ink-3">{relTime(d.brief.created_at)}</span>
              </summary>
              <Markdown className="max-w-[72ch] border-t border-line px-4 py-3 text-[14px] text-ink">{d.brief.markdown}</Markdown>
            </details>
          )}
          {!d.brief && !firstRun && (
            <Card title={t("brief")}>
              <Empty>{t("noBrief")}</Empty>
            </Card>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <Card title={t("waiting")} count={d.waiting.length}>
            {waiting.length ? <TaskList tasks={waiting} projectNames={names} age="updated" /> : <Empty>{t("nothing")}</Empty>}
            {waiting.length > 0 && <p className="pt-1 text-[11.5px] text-ink-3">{t("followUpHint")}</p>}
          </Card>

          <SyncCard sync={sync} />
        </div>
      </div>

      <ProjectsBox
        projects={allProjects.filter((p) => p.status === "active")}
        open={d.open}
        today={d.date}
        lastSession={Object.fromEntries(listSessions({ latestPerProject: true, limit: 200 }).map((x) => [x.project, x]))}
      />
    </div>
  );
}

function GetStarted() {
  const steps = [
    { title: t("start1Title"), body: t("start1") },
    { title: t("start2Title"), body: t("start2") },
    { title: t("start3Title"), body: t("start3") },
  ];
  return (
    <section className="overflow-hidden rounded-panel border border-accent/50 bg-panel">
      <header className="flex min-h-11 items-center border-b border-line bg-accent-soft px-4 py-2">
        <SectionTitle>{t("getStarted")}</SectionTitle>
      </header>
      <ol className="flex flex-col gap-3 px-4 py-3">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-line bg-panel-2 text-[12px] font-semibold tabular-nums text-ink-2">
              {i + 1}
            </span>
            <div className="min-w-0 text-[13px] leading-relaxed">
              <p className="font-semibold text-ink">{s.title}</p>
              <p className="text-ink-2">{s.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function SyncCard({ sync }: { sync: ReturnType<typeof getSyncActivity> }) {
  if (!sync) {
    return (
      <Card title={t("lastSyncTitle")}>
        <Empty>
          {t("neverSynced")}. {t("runSync")}
        </Empty>
      </Card>
    );
  }
  // Stale when a working morning went by without a sync (a Friday sync is fine on Monday).
  const stale = missedWorkdays(localDate(new Date(sync.run.window_end)), localDate()) > 0;
  const stillNew = sync.created.filter((x) => x.reviewed === 0 && x.status !== "dropped").length;
  return (
    <Card
      title={t("lastSyncTitle")}
      action={<span className="text-xs text-ink-3">{relTime(sync.run.window_end)}</span>}
    >
      <div className="flex flex-col gap-3 py-1">
        {stale && (
          <p className="flex items-start gap-2 rounded-md border border-warn/50 bg-warn-soft px-2.5 py-2 text-[12.5px] text-ink">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden />
            {t("syncStale")}
          </p>
        )}
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
          <div className="flex items-baseline gap-1.5">
            <dt className="text-ink-3">{t("syncCreated")}</dt>
            <dd className="font-semibold tabular-nums">
              {sync.created.length}
              {stillNew > 0 && <span className="ml-1 font-normal text-accent">({stillNew} {t("stillNew")})</span>}
            </dd>
          </div>
          <div className="flex items-baseline gap-1.5">
            <dt className="text-ink-3">{t("syncClosed")}</dt>
            <dd className="font-semibold tabular-nums">{sync.closed.length}</dd>
          </div>
          {sync.contextCount > 0 && (
            <div className="flex items-baseline gap-1.5">
              <dd className="font-semibold tabular-nums">{sync.contextCount}</dd>
              <dt className="text-ink-3">{t("syncContext")}</dt>
            </div>
          )}
        </dl>
        {sync.closed.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {sync.closed.map((c) => (
              <li key={c.id}>
                <TaskOpen id={c.id} className="cursor-pointer rounded text-[13px] leading-snug hover:text-accent">
                  <span className="text-ink-2 line-through decoration-ink-3/60">{c.title}</span>
                  {c.evidence && <span className="block truncate text-[11.5px] text-ink-3">{c.evidence}</span>}
                </TaskOpen>
              </li>
            ))}
          </ul>
        )}
        {sync.run.summary && <p className="text-[12.5px] leading-relaxed text-ink-3">{sync.run.summary}</p>}
      </div>
    </Card>
  );
}

function ProjectsBox({
  projects,
  open,
  today,
  lastSession,
}: {
  projects: ReturnType<typeof listProjects>;
  open: Task[];
  today: string;
  /** The newest session of each project: its uncommitted files are work in progress. */
  lastSession: Record<string, SessionRow>;
}) {
  return (
    <section className="overflow-hidden rounded-panel border border-line bg-panel">
      <header className="flex min-h-11 items-center gap-2 border-b border-line bg-panel-2 px-4 py-2">
        <SectionTitle count={projects.length}>{t("leftOff")}</SectionTitle>
        <Link href="/projects" className="ml-auto text-[13px] text-accent hover:underline">
          {t("projects")}
        </Link>
      </header>
      {projects.length ? (
        <ul className="divide-y divide-line">
          {projects.map((p) => {
            const late = open.filter((x) => x.project === p.slug && x.due && x.due < today && x.status !== "waiting").length;
            const quiet = daysSince(p.last_activity);
            return (
              <li key={p.slug}>
                <Link
                  href={`/projects/${p.slug}`}
                  className="group grid gap-x-5 gap-y-1 px-4 py-3 transition-colors hover:bg-panel-2 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_auto]"
                >
                  <div className="flex min-w-0 items-baseline gap-2 sm:flex-col sm:gap-0.5">
                    <span className="flex min-w-0 items-center gap-2 text-[14px] font-semibold text-accent group-hover:underline">
                      <ProjectDot slug={p.slug} className="size-2.5" />
                      <span className="truncate">{p.name}</span>
                    </span>
                    <span className="text-xs text-ink-3 sm:pl-[18px]">{relTime(p.last_activity)}</span>
                  </div>
                  <div className="min-w-0 text-[13px] leading-relaxed">
                    <p className="line-clamp-2 text-ink-2">{p.left_off || t("noLeftOff")}</p>
                    {p.next_step && (
                      <p className="mt-0.5 flex items-start gap-1.5 font-medium text-ink">
                        <ArrowRight className="mt-[3px] size-3.5 shrink-0 text-ink-3" aria-hidden />
                        <span className="line-clamp-1">{p.next_step}</span>
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-start gap-1.5 sm:justify-end">
                    {late > 0 && (
                      <Pill tone="danger">
                        {late} {t("overdueCount")}
                      </Pill>
                    )}
                    {!!lastSession[p.slug]?.dirty_files && (
                      <Pill tone="warn">
                        {lastSession[p.slug].dirty_files} {t("uncommitted")}
                      </Pill>
                    )}
                    {quiet >= 7 && (
                      <Pill tone="warn">
                        {t("quiet")} {quiet} d
                      </Pill>
                    )}
                    <Pill>
                      {p.open_tasks} {t("openTasks")}
                    </Pill>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="px-4">
          <Empty>{t("noProjects")}</Empty>
        </div>
      )}
    </section>
  );
}
