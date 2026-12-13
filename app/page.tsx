import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { AlertTriangle, ArrowRight, ChevronRight } from "lucide-react";
import { getSyncActivity, getToday, latestTaskSessions, listProjects, listSessions, syncUndoPreview, syncUndoResult, type SessionRow, type Task } from "@/lib/db";
import { SyncRedo, SyncUndo } from "@/components/SyncUndo";
import { syncUndoQuestion, syncUndoneText } from "@/lib/sync-undo";
import { InProgress } from "@/components/InProgress";
import { getConfig, localDate, localTime, workdayConfig } from "@/lib/config";
import { fridayAhead, missedWorkdays } from "@/lib/dates";
import { followUpDue } from "@/lib/waiting";
import { briefLead, capitalize, daysSince, greeting, longDate, relTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { shortcutHint } from "@/lib/shortcuts";
import { keepAll } from "./actions";
import { CloseDayPrompt } from "@/components/CloseDay";
import { Card, Empty, Markdown, PageTitle, Pill, SectionTitle } from "@/components/ui";
import { projectColor, todayEmptyText } from "@/lib/ui-format";
import { DayStrip } from "@/components/DayStrip";
import { NextMeeting } from "@/components/MeetingPrep";
import { getDayPreps } from "@/lib/meeting-prep";
import { TaskList } from "@/components/TaskRow";
import { GroupedTasks } from "@/components/GroupedTasks";
import { TodayViewSwitch } from "@/components/TodayViewSwitch";
import { TODAY_VIEW_COOKIE, UP_NEXT_LIMIT, capByProject, isTodayTask, parseTodayView } from "@/lib/today-view";
import { DayLoad } from "@/components/DayLoad";
import { TaskOpen } from "@/components/TaskOpen";
import { TriageKeys } from "@/components/TriageKeys";
import { QuickAdd } from "@/components/QuickAdd";
import { StaleHint } from "@/components/StaleTasks";
import { staleTasks } from "@/lib/stale-tasks";

export function generateMetadata(): Metadata {
  // The layout's "%s · Cockpit" template applies to child segments only, not to this page beside it.
  return { title: { absolute: `${t("today")} · Cockpit` } };
}

/**
 * Today, in the order of a morning: what Claude added (triage), what is on today, the day's
 * meetings, who I'm waiting on, what the last sync did, and where each project stands.
 * See docs/prior-art.md, "UI: the Today page".
 */
export default async function TodayPage() {
  // List or by project, remembered per browser (components/TodayViewSwitch.tsx).
  const view = parseTodayView((await cookies()).get(TODAY_VIEW_COOKIE)?.value);
  const d = getToday();
  const allProjects = listProjects({ includeDone: true });
  const names = Object.fromEntries(allProjects.map((p) => [p.slug, p.name]));
  const sync = getSyncActivity(d.lastSync);
  // A fresh install: no sync has run yet, so show how to start instead of empty boxes.
  const firstRun = !d.lastSync;
  const now = localTime(new Date()).split(":").map(Number);
  const nowMin = now[0] * 60 + now[1];
  // Prep for today's meetings with someone the cockpit knows (lib/meeting-prep.ts).
  const preps = getDayPreps(d.events);
  const timezone = getConfig().timezone;

  // One "Today" list: overdue and due first (oldest due on top), then what is in progress.
  const dueSorted = [...d.dueToday].sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : a.priority - b.priority));
  // New tasks are triaged in their own section first, so they don't repeat in the lists below.
  const seen = (x: Task) => x.reviewed !== 0;
  // In progress leads the Today list, each task with the session opened for it; the rest follows.
  // Both come from one rule (isTodayTask), which the day load under the strip counts too.
  const inProgress = d.open.filter((x) => isTodayTask(x, d.date) && x.status === "doing");
  const taskSessions = latestTaskSessions(inProgress.map((x) => x.id));
  const todayList = dueSorted.filter((x) => isTodayTask(x, d.date) && x.status !== "doing");
  // Not planned yet, most important and oldest first (getToday sorts), with Today / Tomorrow / By Friday.
  const laterTodo = d.later.filter(seen);
  // A shortlist in both views: the top few in the flat list, a few of each project by project.
  const upNextShown = view === "list" ? Math.min(laterTodo.length, UP_NEXT_LIMIT) : capByProject(laterTodo).shown;
  const overdue = d.open.filter((x) => x.due && x.due < d.date && x.status !== "waiting");
  const waiting = d.waiting; // follow-ups due first
  const followUps = waiting.filter((x) => followUpDue(x, d.date)).length;
  const plan = { week: fridayAhead(d.date) !== null };


  const lead = d.brief ? briefLead(d.brief.markdown) : "";

  return (
    <div className="flex flex-col gap-8">
      <header className="max-w-[72ch]">
        <p className="text-[13px] text-ink-3">
          {capitalize(longDate())}
          <span aria-hidden> · </span>
          {d.lastSync ? (d.lastSync.undone_at ? t("syncUndoneShort") : `${t("synced")} ${relTime(d.lastSync.window_end)}`) : t("neverSynced")}
        </p>
        <PageTitle className="mt-0.5">
          {greeting()}, {getConfig().userName}
        </PageTitle>
        {lead && <p className="mt-2 text-[15px] leading-[22px] text-ink-2">{lead}</p>}
        <CloseDayPrompt />
      </header>

      <div className="-mt-3">
        <DayStrip events={d.events} now={nowMin} timezone={timezone} preps={preps} />
        <DayLoad
          date={d.date}
          events={d.events.map((e) => ({ start: e.start, end: e.end }))}
          tasks={inProgress.length + todayList.length}
          workday={workdayConfig()}
          now={{ date: localDate(), min: nowMin }}
        />
      </div>

      {/* On a narrow screen the next meeting comes before the lists; on a wide one it leads the side column. */}
      <NextMeeting events={d.events} preps={preps} now={nowMin} timezone={timezone} className="lg:hidden" />

      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,300px)]">
        <div className="flex min-w-0 flex-col gap-8">
          {d.fresh.length > 0 && (
            // The one tinted surface on the page: what Claude added overnight, to sort first.
            <section className="rounded-panel bg-accent-soft/70 px-4 pt-3 pb-2" aria-labelledby="fresh-title">
              <header className="flex min-h-8 items-center gap-2">
                <SectionTitle count={d.fresh.length} className="[&]:text-[17px]">
                  <span id="fresh-title">{t("fresh")}</span>
                </SectionTitle>
                <form action={keepAll} className="ml-auto">
                  <button className="inline-flex h-6 items-center rounded-md bg-panel px-2.5 text-[12px] font-medium text-ink shadow-btn ring-1 ring-line-strong/60 ring-inset transition-colors hover:bg-panel-3 pointer-coarse:h-9 pointer-coarse:px-3">
                    {t("keepAll")}
                  </button>
                </form>
              </header>
              <TriageKeys>
                <TaskList tasks={d.fresh} projectNames={names} triage />
              </TriageKeys>
              <p className="hidden pt-1.5 pb-1 text-[11px] text-ink-3 pointer-fine:block">{shortcutHint("triage", t)}</p>
            </section>
          )}

          {firstRun && <GetStarted />}

          <Card
            title={t("today")}
            count={inProgress.length + todayList.length}
            action={todayList.length + laterTodo.length > 0 ? <TodayViewSwitch initial={view} /> : undefined}
          >
            {/* In progress stays one flat group in both views; List / By project lays out the rest. */}
            <InProgress tasks={inProgress} sessions={taskSessions} projectNames={names} />
            {todayList.length ? (
              <GroupedTasks view={view} tasks={todayList} projectNames={names} age="created" />
            ) : inProgress.length ? null : (
              <Empty>
                {todayEmptyText({ synced: !firstRun, open: d.open.length, fresh: d.fresh.length })
                  .map((k) => t(k))
                  .join(" ")}
              </Empty>
            )}
            <div className="mt-2">
              <QuickAdd projects={d.projects.map((p) => ({ slug: p.slug, name: p.name }))} defaultDue={d.date} />
            </div>
          </Card>

          {laterTodo.length > 0 && (
            <Card
              title={t("upNext")}
              count={laterTodo.length}
              action={
                <Link href="/tasks" className="text-[13px] text-accent hover:underline pointer-coarse:py-2.5">
                  {t("allTasks")}
                </Link>
              }
            >
              <TriageKeys>
                <GroupedTasks view={view} tasks={view === "list" ? laterTodo.slice(0, UP_NEXT_LIMIT) : laterTodo} shortlist projectNames={names} plan={plan} age="created" />
              </TriageKeys>
              {laterTodo.length > upNextShown && (
                <p className="pt-2 text-[12px] text-ink-3">
                  + {laterTodo.length - upNextShown} {t("moreInTasks")}
                </p>
              )}
              <p className="hidden pt-1.5 text-[11px] text-ink-3 pointer-fine:block">{shortcutHint("plan", t)}</p>
            </Card>
          )}

          <StaleHint count={staleTasks(d.date).length} />

          {d.brief && (
            <details className="group">
              <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-md select-none [&::-webkit-details-marker]:hidden">
                <ChevronRight className="size-4 text-ink-3 transition-transform group-open:rotate-90" aria-hidden />
                <SectionTitle as="h3" className="[&]:text-[15px]">
                  {t("fullBrief")}
                </SectionTitle>
                <span className="ml-auto text-[12px] text-ink-3">{relTime(d.brief.created_at)}</span>
              </summary>
              <Markdown className="max-w-[72ch] pt-2 pl-[22px] text-[14px] text-ink">{d.brief.markdown}</Markdown>
            </details>
          )}
          {!d.brief && !firstRun && (
            <Card title={t("brief")}>
              <Empty>{t("noBrief")}</Empty>
            </Card>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-8">
          <NextMeeting events={d.events} preps={preps} now={nowMin} timezone={timezone} className="max-lg:hidden" />
          <Card title={t("waiting")} count={d.waiting.length}>
            {waiting.length ? (
              <TriageKeys>
                <TaskList tasks={waiting} projectNames={names} age="updated" showProject={false} waiting={{ today: d.date }} />
              </TriageKeys>
            ) : (
              <Empty>{t("nothing")}</Empty>
            )}
            {followUps > 0 && <p className="hidden pt-1.5 text-[11px] text-ink-3 pointer-fine:block">{shortcutHint("followUp", t)}</p>}
            {waiting.length > 0 && <p className="pt-2 text-[12px] leading-4 text-ink-3">{t("followUpHint")}</p>}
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
    <section className="rounded-panel bg-accent-soft/70 px-4 pt-3 pb-4">
      <header className="flex min-h-8 items-center">
        <SectionTitle>{t("getStarted")}</SectionTitle>
      </header>
      <ol className="flex flex-col gap-3 pt-2">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-fill text-[12px] font-semibold tabular-nums text-accent-ink">
              {i + 1}
            </span>
            <div className="min-w-0 text-[14px] leading-5">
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
  if (sync.run.undone_at) {
    // An undone run: what the undo did (as counted when it ran) and the way back, instead of the run's numbers.
    const did = syncUndoResult(sync.run.id);
    const note = [
      t("syncUndoneNote").replace("{x}", relTime(sync.run.undone_at)),
      did &&
        syncUndoneText(did, {
          drops: t("syncUndidDrops"),
          reopens: t("syncUndidReopens"),
          hides: t("syncUndidHides"),
          kept: t("syncUndidKept"),
          others: t("syncUndidOthers"),
          none: t("syncUndidNone"),
        }),
      t("syncUndoneAfter"),
    ]
      .filter(Boolean)
      .join(" ");
    return (
      <Card title={t("lastSyncTitle")} action={<span className="text-[12px] text-ink-3">{relTime(sync.run.window_end)}</span>}>
        <div className="flex flex-col items-start gap-3 pt-1">
          <p className="text-[13px] leading-[18px] text-ink-2">{note}</p>
          <SyncRedo id={sync.run.id} label={t("syncRedo")} />
          {sync.run.summary && <p className="text-[12px] leading-4 text-ink-3">{sync.run.summary}</p>}
        </div>
      </Card>
    );
  }
  // Offered only for a run that is linked to what it wrote and left something to take back.
  const undo = syncUndoPreview();
  // Stale when a working morning went by without a sync (a Friday sync is fine on Monday).
  const stale = missedWorkdays(localDate(new Date(sync.run.window_end)), localDate()) > 0;
  const stillNew = sync.created.filter((x) => x.reviewed === 0 && x.status !== "dropped").length;
  const stats = [
    { n: sync.created.length, label: t("syncCreated"), extra: stillNew > 0 ? `${stillNew} ${t("stillNew")}` : null },
    { n: sync.closed.length, label: t("syncClosed"), extra: null },
    { n: sync.contextCount, label: t("syncContext"), extra: null },
  ];
  return (
    <Card title={t("lastSyncTitle")} action={<span className="text-[12px] text-ink-3">{relTime(sync.run.window_end)}</span>}>
      <div className="flex flex-col gap-3 pt-1">
        {stale && (
          <p className="flex items-start gap-2 rounded-lg bg-warn-soft px-3 py-2 text-[13px] leading-[18px] text-ink">
            <AlertTriangle className="mt-px size-4 shrink-0 text-warn" aria-hidden />
            {t("syncStale")}
          </p>
        )}
        <dl className="flex flex-col text-[13px]">
          {stats.map(({ n, label, extra }) => (
            <div key={label} className="flex items-baseline gap-2 border-b border-line py-1.5 last:border-0">
              <dt className="text-ink-2">{capitalize(label)}</dt>
              {extra && <dd className="text-[12px] text-accent">{extra}</dd>}
              <dd className="ml-auto font-semibold tabular-nums">{n}</dd>
            </div>
          ))}
        </dl>
        {sync.closed.length > 0 && (
          <ul className="flex flex-col gap-2">
            {sync.closed.map((c) => (
              <li key={c.id}>
                <TaskOpen id={c.id} className="cursor-pointer rounded text-[13px] leading-[18px] hover:text-accent">
                  <span className="text-ink-2 line-through decoration-ink-3/60">{c.title}</span>
                  {c.evidence && <span className="block truncate text-[12px] text-ink-3">{c.evidence}</span>}
                </TaskOpen>
              </li>
            ))}
          </ul>
        )}
        {sync.run.summary && <p className="text-[12px] leading-4 text-ink-3">{sync.run.summary}</p>}
        {undo && undo.id === sync.run.id && (
          <SyncUndo
            id={undo.id}
            label={t("syncUndo")}
            question={syncUndoQuestion(undo, {
              drops: t("syncUndoDrops"),
              reopens: t("syncUndoReopens"),
              hides: t("syncUndoHides"),
              kept: t("syncUndoKept"),
              others: t("syncUndoOthers"),
              leaves: t("syncUndoLeaves"),
            })}
            confirm={t("syncUndoYes")}
            cancel={t("cancel")}
          />
        )}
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
    <Card
      title={t("leftOff")}
      count={projects.length}
      action={
        <Link href="/projects" className="text-[13px] text-accent hover:underline pointer-coarse:py-2.5">
          {t("projects")}
        </Link>
      }
    >
      {projects.length ? (
        <ul className="flex flex-col">
          {projects.map((p) => {
            const late = open.filter((x) => x.project === p.slug && x.due && x.due < today && x.status !== "waiting").length;
            const quiet = daysSince(p.last_activity);
            const dirty = lastSession[p.slug]?.dirty_files || 0;
            return (
              <li key={p.slug} className="group/row">
                <Link
                  href={`/projects/${p.slug}`}
                  className="-mx-2 flex gap-3 rounded-lg px-2 transition-colors hover:bg-panel-2/70"
                >
                  <span aria-hidden className="grid h-[42px] w-[18px] shrink-0 place-items-center">
                    <span className="size-3 rounded-full" style={{ background: projectColor(p.slug) }} />
                  </span>
                  <div className="grid min-w-0 flex-1 gap-x-6 gap-y-1 border-b border-line py-3 group-last/row:border-transparent sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]">
                    <div className="flex min-w-0 items-baseline gap-2 sm:flex-col sm:gap-0.5">
                      <span className="truncate text-[14px] leading-5 font-semibold text-ink">{p.name}</span>
                      <span className="text-[12px] text-ink-3">{relTime(p.last_activity)}</span>
                    </div>
                    <div className="min-w-0 text-[13px] leading-[18px]">
                      <p className="line-clamp-2 text-ink-2">{p.left_off || t("noLeftOff")}</p>
                      {p.next_step && (
                        <p className="mt-1 flex items-start gap-1.5 text-ink">
                          <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-accent" aria-hidden />
                          <span className="line-clamp-1 font-medium">{p.next_step}</span>
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-start gap-1.5 sm:justify-end">
                      {late > 0 && (
                        <Pill tone="danger">
                          {late} {t("overdueCount")}
                        </Pill>
                      )}
                      {dirty > 0 && (
                        <Pill tone="warn">
                          {dirty} {t("uncommitted")}
                        </Pill>
                      )}
                      {quiet >= 7 && (
                        <Pill tone="warn">
                          {t("quiet")} {quiet} d
                        </Pill>
                      )}
                      <span className="text-[12px] leading-5 text-ink-3 tabular-nums">
                        {p.open_tasks} {t("openTasks")}
                      </span>
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty>{t("noProjects")}</Empty>
      )}
    </Card>
  );
}
