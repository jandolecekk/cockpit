import Link from "next/link";
import clsx from "clsx";
import { Check } from "lucide-react";
import { carryTask } from "@/app/actions";
import { getConfig, localHm, localTime } from "@/lib/config";
import { addDays } from "@/lib/dates";
import { closePromptDue } from "@/lib/day-close";
import { dayClosed } from "@/lib/day-close-db";
import type { Task } from "@/lib/db";
import { dueLabel } from "@/lib/format";
import { t } from "@/lib/i18n";
import { DropForm } from "./DropAnnounce";
import { PickDate } from "./PickDate";
import { quietButton } from "./styles";
import { TaskOpen } from "./TaskOpen";
import { PriorityFlag, ProjectDot } from "./ui";

/**
 * Today's header: from the configured hour (closeDayFrom, 16:00) a quiet "Close the day" button;
 * once the day is closed, a small "Day closed" mark with the time instead. Both last through the
 * night until 04:00, when the next day begins. Nothing before the hour (the command palette always has it).
 */
export function CloseDayPrompt() {
  const closed = dayClosed(); // the day being closed: until 04:00 still yesterday
  if (closed) {
    return (
      <p className="mt-3">
        <Link href="/close" className="inline-flex items-center gap-1.5 rounded text-[13px] text-ink-3 hover:text-ink pointer-coarse:py-2">
          <Check className="size-3.5 text-ok" strokeWidth={2.5} aria-hidden />
          {t("dayClosed")}
          <span aria-hidden>·</span>
          <span className="tabular-nums">{localTime(closed.at)}</span>
        </Link>
      </p>
    );
  }
  if (!closePromptDue(localHm(), getConfig().closeDayFrom)) return null;
  return (
    <p className="mt-3">
      <Link href="/close" className={quietButton}>
        {t("closeDay")}
      </Link>
    </p>
  );
}

/** Step 1: what got done today, read-only. */
export function DoneList({ tasks, projectNames }: { tasks: Task[]; projectNames: Record<string, string> }) {
  return (
    <ul className="flex flex-col">
      {tasks.map((task) => (
        <li key={task.id} className="flex items-start gap-3">
          <span className="grid h-10 w-[18px] shrink-0 place-items-center">
            <Check className="size-4 text-ok" strokeWidth={2.5} aria-hidden />
          </span>
          <div className="flex min-h-10 min-w-0 flex-1 items-center gap-3 border-b border-line py-2 [li:last-child>&]:border-transparent">
            <span title={task.title} className="min-w-0 flex-1 truncate text-[14px] leading-5 text-ink">
              {task.title}
            </span>
            {task.project && (
              <span className="hidden max-w-40 shrink-0 items-center gap-1.5 text-[12px] text-ink-3 sm:inline-flex">
                <ProjectDot slug={task.project} className="size-2" />
                <span className="truncate">{projectNames[task.project] || task.project}</span>
              </span>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Step 2: one task that was due and is still open, with Tomorrow (or "Monday" when the weekend is
 * skipped) / Pick a date / No date / Drop (keys S, P, U, X through TriageKeys). Buttons are always visible: deciding is the point here.
 * None is filled: Tomorrow, the default, has an accent label and fills only on the row the keyboard is on,
 * so "Close the day" stays the page's one filled button.
 */
export function CarryRow({
  task,
  today,
  tomorrowLabel,
  projectNames,
}: {
  task: Task;
  /** The day being closed. */
  today: string;
  /** "Tomorrow", or the weekday when the next working day is not the next calendar day. */
  tomorrowLabel: string;
  projectNames: Record<string, string>;
}) {
  const due = dueLabel(task.due);
  const btn =
    "inline-flex h-6 items-center rounded-md px-2 text-[12px] font-medium whitespace-nowrap transition-colors pointer-coarse:h-9 pointer-coarse:px-3 @max-md:pointer-coarse:px-2";
  const secondary = clsx(btn, "bg-panel text-ink-2 shadow-btn ring-1 ring-line-strong/60 ring-inset hover:bg-panel-3 hover:text-ink");
  const act = (action: string, dataAct: string, label: string, key: string, className: string, isDefault = false) => {
    const button = (
      <button
        data-act={dataAct}
        data-default={isDefault ? "" : undefined}
        title={`${label} (${key})`}
        aria-label={`${label}: ${task.title}`}
        className={className}
      >
        {label}
      </button>
    );
    // A drop announces itself, so the toast can ask why.
    if (action === "drop")
      return (
        <DropForm action={carryTask} id={task.id} title={task.title} fields={{ action }}>
          {button}
        </DropForm>
      );
    return (
      <form action={carryTask}>
        <input type="hidden" name="id" value={task.id} />
        <input type="hidden" name="action" value={action} />
        {button}
      </form>
    );
  };
  return (
    <li
      data-row=""
      tabIndex={-1}
      className="group @container -mx-2 flex items-start gap-3 rounded-lg px-2 transition-colors outline-none hover:bg-panel-2/70 focus-visible:bg-panel-2 focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <div className="flex min-w-0 flex-1 items-center gap-x-3 border-b border-line @max-3xl:flex-wrap [li:last-child>&]:border-transparent">
        <TaskOpen id={task.id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded py-2.5">
          <span title={task.title} className="min-w-0 truncate text-[14px] leading-5 text-ink">
            {task.priority === 1 && <PriorityFlag label={t("priorityHighLabel")} />}
            {task.title}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-3 pl-2 text-[12px] text-ink-3">
            {task.project && (
              <span className="hidden max-w-36 items-center gap-1.5 @md:inline-flex">
                <ProjectDot slug={task.project} className="size-2" />
                <span className="truncate">{projectNames[task.project] || task.project}</span>
              </span>
            )}
            {due && (
              <span title={due.title} className={clsx("whitespace-nowrap tabular-nums", due.tone === "danger" && "font-medium text-danger", due.tone === "warn" && "font-medium text-warn")}>
                {due.text}
              </span>
            )}
          </span>
        </TaskOpen>
        <div className="flex shrink-0 items-center gap-1.5 @max-3xl:-mt-1 @max-3xl:basis-full @max-3xl:flex-wrap @max-3xl:pb-2.5 @max-md:gap-1">
          {/* The default action: accent label, filled only on the row the keyboard is on (app/globals.css). */}
          {act("tomorrow", "snooze", tomorrowLabel, "S", secondary, true)}
          <PickDate
            id={task.id}
            min={addDays(today, 1)}
            label={t("closePickDate")}
            title={`${t("closePickDate")} (P)`}
            ariaLabel={`${t("closePickDate")}: ${task.title}`}
            className={secondary}
          />
          {act("undated", "undate", t("closeNoDate"), "U", secondary)}
          {act("drop", "drop", t("drop"), "X", clsx(btn, "text-ink-3 hover:bg-panel-3 hover:text-danger"))}
        </div>
      </div>
    </li>
  );
}
