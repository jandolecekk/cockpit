import clsx from "clsx";
import { CalendarClock, Check, CheckCheck, Hourglass, StickyNote, X } from "lucide-react";
import type { Task } from "@/lib/db";
import { ageLabel, dueLabel } from "@/lib/format";
import { projectColor } from "@/lib/ui-format";
import { t } from "@/lib/i18n";
import { doneAtTriage, dropTask, keepTask, planTask, snoozeTask, toggleDone } from "@/app/actions";
import { TaskOpen } from "./TaskOpen";

/** Compact one-line task row: checkbox · title · meta. Everything else lives in the drawer. */
export function TaskRow({
  task,
  projectNames,
  showProject = true,
  triage = false,
  plan,
  age,
}: {
  task: Task;
  projectNames?: Record<string, string>;
  showProject?: boolean;
  /** Triage row: shows why the task exists (source) and Keep / Tomorrow / Drop. */
  triage?: boolean;
  /** Planning row (not planned yet): Today / Tomorrow / By Friday. week: offer "by Friday" (Monday–Thursday). */
  plan?: { week: boolean };
  /** Age tag: "created" = carried since, "updated" = days without change (waiting-on). */
  age?: "created" | "updated";
}) {
  const keys = triage || !!plan;
  const due = dueLabel(task.due);
  const aged = age ? ageLabel(age === "created" ? task.created_at : task.updated_at, age) : null;
  const done = task.status === "done" || task.status === "dropped";
  const projectName = task.project ? projectNames?.[task.project] || task.project : null;
  return (
    <li
      data-row={keys ? "" : undefined}
      tabIndex={keys ? -1 : undefined}
      className={clsx(
        "group @container -mx-2 flex min-h-9 items-center gap-2.5 rounded-md px-2 transition-colors outline-none hover:bg-panel-2 focus-visible:bg-panel-2 focus-visible:ring-2 focus-visible:ring-accent/60 pointer-coarse:min-h-11",
        triage && "flex-wrap",
        plan && "relative pointer-coarse:flex-wrap",
      )}
    >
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
        <span className="flex min-w-0 flex-col">
          <span
            title={task.title}
            className={clsx("min-w-0 truncate text-[13.5px]", done ? "text-ink-3 line-through" : "text-ink")}
          >
            {task.title}
          </span>
          {triage && task.source && (
            <span title={task.source} className="min-w-0 truncate text-[11.5px] leading-4 text-ink-3">
              {task.source}
            </span>
          )}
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
          {aged && !done && (
            <span
              title={age === "updated" ? `${t("waitingDays")} ${aged.days} d` : undefined}
              className={clsx(
                "whitespace-nowrap tabular-nums",
                aged.tone === "danger" && "font-medium text-danger",
                aged.tone === "warn" && "text-warn",
              )}
            >
              {aged.text}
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
        // On a narrow row the buttons move under the title, so the title keeps the full width.
        <div className="flex shrink-0 items-center gap-1 @max-sm:-mt-1.5 @max-sm:basis-full @max-sm:pb-2 @max-sm:pl-[26px]">
          <form action={keepTask}>
            <input type="hidden" name="id" value={task.id} />
            <button data-act="keep" className="inline-flex h-6 items-center rounded-md bg-primary px-2 text-[12px] font-medium text-primary-ink transition hover:brightness-110 pointer-coarse:h-9 pointer-coarse:px-3">
              {t("keep")}
            </button>
          </form>
          <form action={snoozeTask}>
            <input type="hidden" name="id" value={task.id} />
            <button
              data-act="snooze"
              title={t("snooze")}
              aria-label={`${t("snooze")}: ${task.title}`}
              className="grid size-6 place-items-center rounded-md text-ink-3 transition-colors hover:bg-panel-3 hover:text-ink pointer-coarse:size-9"
            >
              <CalendarClock className="size-3.5" />
            </button>
          </form>
          <form action={doneAtTriage}>
            <input type="hidden" name="id" value={task.id} />
            <button
              data-act="done"
              title={t("alreadyDone")}
              aria-label={`${t("alreadyDone")}: ${task.title}`}
              className="grid size-6 place-items-center rounded-md text-ink-3 transition-colors hover:bg-panel-3 hover:text-ink pointer-coarse:size-9"
            >
              <CheckCheck className="size-3.5" />
            </button>
          </form>
          <form action={dropTask}>
            <input type="hidden" name="id" value={task.id} />
            <button
              data-act="drop"
              title={t("drop")}
              aria-label={`${t("drop")}: ${task.title}`}
              className="grid size-6 place-items-center rounded-md text-ink-3 transition-colors hover:bg-panel-3 hover:text-ink pointer-coarse:size-9"
            >
              <X className="size-3.5" />
            </button>
          </form>
        </div>
      )}

      {plan && (
        // With a mouse: over the row's right edge on hover or keyboard focus. On touch: always, under the title.
        <div
          className={clsx(
            "flex shrink-0 items-center gap-1",
            "pointer-coarse:-mt-1.5 pointer-coarse:basis-full pointer-coarse:pb-2 pointer-coarse:pl-[26px]",
            "pointer-fine:pointer-events-none pointer-fine:absolute pointer-fine:top-1/2 pointer-fine:right-1 pointer-fine:-translate-y-1/2 pointer-fine:rounded-md pointer-fine:bg-panel-2 pointer-fine:pl-3 pointer-fine:opacity-0",
            "pointer-fine:group-hover:pointer-events-auto pointer-fine:group-hover:opacity-100 pointer-fine:group-focus:pointer-events-auto pointer-fine:group-focus:opacity-100 pointer-fine:group-focus-within:pointer-events-auto pointer-fine:group-focus-within:opacity-100",
          )}
        >
          {(
            [
              ["today", "today", t("planToday")],
              ["tomorrow", "snooze", t("snooze")],
              ...(plan.week ? [["week", "week", t("planWeek")]] : []),
            ] as const
          ).map(([when, act, label]) => (
            <form key={when} action={planTask}>
              <input type="hidden" name="id" value={task.id} />
              <input type="hidden" name="when" value={when} />
              <button
                data-act={act}
                aria-label={`${label}: ${task.title}`}
                className="inline-flex h-6 items-center rounded-md border border-line bg-panel px-2 text-[12px] font-medium text-ink-2 transition-colors hover:bg-panel-3 hover:text-ink pointer-coarse:h-9 pointer-coarse:px-3"
              >
                {label}
              </button>
            </form>
          ))}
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
  plan,
  age,
}: {
  tasks: Task[];
  projectNames?: Record<string, string>;
  showProject?: boolean;
  triage?: boolean;
  plan?: { week: boolean };
  age?: "created" | "updated";
}) {
  return (
    <ul className="flex flex-col">
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} projectNames={projectNames} showProject={showProject} triage={triage} plan={plan} age={age} />
      ))}
    </ul>
  );
}
