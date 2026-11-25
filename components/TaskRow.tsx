import clsx from "clsx";
import { Check, Hourglass, StickyNote, X } from "lucide-react";
import type { Task } from "@/lib/db";
import { dueLabel } from "@/lib/format";
import { projectColor } from "@/lib/ui-format";
import { t } from "@/lib/i18n";
import { dropTask, keepTask, toggleDone } from "@/app/actions";
import { TaskOpen } from "./TaskOpen";

/** Compact one-line task row: checkbox · title · meta. Everything else lives in the drawer. */
export function TaskRow({
  task,
  projectNames,
  showProject = true,
  triage = false,
}: {
  task: Task;
  projectNames?: Record<string, string>;
  showProject?: boolean;
  triage?: boolean;
}) {
  const due = dueLabel(task.due);
  const done = task.status === "done" || task.status === "dropped";
  const projectName = task.project ? projectNames?.[task.project] || task.project : null;
  return (
    <li className="group @container -mx-2 flex min-h-9 items-center gap-2.5 rounded-md px-2 transition-colors hover:bg-panel-2 pointer-coarse:min-h-11">
      <form action={toggleDone} className="flex">
        <input type="hidden" name="id" value={task.id} />
        <button
          title={done ? t("undo") : t("done")}
          aria-label={`${done ? t("undo") : t("done")}: ${task.title}`}
          className={clsx(
            "relative grid size-4 shrink-0 place-items-center rounded-full border-[1.5px] transition before:absolute before:-inset-2.5 before:content-[''] pointer-coarse:before:-inset-3.5",
            done
              ? "border-done bg-done text-white"
              : task.priority === 1
                ? "border-danger hover:bg-danger-soft"
                : "border-ink-3/70 hover:border-ok hover:bg-ok-soft",
          )}
        >
          {done && <Check className="size-2.5" strokeWidth={3.5} />}
        </button>
      </form>

      <TaskOpen id={task.id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded py-2">
        <span
          title={task.title}
          className={clsx("min-w-0 truncate text-[13.5px]", done ? "text-ink-3 line-through" : "text-ink")}
        >
          {task.title}
        </span>
        {task.reviewed === 0 && !triage && (
          <span title={t("newBadge")} className="size-1.5 shrink-0 rounded-full bg-accent" />
        )}
        {task.notes && <StickyNote className="size-3 shrink-0 text-ink-3" aria-label={t("notes")} />}

        <span className="ml-auto flex shrink-0 items-center gap-3 pl-2 text-[11.5px] text-ink-3">
          {task.waiting_on && (
            <span className="hidden max-w-24 items-center gap-1 truncate @lg:inline-flex">
              <Hourglass className="size-3 shrink-0" />
              <span className="truncate">{task.waiting_on}</span>
            </span>
          )}
          {showProject && projectName && (
            <span className="hidden max-w-32 items-center gap-1.5 @md:inline-flex" title={projectName}>
              <span
                className="size-1.5 shrink-0 rounded-full"
                style={{ background: projectColor(task.project!) }}
              />
              <span className="truncate">{projectName}</span>
            </span>
          )}
          {due && !done && (
            <span
              className={clsx(
                "text-right whitespace-nowrap tabular-nums @md:w-16",
                due.tone === "danger" && "font-medium text-danger",
                due.tone === "warn" && "font-medium text-warn",
              )}
            >
              {due.text}
            </span>
          )}
        </span>
      </TaskOpen>

      {triage && (
        <div className="flex shrink-0 items-center gap-1">
          <form action={keepTask}>
            <input type="hidden" name="id" value={task.id} />
            <button className="inline-flex h-6 items-center rounded-md bg-primary px-2 text-[12px] font-medium text-primary-ink transition hover:brightness-110 pointer-coarse:h-9 pointer-coarse:px-3">
              {t("keep")}
            </button>
          </form>
          <form action={dropTask}>
            <input type="hidden" name="id" value={task.id} />
            <button
              title={t("drop")}
              aria-label={`${t("drop")}: ${task.title}`}
              className="grid size-6 place-items-center rounded-md text-ink-3 transition-colors hover:bg-panel-3 hover:text-ink pointer-coarse:size-9"
            >
              <X className="size-3.5" />
            </button>
          </form>
        </div>
      )}
    </li>
  );
}

export function TaskList({
  tasks,
  projectNames,
  showProject,
  triage,
}: {
  tasks: Task[];
  projectNames?: Record<string, string>;
  showProject?: boolean;
  triage?: boolean;
}) {
  return (
    <ul className="flex flex-col">
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} projectNames={projectNames} showProject={showProject} triage={triage} />
      ))}
    </ul>
  );
}
