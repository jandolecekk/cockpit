import Link from "next/link";
import clsx from "clsx";
import { CheckCircle2, CircleDot, Hourglass, ListTodo } from "lucide-react";
import { listProjects, listTasks, type TaskStatus } from "@/lib/db";
import { t } from "@/lib/i18n";
import { AddTask } from "@/components/AddTask";
import { TaskList } from "@/components/TaskRow";
import { Empty, ProjectChip } from "@/components/ui";

const COLUMNS: { status: TaskStatus; label: "todo" | "doing" | "waiting" | "done"; icon: typeof ListTodo }[] = [
  { status: "todo", label: "todo", icon: ListTodo },
  { status: "doing", label: "doing", icon: CircleDot },
  { status: "waiting", label: "waiting", icon: Hourglass },
  { status: "done", label: "done", icon: CheckCircle2 },
];

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { project } = await searchParams;
  const projects = listProjects();
  const names = Object.fromEntries(projects.map((p) => [p.slug, p.name]));
  const weekAgo = new Date(Date.now() - 7 * 86400 * 1000).toISOString();
  const tasks = listTasks({ status: ["todo", "doing", "waiting", "done"], project, doneSince: weekAgo });
  const withTasks = projects.filter((p) => p.open_tasks > 0);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-4 pt-1">
        <h1 className="text-[28px] font-semibold tracking-tight">{t("tasks")}</h1>
        <AddTask projects={projects} defaultProject={project} />
        <div className="flex flex-wrap gap-2">
          <Link
            href="/tasks"
            className={clsx(
              "rounded-full border px-3 py-1 text-xs transition",
              !project ? "border-accent bg-accent-soft text-accent" : "border-line text-ink-2 hover:bg-panel",
            )}
          >
            {t("all")}
          </Link>
          {withTasks.map((p) => (
            <Link
              key={p.slug}
              href={`/tasks?project=${p.slug}`}
              className={clsx(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 transition",
                project === p.slug ? "border-accent bg-accent-soft" : "border-line hover:bg-panel",
              )}
            >
              <ProjectChip slug={p.slug} name={p.name} link={false} />
              <span className="text-[11px] text-ink-3 tabular-nums">{p.open_tasks}</span>
            </Link>
          ))}
        </div>
      </header>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map(({ status, label, icon: Icon }) => {
          const col = tasks.filter((x) => x.status === status);
          return (
            <section key={status} className="flex flex-col rounded-2xl border border-line bg-panel/70 shadow-card">
              <header className="flex items-center gap-2 px-4 pt-3.5 pb-1">
                <Icon className={clsx("size-4", status === "done" ? "text-ok" : status === "doing" ? "text-accent" : "text-ink-3")} />
                <h2 className="text-[13px] font-semibold tracking-wide text-ink-2 uppercase">{t(label)}</h2>
                <span className="ml-auto text-xs text-ink-3 tabular-nums">{col.length}</span>
              </header>
              <div className="px-4 pb-3">
                {col.length ? <TaskList tasks={col} projectNames={names} showProject={!project} /> : <Empty>{t("nothing")}</Empty>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
