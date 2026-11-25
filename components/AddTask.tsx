import { Plus } from "lucide-react";
import { addTask } from "@/app/actions";
import { t } from "@/lib/i18n";

export function AddTask({
  projects,
  defaultProject,
  defaultDue,
  compact = false,
}: {
  projects: { slug: string; name: string }[];
  defaultProject?: string;
  defaultDue?: string;
  compact?: boolean;
}) {
  const field =
    "h-9 rounded-xl border border-line bg-panel-2/60 px-3 text-sm text-ink outline-none transition placeholder:text-ink-3 focus:border-accent/60 focus:bg-panel";
  return (
    <form action={addTask} className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-[200px] flex-1">
        <Plus className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
        <input name="title" required minLength={2} placeholder={t("addTask")} className={`${field} w-full pl-9`} />
      </div>
      <select name="project" defaultValue={defaultProject || ""} className={`${field} max-w-[180px]`}>
        <option value="">{t("noProject")}</option>
        {projects.map((p) => (
          <option key={p.slug} value={p.slug}>
            {p.name}
          </option>
        ))}
      </select>
      <input type="date" name="due" defaultValue={defaultDue} className={field} />
      {!compact && (
        <select name="priority" defaultValue="2" className={field}>
          <option value="1">{t("priorityHigh")}</option>
          <option value="2">{t("priorityNormal")}</option>
          <option value="3">{t("priorityLow")}</option>
        </select>
      )}
      <button className="h-9 rounded-xl bg-accent px-4 text-sm font-medium text-accent-ink transition hover:brightness-110">
        {t("add")}
      </button>
    </form>
  );
}
