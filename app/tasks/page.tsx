import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { ChevronRight, Flag, KanbanSquare, List } from "lucide-react";
import { listProjects, listTasks, type Task } from "@/lib/db";
import { projectColor } from "@/lib/ui-format";
import { t, type Key } from "@/lib/i18n";
import { shortcutHint } from "@/lib/shortcuts";
import { Board } from "@/components/Board";
import { QuickAdd } from "@/components/QuickAdd";
import { TaskList } from "@/components/TaskRow";
import { Empty, KeyHint, PageTitle, ProjectDot, SectionTitle } from "@/components/ui";
import { TriageKeys } from "@/components/TriageKeys";
import { localDate } from "@/lib/config";
import { followUpDue } from "@/lib/waiting";
import { DroppedTasks } from "@/components/DroppedTasks";
import { TaskFilter, TaskFilterEmpty } from "@/components/TaskFilter";
import { boardTasks, taskFilterIndex } from "@/lib/task-filter";
import { countDropped, listDropped } from "@/lib/dropped";

type Params = { project?: string; view?: string; group?: string; done?: string; dropped?: string };

/** Dropped tasks listed at once, newest first; a line says so when there are more. */
const DROPPED_LIMIT = 200;

export function generateMetadata(): Metadata {
  return { title: t("tasks") };
}

export default async function TasksPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const { project } = sp;
  const view = sp.view === "board" ? "board" : "list";
  const group = sp.group === "project" ? "project" : "status";
  const showDone = sp.done === "1";
  const showDropped = sp.dropped === "1";
  const today = localDate();
  const projects = listProjects();
  const names = Object.fromEntries(listProjects({ includeDone: true }).map((p) => [p.slug, p.name]));
  const weekAgo = new Date(Date.now() - 7 * 86400 * 1000).toISOString();
  const tasks = listTasks({ status: ["todo", "doing", "waiting", "done"], project, doneSince: weekAgo });
  const open = tasks.filter((x) => x.status !== "done");
  const done = tasks
    .filter((x) => x.status === "done")
    .sort((a, b) => (b.done_at || b.updated_at).localeCompare(a.done_at || a.updated_at));
  // Dropped tasks are kept, never deleted: counted always, loaded only when asked for.
  const droppedCount = countDropped(project);
  const dropped = showDropped && droppedCount ? listDropped({ project, limit: DROPPED_LIMIT }) : [];
  // What the text filter searches: the rows this page renders, in the list or on the board.
  const filterIndex = taskFilterIndex([...open, ...(view === "board" || showDone ? done : []), ...dropped]);
  const withTasks = projects.filter((p) => p.open_tasks > 0);
  // The legend explains only the marks that are on the page.
  const hasNew = open.some((x) => x.reviewed === 0);
  const hasHigh = open.some((x) => x.priority === 1);

  const href = (patch: Partial<Params>) => {
    const q = new URLSearchParams();
    const next = { project, view: sp.view, group: sp.group, done: sp.done, dropped: sp.dropped, ...patch };
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `/tasks?${s}` : "/tasks";
  };

  const groups: { key: string; title: React.ReactNode; tasks: Task[] }[] =
    group === "status"
      ? (["doing", "todo", "waiting"] as const).map((status) => ({
          key: status,
          title: t(status as Key),
          tasks: open.filter((x) => x.status === status),
        }))
      : [...new Set(open.map((x) => x.project || ""))]
          .sort((a, b) => (names[a] || a || "~").localeCompare(names[b] || b || "~"))
          .map((slug) => ({
            key: slug || "none",
            title: slug ? (
              <span className="flex min-w-0 items-center gap-2">
                <ProjectDot slug={slug} className="size-2.5 self-center" />
                <span className="truncate">{names[slug] || slug}</span>
              </span>
            ) : (
              t("noProject")
            ),
            tasks: open.filter((x) => (x.project || "") === slug),
          }));

  // macOS segmented control: a tinted track, the chosen segment raised.
  const track = "flex rounded-md bg-ink/[0.06] p-0.5";
  const seg = (active: boolean) =>
    clsx(
      "inline-flex h-6 items-center gap-1.5 rounded-[5px] px-2.5 text-[12px] font-medium whitespace-nowrap transition-colors pointer-coarse:h-8",
      active ? "bg-segment text-ink shadow-btn" : "text-ink-2 hover:text-ink",
    );
  // Capsule filter: the chosen one filled with the accent.
  const tag = (active: boolean) =>
    clsx(
      "inline-flex h-7 shrink-0 snap-start items-center gap-1.5 rounded-full px-3 text-[13px] whitespace-nowrap transition-colors pointer-coarse:h-9",
      active ? "bg-accent-fill text-accent-ink" : "bg-panel-2 text-ink-2 hover:bg-panel-3 hover:text-ink",
    );

  return (
    // The list keeps a reading width, as Reminders does: a title and its date stay within one glance. The board uses the window.
    <div data-task-lists="" className={clsx("flex flex-col gap-8", view === "list" && "max-w-[920px]")}>
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PageTitle>{t("tasks")}</PageTitle>
          <div className="flex flex-wrap items-center justify-end gap-2 max-sm:w-full max-sm:justify-start">
            <TaskFilter index={filterIndex} />
            {view === "list" && (
              <div className={track}>
                <Link href={href({ group: undefined })} aria-current={group === "status" ? "page" : undefined} className={seg(group === "status")}>
                  {t("groupStatus")}
                </Link>
                <Link href={href({ group: "project" })} aria-current={group === "project" ? "page" : undefined} className={seg(group === "project")}>
                  {t("groupProject")}
                </Link>
              </div>
            )}
            <div className={track}>
              <Link href={href({ view: undefined })} aria-current={view === "list" ? "page" : undefined} className={seg(view === "list")}>
                <List className="size-3.5" aria-hidden /> {t("list")}
              </Link>
              <Link href={href({ view: "board" })} aria-current={view === "board" ? "page" : undefined} className={seg(view === "board")}>
                <KanbanSquare className="size-3.5" aria-hidden /> {t("board")}
              </Link>
            </div>
          </div>
        </div>
        <QuickAdd projects={projects.map((p) => ({ slug: p.slug, name: p.name }))} defaultProject={project} />
        {/* Wraps on a wide screen; on a phone one row that scrolls sideways from edge to edge, without a
            scrollbar, with room above and below for the focus ring. */}
        <nav
          aria-label={t("projects")}
          className="flex flex-wrap gap-1.5 max-sm:-mx-5 max-sm:-my-1 max-sm:no-scrollbar max-sm:snap-x max-sm:scroll-px-5 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:px-5 max-sm:py-1"
        >
          <Link href={href({ project: undefined })} aria-current={!project ? "page" : undefined} className={clsx(tag(!project), "font-medium")}>
            {t("all")}
          </Link>
          {withTasks.map((p) => {
            const active = project === p.slug;
            return (
              <Link key={p.slug} href={href({ project: p.slug })} aria-current={active ? "page" : undefined} className={tag(active)}>
                <span
                  className={clsx("size-2 shrink-0 rounded-full", active && "ring-1 ring-accent-ink/80")}
                  style={{ background: projectColor(p.slug) }}
                />
                <span className="max-w-40 truncate">{p.name}</span>
                <span className={clsx("text-[12px] tabular-nums", active ? "text-accent-ink/90" : "text-ink-3")}>{p.open_tasks}</span>
              </Link>
            );
          })}
        </nav>
        {(hasNew || hasHigh) && (
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] leading-4 text-ink-3">
            {hasNew && (
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className="size-2 shrink-0 rounded-full bg-accent" />
                {t("newHint")}
              </span>
            )}
            {hasHigh && (
              <span className="inline-flex items-center">
                <span aria-hidden className="mr-1.5 inline-flex text-danger">
                  <Flag className="size-3.5 fill-current" />
                </span>
                {t("priorityHighLabel")}
              </span>
            )}
          </p>
        )}
      </header>

      <TaskFilterEmpty index={filterIndex} />
      {view === "board" ? (
        <Board tasks={boardTasks(tasks)} projectNames={names} index={filterIndex} />
      ) : (
        <div className="flex flex-col gap-8">
          {groups.filter((g) => g.tasks.length || groups.every((x) => !x.tasks.length)).map((g) => (
            <details key={g.key} open data-filter-group="" className="group">
              <summary className="-ml-[22px] flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-md pb-1 select-none max-sm:ml-0 [&::-webkit-details-marker]:hidden">
                <ChevronRight className="size-4 shrink-0 text-ink-3 transition-transform group-open:rotate-90 max-sm:hidden" aria-hidden />
                <SectionTitle as="h2" count={g.tasks.length} className="min-w-0">
                  {g.title}
                </SectionTitle>
              </summary>
              {g.key === "waiting" && g.tasks.some((x) => followUpDue(x, today)) ? (
                // The Waiting section: follow-ups whose date has come get the actions and the keys.
                <>
                  <TriageKeys>
                    <TaskList tasks={g.tasks} projectNames={names} showProject={!project} waiting={{ today }} />
                  </TriageKeys>
                  <KeyHint>{shortcutHint("followUp", t)}</KeyHint>
                </>
              ) : g.tasks.length ? (
                // Grouped by project, a due follow-up still gets its buttons, but no keys in a mixed list.
                <TaskList tasks={g.tasks} projectNames={names} showProject={group === "status" && !project} waiting={{ today }} />
              ) : (
                <Empty>{t("nothing")}</Empty>
              )}
            </details>
          ))}
          {done.length > 0 && (
            <section data-filter-group={showDone ? "" : undefined}>
              <header className="flex min-h-8 items-baseline gap-2 pb-1">
                <SectionTitle count={done.length}>{t("recentlyDone")}</SectionTitle>
                <Link href={href({ done: showDone ? undefined : "1" })} className="ml-auto text-[13px] text-accent hover:underline pointer-coarse:py-2.5">
                  {showDone ? t("hideDone") : t("showDone")}
                </Link>
              </header>
              {showDone && <TaskList tasks={done} projectNames={names} />}
            </section>
          )}
        </div>
      )}
      {droppedCount > 0 && (
        // Under the list and under the board alike: quiet, closed until asked for.
        <section data-filter-group={showDropped ? "" : undefined} className={view === "board" ? "mt-2" : undefined}>
          <header className="flex min-h-8 items-baseline gap-2 pb-1">
            <SectionTitle count={droppedCount}>{t("dropped")}</SectionTitle>
            <Link href={href({ dropped: showDropped ? undefined : "1" })} scroll={false} className="ml-auto text-[13px] text-accent hover:underline pointer-coarse:py-2.5">
              {showDropped ? t("hideDropped") : t("showDropped")}
            </Link>
          </header>
          {showDropped && (
            <>
              <p className="pb-1 text-[12px] leading-4 text-ink-3">
                {t("droppedHint")}
                {droppedCount > dropped.length && ` ${t("droppedLatest").replace("{n}", String(dropped.length)).replace("{total}", String(droppedCount))}`}
              </p>
              <DroppedTasks tasks={dropped} projectNames={names} showProject={!project} />
            </>
          )}
        </section>
      )}
    </div>
  );
}
