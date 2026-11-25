import clsx from "clsx";
import { Check, CircleDot, Hourglass, Play, Sparkles, Undo2, X } from "lucide-react";
import type { Task } from "@/lib/db";
import { dueLabel } from "@/lib/format";
import { t } from "@/lib/i18n";
import { dropTask, keepTask, setStatus, toggleDone } from "@/app/actions";
import { Pill, ProjectChip } from "./ui";

function IconButton({
  action,
  id,
  status,
  title,
  children,
}: {
  action: (fd: FormData) => Promise<void>;
  id: number;
  status?: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      {status && <input type="hidden" name="status" value={status} />}
      <button
        title={title}
        aria-label={title}
        className="grid size-7 place-items-center rounded-lg text-ink-3 transition hover:bg-panel-2 hover:text-ink"
      >
        {children}
      </button>
    </form>
  );
}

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
  const done = task.status === "done";
  return (
    <li className="group flex items-start gap-3 py-2.5">
      <form action={toggleDone} className="pt-0.5">
        <input type="hidden" name="id" value={task.id} />
        <button
          title={t("done")}
          aria-label={t("done")}
          className={clsx(
            "grid size-[18px] place-items-center rounded-full border-[1.5px] transition",
            done
              ? "border-ok bg-ok text-white"
              : task.priority === 1
                ? "border-danger/70 hover:bg-danger-soft"
                : "border-ink-3/60 hover:border-ok hover:bg-ok-soft",
          )}
        >
          {done && <Check className="size-3" strokeWidth={3} />}
        </button>
      </form>

      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <span className={clsx("text-[14px] leading-snug", done ? "text-ink-3 line-through" : "text-ink")}>
            {task.title}
          </span>
          {task.reviewed === 0 && !triage && (
            <Pill tone="accent">
              <Sparkles className="size-3" />
              {t("new")}
            </Pill>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          {showProject && task.project && (
            <ProjectChip slug={task.project} name={projectNames?.[task.project]} />
          )}
          {due && !done && <Pill tone={due.tone}>{due.text}</Pill>}
          {task.status === "doing" && (
            <Pill tone="accent">
              <CircleDot className="size-3" />
              {t("doing")}
            </Pill>
          )}
          {task.waiting_on && (
            <span className="inline-flex items-center gap-1 text-xs text-ink-3">
              <Hourglass className="size-3" />
              {task.waiting_on}
            </span>
          )}
          {task.source && (
            <span className="truncate text-xs text-ink-3" title={task.source_ref || task.source}>
              {t("from")} {task.source}
            </span>
          )}
        </div>
        {task.notes && <p className="mt-1 text-xs leading-relaxed text-ink-3">{task.notes}</p>}
      </div>

      {triage ? (
        <div className="flex shrink-0 items-center gap-1">
          <form action={keepTask}>
            <input type="hidden" name="id" value={task.id} />
            <button className="rounded-lg bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent transition hover:brightness-95">
              {t("keep")}
            </button>
          </form>
          <IconButton action={dropTask} id={task.id} title={t("drop")}>
            <X className="size-4" />
          </IconButton>
        </div>
      ) : (
        !done && (
          <div className="flex shrink-0 items-center opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
            {task.status !== "doing" && (
              <IconButton action={setStatus} id={task.id} status="doing" title={t("start")}>
                <Play className="size-3.5" />
              </IconButton>
            )}
            {task.status !== "waiting" ? (
              <IconButton action={setStatus} id={task.id} status="waiting" title={t("wait")}>
                <Hourglass className="size-3.5" />
              </IconButton>
            ) : (
              <IconButton action={setStatus} id={task.id} status="todo" title={t("backToTodo")}>
                <Undo2 className="size-3.5" />
              </IconButton>
            )}
            <IconButton action={dropTask} id={task.id} title={t("drop")}>
              <X className="size-3.5" />
            </IconButton>
          </div>
        )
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
    <ul className="divide-y divide-line">
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} projectNames={projectNames} showProject={showProject} triage={triage} />
      ))}
    </ul>
  );
}
