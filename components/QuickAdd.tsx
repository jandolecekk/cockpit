"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import clsx from "clsx";
import { CalendarDays, Flag, Hourglass, Plus } from "lucide-react";
import { quickAdd } from "@/app/actions";
import { parseQuickAdd, type ParsedTask } from "@/lib/parse";
import { dueInfo, projectColor } from "@/lib/ui-format";
import { useI18n } from "./I18n";

export function ParsedChips({
  parsed,
  projects,
  className,
  onAccent = false,
}: {
  parsed: ParsedTask;
  projects: { slug: string; name: string }[];
  className?: string;
  /** On a selected (accent-filled) row, as in the command palette. */
  onAccent?: boolean;
}) {
  const { t, locale, today } = useI18n();
  const project = projects.find((p) => p.slug === parsed.project);
  const due = dueInfo(parsed.due || null, today, locale, {
    overdue: t("overdue"),
    today: t("dueTodayShort"),
    tomorrow: t("tomorrow"),
  });
  if (!project && !due && !parsed.priority && !parsed.waiting_on) return null;
  const chip = clsx(
    "inline-flex items-center gap-1 rounded-full px-2 text-[12px] leading-5 font-medium",
    onAccent ? "bg-accent-ink/20 text-accent-ink" : "bg-ink/[0.06] text-ink-2",
  );
  return (
    <span className={clsx("flex flex-wrap gap-1.5", className)}>
      {project && (
        <span className={chip}>
          <span className="size-2 rounded-full" style={{ background: projectColor(project.slug) }} />
          {project.name}
        </span>
      )}
      {due && (
        <span className={chip}>
          <CalendarDays className="size-3" />
          {due.text}
        </span>
      )}
      {parsed.priority && (
        <span className={clsx(chip, parsed.priority === 1 && !onAccent && "text-danger")}>
          <Flag className="size-3" />
          {t(parsed.priority === 1 ? "priorityHigh" : parsed.priority === 2 ? "priorityNormal" : "priorityLow")}
        </span>
      )}
      {parsed.waiting_on && (
        <span className={chip}>
          <Hourglass className="size-3" />
          {parsed.waiting_on}
        </span>
      )}
    </span>
  );
}

/** One input: "Napsat Anně #website zítra !1 @Anna". Parsed parts show as chips while typing. */
export function QuickAdd({
  projects,
  defaultProject,
  defaultDue,
}: {
  projects: { slug: string; name: string }[];
  defaultProject?: string;
  defaultDue?: string;
}) {
  const { t, today } = useI18n();
  const [value, setValue] = useState("");
  const [pending, start] = useTransition();
  const ref = useRef<HTMLInputElement>(null);
  const parsed = useMemo(() => parseQuickAdd(value, projects, today), [value, projects, today]);

  const submit = () => {
    if (parsed.title.trim().length < 2) return;
    const raw = value;
    setValue("");
    start(async () => {
      await quickAdd(raw, { project: defaultProject, due: defaultDue });
    });
    ref.current?.focus();
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative">
        <Plus className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
        <input
          ref={ref}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder={`${t("addTask")}   ${t("quickAddHint")}`}
          aria-label={t("addTask")}
          aria-busy={pending}
          className="h-8 w-full rounded-lg bg-panel-2 pr-3 pl-8 text-[14px] text-ink transition-colors placeholder:text-ink-3 hover:bg-panel-3/70 focus:bg-panel pointer-coarse:h-10"
        />
      </div>
      {value && <ParsedChips parsed={parsed} projects={projects} className="pl-1" />}
    </div>
  );
}
