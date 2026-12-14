import clsx from "clsx";
import { Check, Hourglass, Repeat, StickyNote } from "lucide-react";
import type { Task } from "@/lib/db";
import { ageLabel, dueLabel } from "@/lib/format";
import { projectColor } from "@/lib/ui-format";
import { locale, t } from "@/lib/i18n";
import { doneAtTriage, dropTask, keepTask, planTask, snoozeTask, toggleDone } from "@/app/actions";
import { followUpDue } from "@/lib/waiting";
import { fmtDate } from "@/lib/dates";
import { isRecurrence, RECURRENCE_LABEL } from "@/lib/recurrence";
import { DropForm } from "./DropAnnounce";
import { FollowUpActions } from "./FollowUpActions";
import { StaleDropButton } from "./StaleDrop";
import { TaskOpen } from "./TaskOpen";
import { NewDot, PriorityFlag } from "./ui";

/** Compact one-line task row: checkbox · title · meta. Everything else lives in the drawer. */
export function TaskRow({
  task,
  projectNames,
  showProject = true,
  triage = false,
  plan,
  age,
  waiting,
}: {
  task: Task;
  projectNames?: Record<string, string>;
  showProject?: boolean;
  /** Triage row: shows why the task exists (source) and Keep / Tomorrow / Drop. */
  triage?: boolean;
  /** Planning row (not planned yet): Today / Tomorrow / By Friday. week: offer "by Friday" (Monday–Thursday). drop: also Drop, with a note (old undated tasks in the weekly review). */
  plan?: { week: boolean; drop?: boolean };
  /** Age tag: "created" = carried since, "updated" = days without change (waiting-on), "idle" = "no change for N days" (old and undated). */
  age?: "created" | "updated" | "idle";
  /** Waiting-on row: once the follow-up date has come, Got a reply / Nudge again / Give up. */
  waiting?: { today: string };
}) {
  const followUpNow = !!waiting && followUpDue(task, waiting.today);
  const keys = triage || !!plan || followUpNow;
  const due = dueLabel(task.due);
  const lastTouch = task.updated_at > task.created_at ? task.updated_at : task.created_at;
  const aged = age ? ageLabel(age === "created" ? task.created_at : age === "idle" ? lastTouch : task.updated_at, age) : null;
  const done = task.status === "done" || task.status === "dropped";
  // An age and a date together ("waiting 8 days · 16 Dec") leave no room for the title in a narrow column: put them under it.
  const twoLine = !!aged && !!due && !done;
  const projectName = task.project ? projectNames?.[task.project] || task.project : null;
  const repeats = isRecurrence(task.recurrence) && !done ? `${t("repeats")}: ${t(RECURRENCE_LABEL[task.recurrence])}` : null;
  const btn =
    "inline-flex h-6 items-center rounded-md px-2 text-[12px] font-medium whitespace-nowrap transition-colors pointer-coarse:h-9 pointer-coarse:px-3 @max-md:pointer-coarse:px-2";
  const secondary = clsx(btn, "bg-panel text-ink-2 shadow-btn ring-1 ring-line-strong/60 ring-inset hover:bg-panel-3 hover:text-ink");
  return (
    <li
      data-row={keys ? "" : undefined}
      tabIndex={keys ? -1 : undefined}
      className={clsx(
        "group @container -mx-2 flex items-start gap-3 rounded-lg px-2 transition-colors outline-none hover:bg-panel-2/70 focus-visible:bg-panel-2 focus-visible:ring-2 focus-visible:ring-accent/50",
        plan && "relative",
      )}
    >
      <form action={toggleDone} className="flex pt-[11px] pointer-coarse:pt-[13px]">
        <input type="hidden" name="id" value={task.id} />
        <button
          title={done ? t("undo") : t("done")}
          aria-label={`${done ? t("undo") : t("done")}: ${task.title}`}
          className={clsx(
            "relative grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] transition before:absolute before:-inset-2.5 before:content-[''] pointer-coarse:before:-inset-3.5",
            done
              ? "border-done bg-done text-white"
              : task.priority === 1
                ? "border-danger hover:bg-danger-soft"
                : "border-ink-3/60 hover:border-accent hover:bg-accent-soft",
          )}
        >
          {done && <Check className="size-3" strokeWidth={3} />}
        </button>
      </form>

      {/* Separator under the text only, so it starts after the checkbox (an inset separator). */}
      <div
        className={clsx(
          "flex min-w-0 flex-1 items-center gap-x-3 border-b border-line [li:last-child>&]:border-transparent",
          triage || followUpNow ? "@max-3xl:flex-wrap" : plan && "pointer-coarse:flex-wrap",
        )}
      >
        <TaskOpen
          id={task.id}
          className={clsx("flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded py-2.5", twoLine && "@max-sm:flex-wrap @max-sm:gap-y-0.5")}
        >
          <span className="flex min-w-0 flex-col gap-0.5">
            <span title={task.title} className={clsx("min-w-0 truncate text-[14px] leading-5", done ? "text-ink-3 line-through" : "text-ink")}>
              {task.priority === 1 && !done && <PriorityFlag label={t("priorityHighLabel")} />}
              {task.title}
            </span>
            {triage && task.source && (
              <span title={task.source} className="min-w-0 truncate text-[12px] leading-4 text-ink-3">
                {task.source}
              </span>
            )}
          </span>
          {task.reviewed === 0 && !triage && <NewDot label={t("newHint")} />}
          {task.notes && <StickyNote className="size-3.5 shrink-0 text-ink-3" aria-label={t("notes")} />}

          <span
            className={clsx(
              "ml-auto flex shrink-0 items-center gap-3 pl-2 text-[12px] text-ink-3",
              twoLine && "@max-sm:ml-0 @max-sm:basis-full @max-sm:pl-0",
            )}
          >
            {task.waiting_on && (
              <span className="hidden max-w-28 items-center gap-1 truncate @lg:inline-flex">
                <Hourglass className="size-3 shrink-0" aria-hidden />
                <span className="truncate">{task.waiting_on}</span>
              </span>
            )}
            {showProject && projectName && (
              <span className="hidden max-w-36 items-center gap-1.5 @md:inline-flex" title={projectName}>
                <span className="size-2 shrink-0 rounded-full" style={{ background: projectColor(task.project!) }} />
                <span className="truncate">{projectName}</span>
              </span>
            )}
            {aged && !done && (
              <span
                title={aged.title}
                className={clsx(
                  "whitespace-nowrap tabular-nums",
                  aged.tone === "danger" && "font-medium text-danger",
                  aged.tone === "warn" && "text-warn",
                )}
              >
                {aged.text}
              </span>
            )}
            {repeats && !due && (
              // The task comes back when done (with a date, the glyph sits inside the date's column).
              <span title={repeats} className="inline-flex shrink-0">
                <Repeat className="size-3" role="img" aria-label={repeats} />
              </span>
            )}
            {followUpNow && due ? (
              // The follow-up date has come: say so instead of the date.
              <span
                title={`${t("followUpDate")}: ${fmtDate(task.due!, locale(), { weekday: "long", day: "numeric", month: "long" })}`}
                className={clsx(
                  "text-right font-medium whitespace-nowrap @md:min-w-24",
                  due.tone === "danger" ? "text-danger" : "text-warn",
                )}
              >
                {t("followUpNow")}
              </span>
            ) : due && !done ? (
              <span
                title={due.title}
                className={clsx(
                  "inline-flex items-center justify-end gap-1 whitespace-nowrap tabular-nums @md:min-w-24",
                  due.tone === "danger" && "font-medium text-danger",
                  due.tone === "warn" && "font-medium text-warn",
                )}
              >
                {repeats && (
                  // Right before the date: the task comes back when done.
                  <span title={repeats} className="inline-flex shrink-0 text-ink-3">
                    <Repeat className="size-3" role="img" aria-label={repeats} />
                  </span>
                )}
                {due.text}
              </span>
            ) : (
              // No date: keep the date's column, so project names line up from row to row.
              !done && <span aria-hidden className="hidden @md:inline-block @md:min-w-24" />
            )}
          </span>
        </TaskOpen>

        {triage && (
          // Labelled buttons, keys in the tooltip. On a narrow row they move under the title.
          // On a phone the four fit one line with tighter padding; a longer language wraps instead of overflowing.
          <div className="flex shrink-0 items-center gap-1.5 @max-3xl:-mt-1 @max-3xl:basis-full @max-3xl:flex-wrap @max-3xl:pb-2.5 @max-md:gap-1">
            <form action={keepTask}>
              <input type="hidden" name="id" value={task.id} />
              <button data-act="keep" title={`${t("keep")} (E)`} className={clsx(btn, "bg-accent-fill text-accent-ink hover:brightness-110")}>
                {t("keep")}
              </button>
            </form>
            <form action={snoozeTask}>
              <input type="hidden" name="id" value={task.id} />
              <button data-act="snooze" title={`${t("snooze")} (S)`} aria-label={`${t("snooze")}: ${task.title}`} className={secondary}>
                {t("snooze")}
              </button>
            </form>
            <form action={doneAtTriage}>
              <input type="hidden" name="id" value={task.id} />
              <button data-act="done" title={`${t("alreadyDone")} (D)`} aria-label={`${t("alreadyDone")}: ${task.title}`} className={secondary}>
                {t("alreadyDone")}
              </button>
            </form>
            <DropForm action={dropTask} id={task.id} title={task.title}>
              <button
                data-act="drop"
                title={`${t("drop")} (X)`}
                aria-label={`${t("drop")}: ${task.title}`}
                className={clsx(btn, "text-ink-3 hover:bg-panel-3 hover:text-danger")}
              >
                {t("drop")}
              </button>
            </DropForm>
          </div>
        )}

        {followUpNow && (
          // As in triage: on a narrow row under the title, wrapping on a phone instead of overflowing.
          <FollowUpActions
            task={{ id: task.id, title: task.title, due: task.due, waiting_on: task.waiting_on }}
            className="flex shrink-0 items-center gap-1.5 @max-3xl:-mt-1 @max-3xl:basis-full @max-3xl:flex-wrap @max-3xl:pb-2.5 @max-md:gap-1"
            primary={clsx(btn, "bg-accent-fill text-accent-ink hover:brightness-110")}
            secondary={secondary}
            quiet={clsx(btn, "text-ink-3 hover:bg-panel-3 hover:text-danger")}
          />
        )}

        {plan && (
          // With a mouse: at the row's right edge on hover or keyboard focus. On touch: always, under the title.
          <div
            className={clsx(
              "flex shrink-0 items-center gap-1.5",
              "pointer-coarse:-mt-1 pointer-coarse:basis-full pointer-coarse:flex-wrap pointer-coarse:pb-2.5",
              "pointer-fine:pointer-events-none pointer-fine:absolute pointer-fine:top-1/2 pointer-fine:right-2 pointer-fine:-translate-y-1/2 pointer-fine:rounded-md pointer-fine:bg-panel-2 pointer-fine:pl-3 pointer-fine:opacity-0",
              "pointer-fine:group-hover:pointer-events-auto pointer-fine:group-hover:opacity-100 pointer-fine:group-focus:pointer-events-auto pointer-fine:group-focus:opacity-100 pointer-fine:group-focus-within:pointer-events-auto pointer-fine:group-focus-within:opacity-100",
            )}
          >
            {(
              [
                ["today", "today", t("planToday"), "T"],
                ["tomorrow", "snooze", t("snooze"), "S"],
                ...(plan.week ? [["week", "week", t("planWeek"), "W"]] : []),
              ] as const
            ).map(([when, act, label, key]) => (
              <form key={when} action={planTask}>
                <input type="hidden" name="id" value={task.id} />
                <input type="hidden" name="when" value={when} />
                <button data-act={act} title={`${label} (${key})`} aria-label={`${label}: ${task.title}`} className={secondary}>
                  {label}
                </button>
              </form>
            ))}
            {plan.drop && (
              <StaleDropButton
                id={task.id}
                title={task.title}
                label={t("drop")}
                className={clsx(btn, "text-ink-3 hover:bg-panel-3 hover:text-danger")}
              />
            )}
          </div>
        )}
      </div>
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
  waiting,
}: {
  tasks: Task[];
  projectNames?: Record<string, string>;
  showProject?: boolean;
  triage?: boolean;
  plan?: { week: boolean; drop?: boolean };
  age?: "created" | "updated" | "idle";
  waiting?: { today: string };
}) {
  return (
    <ul className="flex flex-col">
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} projectNames={projectNames} showProject={showProject} triage={triage} plan={plan} age={age} waiting={waiting} />
      ))}
    </ul>
  );
}
