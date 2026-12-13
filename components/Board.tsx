"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import clsx from "clsx";
import { Hourglass, Repeat, StickyNote } from "lucide-react";
import { moveTask } from "@/app/actions";
import type { TaskStatus } from "@/lib/db";
import { dueInfo, projectColor } from "@/lib/ui-format";
import { useI18n } from "./I18n";
import { useOpenTask } from "./TaskOpen";
import { useTaskFilter } from "./TaskFilter";
import { taskMatches, type BoardTask } from "@/lib/task-filter";
import { isRecurrence, RECURRENCE_LABEL } from "@/lib/recurrence";
import { NewDot, PriorityFlag } from "./ui";
import type { Key } from "@/lib/i18n";

const COLUMNS: { status: TaskStatus; label: Key }[] = [
  { status: "todo", label: "todo" },
  { status: "doing", label: "doing" },
  { status: "waiting", label: "waiting" },
  { status: "done", label: "done" },
];

function Card({
  task,
  projectName,
  dragging,
  onDrag,
}: {
  task: BoardTask;
  projectName: string | null;
  dragging: boolean;
  onDrag: (id: number) => void;
}) {
  const { t, locale, today } = useI18n();
  const open = useOpenTask();
  const due = dueInfo(task.due, today, locale, { overdue: t("overdue"), today: t("dueTodayShort"), tomorrow: t("tomorrow") });
  const done = task.status === "done";
  const repeats = isRecurrence(task.recurrence) && !done ? `${t("repeats")}: ${t(RECURRENCE_LABEL[task.recurrence])}` : null;
  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/task-id", String(task.id));
        e.dataTransfer.effectAllowed = "move";
        onDrag(task.id);
      }}
      onClick={() => open(task.id)}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), open(task.id))}
      className={clsx(
        "cursor-pointer rounded-lg bg-panel px-3 py-2.5 shadow-btn ring-1 ring-line transition outline-none hover:ring-line-strong focus-visible:ring-2 focus-visible:ring-accent/60",
        dragging && "opacity-40",
      )}
    >
      <div className="flex items-start gap-2">
        <p
          title={task.title}
          className={clsx("line-clamp-2 min-w-0 flex-1 text-[14px] leading-5", done ? "text-ink-3 line-through" : "text-ink")}
        >
          {task.priority === 1 && !done && <PriorityFlag label={t("priorityHighLabel")} />}
          {task.title}
        </p>
        {task.reviewed === 0 && <NewDot label={t("newHint")} className="mt-1.5" />}
      </div>
      <div className="mt-1 flex items-center gap-2 text-[12px] text-ink-3">
        {task.status === "waiting" && task.waiting_on ? (
          <span className="flex min-w-0 items-center gap-1">
            <Hourglass className="size-3 shrink-0" />
            <span className="truncate">{task.waiting_on}</span>
          </span>
        ) : (
          projectName && (
            <span className="flex min-w-0 items-center gap-1.5" title={projectName}>
              <span className="size-2 shrink-0 rounded-full" style={{ background: projectColor(task.project!) }} />
              <span className="truncate">{projectName}</span>
            </span>
          )
        )}
        {task.has_notes && <StickyNote className="size-3 shrink-0" aria-label={t("notes")} />}
        {repeats && (
          // As in the rows: right before the date, the task comes back when done.
          <span title={repeats} className={clsx("ml-auto inline-flex shrink-0", due && "-mr-1")}>
            <Repeat className="size-3" role="img" aria-label={repeats} />
          </span>
        )}
        {due && !done && (
          <span
            title={due.title}
            className={clsx(
              "shrink-0 tabular-nums",
              !repeats && "ml-auto",
              due.tone === "danger" && "font-medium text-danger",
              due.tone === "warn" && "font-medium text-warn",
            )}
          >
            {due.text}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * `index` is the page's filter index (id → searched text, lib/task-filter.ts), the same one the
 * filter field counts with, so the cards carry no second copy of the notes.
 */
export function Board({ tasks: initial, projectNames, index }: { tasks: BoardTask[]; projectNames: Record<string, string>; index: Record<number, string> }) {
  const { t } = useI18n();
  const [tasks, setTasks] = useState(initial);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [, start] = useTransition();
  // The page's text filter narrows the cards; a column's count then says how many of its cards show.
  const filter = useTaskFilter();
  // Moves still being saved: new server data (a live refresh landing mid-move) keeps them, so a
  // dropped card does not jump back to its old column and forward again.
  const moving = useRef(new Map<number, TaskStatus>());
  useEffect(
    () => setTasks(initial.map((x) => (moving.current.has(x.id) ? { ...x, status: moving.current.get(x.id)!, reviewed: 1 } : x))),
    [initial],
  );

  const drop = (status: TaskStatus, e: React.DragEvent) => {
    e.preventDefault();
    setOver(null);
    setDragId(null);
    const id = Number(e.dataTransfer.getData("text/task-id"));
    const task = tasks.find((x) => x.id === id);
    if (!task || task.status === status) return;
    moving.current.set(id, status);
    setTasks((ts) => ts.map((x) => (x.id === id ? { ...x, status, reviewed: 1 } : x)));
    start(async () => {
      try {
        await moveTask(id, status);
      } finally {
        moving.current.delete(id);
      }
    });
  };

  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {COLUMNS.map(({ status, label }) => {
        // A card the index does not know (it arrived this instant) stays visible, as a list row does.
        const col = tasks.filter((x) => x.status === status && (index[x.id] === undefined || taskMatches(filter, index[x.id])));
        return (
          <section
            key={status}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(status);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
            }}
            onDrop={(e) => drop(status, e)}
            onDragEnd={() => {
              setDragId(null);
              setOver(null);
            }}
            className={clsx(
              "flex min-h-40 flex-col rounded-panel transition-colors",
              over === status ? "bg-accent-soft ring-2 ring-accent/50 ring-inset" : "bg-panel-2",
            )}
          >
            <header className="flex items-baseline gap-2 px-3 pt-2.5 pb-2">
              <h2 className="text-[13px] leading-[18px] font-semibold text-ink">{t(label)}</h2>
              <span className="text-[13px] leading-[18px] text-ink-3 tabular-nums">{col.length}</span>
            </header>
            <div className="flex flex-col gap-1.5 px-2 pb-2">
              {col.map((task) => (
                <Card
                  key={task.id}
                  task={task}
                  projectName={task.project ? projectNames[task.project] || task.project : null}
                  dragging={dragId === task.id}
                  onDrag={setDragId}
                />
              ))}
              {!col.length && <p className="px-2 py-6 text-center text-[13px] text-ink-3">{t("nothing")}</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
