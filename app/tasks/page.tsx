import Link from "next/link";
import clsx from "clsx";
import { ChevronRight, CheckCircle2, CircleDot, Hourglass, KanbanSquare, List, ListTodo } from "lucide-react";
import { listProjects, listTasks, type Task } from "@/lib/db";
import { projectColor } from "@/lib/ui-format";
import { t, type Key } from "@/lib/i18n";
import { Board } from "@/components/Board";
import { QuickAdd } from "@/components/QuickAdd";
import { TaskList } from "@/components/TaskRow";
import { Empty, ProjectChip } from "@/components/ui";

type Params = { project?: string; view?: string; group?: string; done?: string };

export default async function TasksPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const { project } = sp;
  const view = sp.view === "board" ? "board" : "list";
  const group = sp.group === "project" ? "project" : "status";
  const showDone = sp.done === "1";
  const projects = listProjects();
  const names = Object.fromEntries(listProjects({ includeDone: true }).map((p) => [p.slug, p.name]));
  const weekAgo = new Date(Date.now() - 7 * 86400 * 1000).toISOString();
  const tasks = listTasks({ status: ["todo", "doing", "waiting", "done"], project, doneSince: weekAgo });
  const open = tasks.filter((x) => x.status !== "done");
  const done = tasks
    .filter((x) => x.status === "done")
    .sort((a, b) => (b.done_at || b.updated_at).localeCompare(a.done_at || a.updated_at));
  const withTasks = projects.filter((p) => p.open_tasks > 0);

  const href = (patch: Partial<Params>) => {
    const q = new URLSearchParams();
    const next = { project, view: sp.view, group: sp.group, done: sp.done, ...patch };
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `/tasks?${s}` : "/tasks";
  };

  const groups: { key: string; title: React.ReactNode; tasks: Task[] }[] =
    group === "status"
      ? (
          [
            ["doing", "doing", CircleDot, "text-accent"],
            ["todo", "todo", ListTodo, "text-ink-3"],
            ["waiting", "waiting", Hourglass, "text-warn"],
          ] as const
        ).map(([status, label, Icon, tone]) => ({
          key: status,
          title: (
            <span className="flex items-center gap-2">
              <Icon className={clsx("size-3.5", tone)} />
              {t(label as Key)}
            </span>
          ),
          tasks: open.filter((x) => x.status === status),
        }))
      : [...new Set(open.map((x) => x.project || ""))]
          .sort((a, b) => (names[a] || a || "~").localeCompare(names[b] || b || "~"))
          .map((slug) => ({
            key: slug || "none",
            title: slug ? <ProjectChip slug={slug} name={names[slug]} link={false} /> : t("noProject"),
            tasks: open.filter((x) => (x.project || "") === slug),
          }));

  const seg = (active: boolean) =>
    clsx("inline-flex h-7 items-center gap-1.5 rounded-md border px-3 text-[13px] whitespace-nowrap transition-colors", active ? "border-line-strong bg-panel font-semibold text-ink shadow-btn" : "border-transparent text-ink-2 hover:bg-panel-2 hover:text-ink");

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-4 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[24px] leading-tight font-semibold">{t("tasks")}</h1>
          <div className="flex items-center gap-2">
            {view === "list" && (
              <div className="flex rounded-md bg-panel-3 p-0.5">
                <Link href={href({ group: undefined })} className={seg(group === "status")}>
                  {t("groupStatus")}
                </Link>
                <Link href={href({ group: "project" })} className={seg(group === "project")}>
                  {t("groupProject")}
                </Link>
              </div>
            )}
            <div className="flex rounded-md bg-panel-3 p-0.5">
              <Link href={href({ view: undefined })} className={seg(view === "list")}>
                <List className="size-3.5" /> {t("list")}
              </Link>
              <Link href={href({ view: "board" })} className={seg(view === "board")}>
                <KanbanSquare className="size-3.5" /> {t("board")}
              </Link>
            </div>
          </div>
        </div>
        <QuickAdd projects={projects.map((p) => ({ slug: p.slug, name: p.name }))} defaultProject={project} />
        <div className="flex flex-wrap gap-1.5">
          <Link
            href={href({ project: undefined })}
            className={clsx(
              "rounded-full border px-2.5 py-0.5 text-[12px] font-medium transition-colors",
              !project ? "border-accent bg-accent-soft text-accent" : "border-line text-ink-2 hover:border-line-strong hover:text-ink",
            )}
          >
            {t("all")}
          </Link>
          {withTasks.map((p) => (
            <Link
              key={p.slug}
              href={href({ project: p.slug })}
              className={clsx(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 transition-colors",
                project === p.slug ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong",
              )}
            >
              <span className="size-2 rounded-full" style={{ background: projectColor(p.slug) }} />
              <span className="max-w-40 truncate text-[12px] text-ink-2">{p.name}</span>
              <span className="text-[11px] text-ink-3 tabular-nums">{p.open_tasks}</span>
            </Link>
          ))}
        </div>
      </header>

      {view === "board" ? (
        <Board tasks={tasks} projectNames={names} />
      ) : (
        <div className="flex flex-col gap-3">
          {groups.filter((g) => g.tasks.length || groups.every((x) => !x.tasks.length)).map((g) => (
            <details key={g.key} open className="group overflow-hidden rounded-panel border border-line bg-panel">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 bg-panel-2 px-4 py-2 text-[14px] font-semibold text-ink group-open:border-b group-open:border-line [&::-webkit-details-marker]:hidden">
                <ChevronRight className="size-3.5 text-ink-3 transition group-open:rotate-90" />
                {g.title}
                <span className="ml-auto inline-block min-w-5 rounded-full bg-panel-3 px-1.5 text-center text-[12px] leading-5 font-medium text-ink tabular-nums">{g.tasks.length}</span>
              </summary>
              <div className="px-4 py-1.5">
                {g.tasks.length ? (
                  <TaskList tasks={g.tasks} projectNames={names} showProject={group === "status" && !project} />
                ) : (
                  <Empty>{t("nothing")}</Empty>
                )}
              </div>
            </details>
          ))}
          {done.length > 0 && (
            <div className="overflow-hidden rounded-panel border border-line bg-panel">
              <Link
                href={href({ done: showDone ? undefined : "1" })}
                className="flex min-h-11 items-center gap-2 bg-panel-2 px-4 py-2 text-[14px] font-semibold text-ink"
              >
                <CheckCircle2 className="size-3.5 text-done" />
                {t("recentlyDone")}
                <span className="ml-auto font-sans text-[12.5px] font-normal text-ink-3">
                  {done.length} · {showDone ? t("hideDone") : t("showDone")}
                </span>
              </Link>
              {showDone && (
                <div className="px-4 pb-2">
                  <TaskList tasks={done} projectNames={names} />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
