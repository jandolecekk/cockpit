import type { Task, TaskSession } from "@/lib/db";
import { t } from "@/lib/i18n";
import { CopyCommand } from "./CopyCommand";
import { TaskRow } from "./TaskRow";

/**
 * Today's "In progress" group: the tasks being worked on, each with the last line of the
 * session opened for it ("Work on it") and the command to resume that session.
 */
export function InProgress({
  tasks,
  sessions,
  projectNames,
}: {
  tasks: Task[];
  sessions: Record<number, TaskSession>;
  projectNames?: Record<string, string>;
}) {
  if (!tasks.length) return null;
  return (
    <section aria-label={t("doing")} className="mb-1 border-b border-line pb-1">
      <h3 className="pt-1 text-[12px] leading-4 font-semibold text-ink-3">{t("doing")}</h3>
      <ul className="flex flex-col">
        {tasks.map((task) => {
          const s = sessions[task.id];
          return [
            <TaskRow key={task.id} task={task} projectNames={projectNames} age="created" />,
            s && (
              <li key={`s${task.id}`} className="-mt-1 mb-2 flex flex-col items-start gap-1.5 pl-8">
                {s.last_message && <p className="line-clamp-2 text-[13px] leading-[18px] text-ink-2">{s.last_message}</p>}
                <CopyCommand command={s.resume} label={t("resume")} copied={t("copied")} />
              </li>
            ),
          ];
        })}
      </ul>
    </section>
  );
}
