import Link from "next/link";
import type { Task } from "@/lib/db";
import { t } from "@/lib/i18n";
import { GROUP_LIMIT, groupByProject, type TodayView } from "@/lib/today-view";
import { ShowMore } from "./ShowMore";
import { TaskList, TaskRow } from "./TaskRow";
import { ProjectDot } from "./ui";

type RowProps = Omit<React.ComponentProps<typeof TaskRow>, "task" | "showProject">;

/**
 * Today's task lists in the chosen view. "list": the flat list as it is. "project": the same
 * tasks under their project (colour, name, count), projects in the order of their most urgent
 * task, "No project" last; a long group folds to its first rows with "Show N more".
 */
export function GroupedTasks({ tasks, view, ...row }: { tasks: Task[]; view: TodayView } & RowProps) {
  if (view === "list") return <TaskList tasks={tasks} {...row} />;
  const groups = groupByProject(tasks, GROUP_LIMIT);
  return (
    <div className="flex flex-col gap-3">
      {groups.map((g) => {
        const name = g.slug ? row.projectNames?.[g.slug] || g.slug : t("noProject");
        return (
          <section key={g.slug ?? "-"} aria-label={name}>
            <h3 className="flex min-h-7 items-center gap-2 text-[13px] leading-[18px] font-semibold text-ink-2">
              {g.slug ? (
                <Link href={`/projects/${g.slug}`} className="flex min-w-0 items-center gap-3 rounded hover:text-accent">
                  <span aria-hidden className="grid w-[18px] shrink-0 place-items-center">
                    <ProjectDot slug={g.slug} className="size-2.5" />
                  </span>
                  <span className="truncate">{name}</span>
                </Link>
              ) : (
                <span className="pl-[30px]">{name}</span>
              )}
              <span className="font-normal text-ink-3 tabular-nums">{g.tasks.length}</span>
            </h3>
            <ShowMore
              limit={g.hidden ? GROUP_LIMIT : g.tasks.length}
              more={t("showMore").replace("{n}", String(g.hidden))}
              less={t("showLess")}
            >
              {g.tasks.map((task) => (
                <TaskRow key={task.id} task={task} showProject={false} {...row} />
              ))}
            </ShowMore>
          </section>
        );
      })}
    </div>
  );
}
