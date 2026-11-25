"use client";

import { useEffect, useState, useTransition } from "react";
import clsx from "clsx";
import { CheckCircle2, CircleDot, Hourglass, ListTodo, StickyNote, type LucideIcon } from "lucide-react";
import { moveTask } from "@/app/actions";
import type { Task, TaskStatus } from "@/lib/db";
import { dueInfo, projectColor } from "@/lib/ui-format";
import { useI18n } from "./I18n";
import { useOpenTask } from "./TaskOpen";
import type { Key } from "@/lib/i18n";

const COLUMNS: { status: TaskStatus; label: Key; icon: LucideIcon; tone: string }[] = [
  { status: "todo", label: "todo", icon: ListTodo, tone: "text-ink-3" },
  { status: "doing", label: "doing", icon: CircleDot, tone: "text-accent" },
  { status: "waiting", label: "waiting", icon: Hourglass, tone: "text-warn" },
  { status: "done", label: "done", icon: CheckCircle2, tone: "text-done" },
];

function Card({
  task,
  projectName,
  dragging,
  onDrag,
}: {
  task: Task;
  projectName: string | null;
  dragging: boolean;
  onDrag: (id: number) => void;
}) {
  const { t, locale, today } = useI18n();
  const open = useOpenTask();
  const due = dueInfo(task.due, today, locale, { overdue: t("overdue"), today: t("dueTodayShort"), tomorrow: t("tomorrow") });
  const done = task.status === "done";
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
        "relative cursor-pointer rounded-lg border border-line bg-panel px-3 py-2.5 transition outline-none hover:border-ink-3/40 focus-visible:ring-2 focus-visible:ring-accent/60",
        dragging && "opacity-40",
      )}
    >
      {task.reviewed === 0 && <span className="absolute inset-y-2 left-0 w-[3px] rounded-r bg-accent" />}
      <p
        title={task.title}
        className={clsx(
          "line-clamp-2 text-[13px] leading-[18px]",
          done ? "text-ink-3 line-through" : "text-ink",
          task.priority === 1 && !done && "font-medium",
        )}
      >
        {task.priority === 1 && !done && <span className="mr-1 text-danger">!</span>}
        {task.title}
      </p>
      <div className="mt-1.5 flex items-center gap-2 text-[11px] text-ink-3">
        {task.status === "waiting" && task.waiting_on ? (
          <span className="flex min-w-0 items-center gap-1">
            <Hourglass className="size-3 shrink-0" />
            <span className="truncate">{task.waiting_on}</span>
          </span>
        ) : (
          projectName && (
            <span className="flex min-w-0 items-center gap-1.5" title={projectName}>
              <span className="size-1.5 shrink-0 rounded-full" style={{ background: projectColor(task.project!) }} />
              <span className="truncate">{projectName}</span>
            </span>
          )
        )}
        {task.notes && <StickyNote className="size-3 shrink-0" />}
        {due && !done && (
          <span
            className={clsx(
              "ml-auto shrink-0 tabular-nums",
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

export function Board({ tasks: initial, projectNames }: { tasks: Task[]; projectNames: Record<string, string> }) {
  const { t } = useI18n();
  const [tasks, setTasks] = useState(initial);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [, start] = useTransition();
  useEffect(() => setTasks(initial), [initial]);

  const drop = (status: TaskStatus, e: React.DragEvent) => {
    e.preventDefault();
    setOver(null);
    setDragId(null);
    const id = Number(e.dataTransfer.getData("text/task-id"));
    const task = tasks.find((x) => x.id === id);
    if (!task || task.status === status) return;
    setTasks((ts) => ts.map((x) => (x.id === id ? { ...x, status, reviewed: 1 } : x)));
    start(() => moveTask(id, status));
  };

  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {COLUMNS.map(({ status, label, icon: Icon, tone }) => {
        const col = tasks.filter((x) => x.status === status);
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
              "flex min-h-40 flex-col rounded-panel border transition-colors",
              over === status ? "border-accent border-dashed bg-accent-soft/50" : "border-line bg-panel-2",
            )}
          >
            <header className="flex items-center gap-2 px-3 pt-3 pb-2">
              <Icon className={clsx("size-3.5", tone)} />
              <h2 className="text-[14px] font-semibold text-ink">{t(label)}</h2>
              <span className="ml-auto inline-block min-w-5 rounded-full bg-panel-3 px-1.5 text-center text-[12px] leading-5 font-medium text-ink tabular-nums">{col.length}</span>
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
              {!col.length && <p className="px-2 py-6 text-center text-[12px] text-ink-3">{t("nothing")}</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
