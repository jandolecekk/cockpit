import { RotateCcw, X } from "lucide-react";
import { restoreTask } from "@/app/dropped-actions";
import { beforeDropMany, type DroppedTask } from "@/lib/dropped";
import { localDate } from "@/lib/config";
import { locale, t, type Key } from "@/lib/i18n";
import { fullDate, projectColor, shortDate } from "@/lib/ui-format";
import { TaskOpen } from "./TaskOpen";

/**
 * Dropped tasks on the Tasks page, most recently dropped first: the title (opens the drawer), the
 * project, the day it was dropped and "Restore", which puts it back to the open status it had.
 */
export function DroppedTasks({ tasks, projectNames, showProject = true }: { tasks: DroppedTask[]; projectNames: Record<string, string>; showProject?: boolean }) {
  const lc = locale();
  // What "Restore" brings each row back to, read for all rows at once.
  const before = beforeDropMany(tasks.map((x) => x.id));
  return (
    <ul className="flex flex-col">
      {tasks.map((task) => {
        const day = localDate(new Date(task.dropped_at));
        const back = t((before.get(task.id)?.status ?? "todo") as Key);
        const projectName = task.project ? projectNames[task.project] || task.project : null;
        return (
          <li key={task.id} className="@container -mx-2 flex items-start gap-3 rounded-lg px-2 transition-colors hover:bg-panel-2/70">
            {/* Where an open task has its checkbox: a quiet mark, so titles line up with the lists above. */}
            <span aria-hidden className="flex pt-[11px] text-ink-3 pointer-coarse:pt-[13px]">
              <span className="grid size-[18px] shrink-0 place-items-center">
                <X className="size-3.5" />
              </span>
            </span>
            <div className="flex min-w-0 flex-1 items-center gap-x-3 border-b border-line [li:last-child>&]:border-transparent">
              <TaskOpen id={task.id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded py-2.5">
                <span title={task.title} className="min-w-0 truncate text-[14px] leading-5 text-ink-3 line-through">
                  {task.title}
                </span>
                <span className="ml-auto flex shrink-0 items-center gap-3 pl-2 text-[12px] text-ink-3">
                  {showProject && projectName && (
                    <span className="hidden max-w-36 items-center gap-1.5 @md:inline-flex" title={projectName}>
                      <span className="size-2 shrink-0 rounded-full" style={{ background: projectColor(task.project!) }} />
                      <span className="truncate">{projectName}</span>
                    </span>
                  )}
                  <span title={fullDate(day, lc)} className="whitespace-nowrap tabular-nums">
                    {t("droppedOn")} {shortDate(day, lc)}
                  </span>
                </span>
              </TaskOpen>
              <form action={restoreTask} className="shrink-0">
                <input type="hidden" name="id" value={task.id} />
                <button
                  title={`${t("restoreTo")} “${back}”`}
                  aria-label={`${t("restoreTo")} “${back}”: ${task.title}`}
                  className="inline-flex h-6 items-center gap-1 rounded-md bg-panel px-2 text-[12px] font-medium whitespace-nowrap text-ink-2 shadow-btn ring-1 ring-line-strong/60 transition-colors ring-inset hover:bg-panel-3 hover:text-ink pointer-coarse:h-9 pointer-coarse:px-3"
                >
                  <RotateCcw className="size-3" aria-hidden />
                  {t("restore")}
                </button>
              </form>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
