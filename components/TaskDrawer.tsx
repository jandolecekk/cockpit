"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import clsx from "clsx";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Bot,
  CalendarDays,
  CheckCircle2,
  CircleDot,
  GitCommitHorizontal,
  Hash,
  Hourglass,
  ListTodo,
  Mail,
  MessageSquare,
  Scale,
  SquareTerminal,
  StickyNote,
  Trash2,
  User,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { loadTaskDetail, saveTask } from "@/app/actions";
import { useI18n } from "./I18n";
import { useOpenTask } from "./TaskOpen";
import { REFRESHED_EVENT } from "./LiveRefresh";
import { dueShortcuts, fmtDate } from "@/lib/dates";
import { SourceActions } from "./SourceBits";
import { dateIn, dueInfo, projectColor, relativeTime, shortDate } from "@/lib/ui-format";
import type { Key } from "@/lib/i18n";
import { historyRows, type HistoryRow } from "@/lib/history";
import { DROP_REASON_LABEL, isDropReason } from "@/lib/drop-reasons";
import { announceDrop } from "./DropAnnounce";
import { CopyCommand } from "./CopyCommand";
import { WorkOnTask } from "./WorkOnTask";
import { isRecurrence, nextDue, RECURRENCE_LABEL, RECURRENCES, type Recurrence } from "@/lib/recurrence";

/** Section heading inside the drawer. */
const h3 = "mb-1.5 px-1 text-[15px] leading-5 font-semibold text-ink";

type Detail = NonNullable<Awaited<ReturnType<typeof loadTaskDetail>>>;
type Task = Detail["task"];

const KIND_ICON: Record<string, LucideIcon> = {
  session: SquareTerminal,
  meeting: Users,
  slack: MessageSquare,
  email: Mail,
  decision: Scale,
  note: StickyNote,
  commit: GitCommitHorizontal,
};

const STATUSES: { value: Task["status"]; label: Key; icon: LucideIcon; tone: string }[] = [
  { value: "todo", label: "todo", icon: ListTodo, tone: "text-ink-2" },
  { value: "doing", label: "doing", icon: CircleDot, tone: "text-accent" },
  { value: "waiting", label: "wait", icon: Hourglass, tone: "text-warn" },
  { value: "done", label: "done", icon: CheckCircle2, tone: "text-ok" },
];

/** One row of the grouped form: label on the left, control on the right, an inset separator below. */
function Field({ label, tall, children }: { label: string; tall?: boolean; children: React.ReactNode }) {
  return (
    <div className="pl-3">
      <div
        className={clsx(
          "flex min-h-10 gap-2 border-b border-line pr-1.5 [div:last-child>&]:border-transparent",
          tall ? "items-start" : "items-center",
        )}
      >
        <dt className={clsx("w-24 shrink-0 text-[13px] text-ink-3", tall && "pt-[11px]")}>{label}</dt>
        <dd className="flex min-w-0 flex-1 items-center">{children}</dd>
      </div>
    </div>
  );
}

const quickBtn =
  "inline-flex h-6 items-center rounded-md px-2 text-[12px] font-medium whitespace-nowrap shadow-btn ring-1 ring-inset transition-colors pointer-coarse:h-9 pointer-coarse:px-3";

/**
 * Due date in the app's own format (not the browser's "dd.mm.yyyy"), with the same shortcuts as
 * Today: Today / Tomorrow / Friday / clear. The date itself opens the native picker.
 */
function DueField({ due, onChange }: { due: string | null; onChange: (due: string) => void }) {
  const { t, locale, today } = useI18n();
  const picker = useRef<HTMLInputElement>(null);
  const info = dueInfo(due, today, locale, { overdue: t("overdue"), today: t("dueTodayShort"), tomorrow: t("tomorrow") });
  const button = useRef<HTMLButtonElement>(null);
  const weekday = (d: string) => fmtDate(d, locale, { weekday: "long" });
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  const quick = dueShortcuts(today).map(({ key, date: d }) => ({
    key,
    date: d,
    label: key === "today" ? t("planToday") : key === "tomorrow" ? t("snooze") : cap(weekday(d)),
  }));
  const date = due ? shortDate(due, locale, Number(today.slice(0, 4))) : null;
  // Next to the date: "today", "tomorrow", "3 days overdue", or the weekday for any other day.
  const hint = due && info ? (info.text === date ? weekday(due) : info.text) : null;
  const openPicker = () => {
    const el = picker.current;
    if (!el) return;
    // Focus sits in the date field while its picker is open, so Esc there closes the picker only
    // (the drawer ignores Esc from fields) and hands focus back to the button.
    el.focus();
    try {
      el.showPicker();
    } catch {
      el.click();
    }
  };
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-1.5">
      <div className="flex min-w-0 items-center gap-1">
        <span className="relative min-w-0">
          <button
            ref={button}
            type="button"
            onClick={openPicker}
            title={t("pickDue")}
            aria-label={`${t("due")}: ${date ? `${date}${hint ? `, ${hint}` : ""}` : t("noDue")}. ${t("pickDue")}`}
            className={clsx(input, "inline-flex w-auto max-w-full items-center gap-1.5 whitespace-nowrap")}
          >
            <CalendarDays className="size-3.5 shrink-0 text-ink-3" aria-hidden />
            {date ? <span className="tabular-nums">{date}</span> : <span className="text-ink-3">{t("noDue")}</span>}
            {hint && (
              <span
                className={clsx(
                  "truncate text-[12px]",
                  info!.tone === "danger" ? "font-medium text-danger" : info!.tone === "warn" ? "font-medium text-warn" : "text-ink-3",
                )}
              >
                {hint}
              </span>
            )}
          </button>
          {/* The native picker, without its locale-formatted field. */}
          <input
            ref={picker}
            type="date"
            tabIndex={-1}
            aria-label={t("pickDue")}
            value={due || ""}
            onChange={(e) => {
              onChange(e.target.value);
              button.current?.focus();
            }}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              button.current?.focus();
            }}
            className="pointer-events-none absolute bottom-0 left-0 size-px opacity-0"
          />
        </span>
        {due && (
          <button
            type="button"
            onClick={() => onChange("")}
            title={t("clearDue")}
            aria-label={t("clearDue")}
            className="ml-auto grid size-6 shrink-0 place-items-center rounded-full text-ink-3 transition-colors hover:bg-ink/[0.08] hover:text-ink pointer-coarse:size-9"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        )}
      </div>
      {/* On a phone the shortcuts start under the label, so the three fit one line. */}
      <div className="flex flex-wrap items-center gap-1.5 pl-2 max-sm:-ml-[104px] max-sm:pl-0">
        {quick.map(({ key, date: d, label }) => (
          <button
            key={key}
            type="button"
            onClick={() => onChange(d)}
            aria-pressed={due === d}
            title={cap(fmtDate(d, locale, { weekday: "long", day: "numeric", month: "long" }))}
            className={clsx(
              quickBtn,
              due === d
                ? "bg-accent-soft text-accent ring-accent/30"
                : "bg-panel text-ink-2 ring-line-strong/60 hover:bg-panel-3 hover:text-ink",
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The repeat rule: None, Daily, Weekdays, Weekly, Monthly, Yearly. With a rule, a line under it says
 * when the next one would be due if the task were done today (lib/recurrence.ts nextDue).
 */
function RepeatField({ rule, due, onChange }: { rule: Recurrence | null; due: string | null; onChange: (rule: Recurrence | null) => void }) {
  const { t, locale, today } = useI18n();
  const next = rule ? nextDue(rule, due, today) : null;
  return (
    <div className={clsx("flex min-w-0 flex-1 flex-col", next && "gap-0.5 py-1.5")}>
      <select
        value={rule || ""}
        onChange={(e) => onChange(isRecurrence(e.target.value) ? e.target.value : null)}
        aria-label={t("repeat")}
        aria-describedby={next ? "repeat-next" : undefined}
        className={input}
      >
        <option value="">{t("repeatNone")}</option>
        {RECURRENCES.map((r) => (
          <option key={r} value={r}>
            {t(RECURRENCE_LABEL[r])}
          </option>
        ))}
      </select>
      {next && (
        <p id="repeat-next" className="px-2 text-[12px] leading-4 text-ink-3">
          {t("repeatNext").replace("{x}", fmtDate(next, locale, { weekday: "long", day: "numeric", month: "long" }))}
        </p>
      )}
    </div>
  );
}

/** Placeholder shown the moment the drawer opens, in the shape of the content that follows. */
function Skeleton({ label }: { label: string }) {
  const bar = "rounded-md bg-ink/[0.07]";
  return (
    <div role="status" aria-busy="true" className="flex flex-1 animate-pulse flex-col gap-6 px-3 py-4">
      <span className="sr-only">{label}</span>
      <div aria-hidden className={clsx(bar, "mx-2 h-[26px] w-3/4")} />
      <div aria-hidden className="rounded-lg bg-ink/[0.04]">
        {[28, 40, 36, 24].map((w, i) => (
          <div key={i} className="flex h-10 items-center gap-2 pl-3">
            <span className={clsx(bar, "h-3 w-16")} />
            <span className={clsx(bar, "ml-8 h-3")} style={{ width: `${w}%` }} />
          </div>
        ))}
      </div>
      <div aria-hidden className="flex flex-col gap-2 px-1">
        <span className={clsx(bar, "h-4 w-20")} />
        <span className="h-20 rounded-lg bg-ink/[0.04]" />
      </div>
      <div aria-hidden className="flex flex-col gap-2 px-1">
        <span className={clsx(bar, "h-4 w-32")} />
        <span className="h-16 rounded-lg bg-ink/[0.04]" />
      </div>
    </div>
  );
}

const input =
  "h-7 w-full rounded-md bg-transparent px-2 text-[13px] text-ink transition-colors hover:bg-ink/[0.05] focus:bg-ink/[0.06]";

function AutoTextarea({
  value,
  onCommit,
  className,
  placeholder,
}: {
  value: string;
  onCommit: (v: string) => void;
  className?: string;
  placeholder?: string;
}) {
  const [v, setV] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  const cancelled = useRef(false);
  useEffect(() => setV(value), [value]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [v]);
  return (
    <textarea
      ref={ref}
      rows={1}
      value={v}
      placeholder={placeholder}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        if (cancelled.current) {
          cancelled.current = false;
          return;
        }
        if (v !== value) onCommit(v);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          cancelled.current = true;
          setV(value);
          (e.target as HTMLTextAreaElement).blur();
        }
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.target as HTMLTextAreaElement).blur();
      }}
      className={clsx(
        "w-full resize-none overflow-hidden rounded-lg transition-colors placeholder:text-ink-3 focus:bg-ink/[0.06]",
        className,
      )}
    />
  );
}

const HISTORY_FIRST = 5;

/** The task's history: what changed, who did it when it was not the user, and when. Newest first. */
function History({ events, projects }: { events: Detail["history"]; projects: Detail["projects"] }) {
  const { t, locale, today, timezone } = useI18n();
  const [all, setAll] = useState(false);
  const rows = historyRows(events);
  if (!rows.length) return null;
  const year = Number(today.slice(0, 4));
  const day = (d: string | null) => (d ? shortDate(d, locale, year) : "");
  const fill = (key: Key, x: string | null) => t(key).replace("{x}", x || "–");
  const reasonLabel = (v: string | null) => (isDropReason(v) ? t(DROP_REASON_LABEL[v]).toLocaleLowerCase(locale) : v || "–");
  const text = (r: HistoryRow): string => {
    const v = r.value;
    switch (r.what) {
      case "created":
        return t("histCreated");
      case "status":
        if (v === "waiting") return r.detail ? fill("histWaitingOn", r.detail) : t("histWaiting");
        return t(v === "doing" ? "histDoing" : v === "done" ? "histDone" : v === "dropped" ? "histDropped" : "histTodo");
      case "due":
        return v ? fill("histDueSet", day(v)) : t("histDueCleared");
      case "project":
        return v ? fill("histProject", projects.find((p) => p.slug === v)?.name || v) : t("histNoProject");
      case "priority":
        return fill("histPriority", t(v === "1" ? "priorityHigh" : v === "3" ? "priorityLow" : "priorityNormal"));
      case "waiting_on":
        return v ? fill("histWaitingOn", v) : fill("histNotWaiting", r.old);
      case "title":
        return t("histTitle");
      case "note":
        return t(v ? "histNote" : "histNotes");
      case "triage":
        if (v === "planned") return r.detail ? fill("histPlanned", day(r.detail)) : t("histKept");
        return t(v === "dropped" ? "histTriageDropped" : v === "done" ? "histTriageDone" : "histKept");
      case "follow_up":
        if (v === "nudge") return r.detail ? fill("histNudgeNext", day(r.detail)) : t("histNudge");
        return t(v === "reply" ? "histReply" : "histGiveUp");
      case "drop_reason":
        return fill("histDropReason", reasonLabel(v));
      case "sync_undo":
        return t(v === "redone" ? "histSyncRedone" : r.detail === "dropped" ? "histSyncDropped" : "histSyncReopened");
      case "recurrence":
        return isRecurrence(v) ? fill("histRepeat", t(RECURRENCE_LABEL[v])) : t("histRepeatOff");
      case "repeat":
        return t(v === "withdrawn" ? "histRepeatWithdrawn" : v === "restored" ? "histRepeatRestored" : "histRepeatSpawned");
    }
  };
  // "Dropped: duplicate": the reason on the line that dropped the task.
  const line = (r: HistoryRow) => (r.reason && r.what !== "drop_reason" ? `${text(r)}: ${reasonLabel(r.reason)}` : text(r));
  const shown = all ? rows : rows.slice(0, HISTORY_FIRST);
  return (
    <section>
      <h3 className={h3}>{t("history")}</h3>
      <ol className="flex flex-col px-1">
        {shown.map((r) => (
          <li key={r.id} className="flex items-baseline gap-2 py-[3px] text-[13px] leading-[18px] text-ink-2">
            <span className="min-w-0 flex-1" title={r.what === "note" && r.value ? r.value : undefined}>
              {line(r)}
              {r.actor !== "me" && <span className="text-ink-3"> {t(r.actor === "sync" ? "histBySync" : "histByClaude")}</span>}
            </span>
            <time dateTime={r.ts} title={new Date(r.ts).toLocaleString(locale, { timeZone: timezone })} className="shrink-0 text-[12px] text-ink-3 tabular-nums">
              {day(dateIn(r.ts, timezone))}
            </time>
          </li>
        ))}
      </ol>
      {!all && rows.length > HISTORY_FIRST && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="mt-1 ml-1 inline-flex h-6 items-center rounded text-[13px] text-accent hover:underline pointer-coarse:h-9"
        >
          {t("histMore")} ({rows.length - HISTORY_FIRST})
        </button>
      )}
    </section>
  );
}

export function TaskDrawer() {
  const params = useSearchParams();
  const id = Number(params.get("task")) || null;
  const open = useOpenTask();
  const { t, locale, timezone } = useI18n();
  // Dates in the configured timezone, as the server-rendered rows show them.
  const ago = (iso: string | null) => relativeTime(iso, locale, (i) => dateIn(i, timezone));
  const [data, setData] = useState<Detail | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "missing" | "error">("idle");
  const [shown, setShown] = useState(false);
  const [saving, startTransition] = useTransition();
  const savingRef = useRef(false);
  savingRef.current = saving;
  const panel = useRef<HTMLElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  // Focus the panel on open and give focus back to what opened it on close.
  useEffect(() => {
    if (id) {
      if (!returnFocus.current) returnFocus.current = document.activeElement as HTMLElement | null;
      requestAnimationFrame(() => panel.current?.focus());
    } else if (returnFocus.current) {
      returnFocus.current.focus?.();
      returnFocus.current = null;
    }
  }, [id]);

  useEffect(() => {
    if (!id) {
      setShown(false);
      return;
    }
    let live = true;
    setState("loading");
    // Slide in at once with a skeleton; the content replaces it when it arrives.
    const frame = requestAnimationFrame(() => setShown(true));
    loadTaskDetail(id).then((d) => {
      if (!live) return;
      setData(d);
      setState(d ? "idle" : "missing");
    }).catch(() => {
      // The server is down or the request failed: say so instead of a skeleton that never ends.
      if (live) setState("error");
    });
    return () => {
      live = false;
      cancelAnimationFrame(frame);
    };
  }, [id]);

  useEffect(() => {
    if (!id) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target instanceof Element && e.target.closest("textarea, input, select"))) open(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id, open]);

  // After a live refresh, show what changed elsewhere (Claude added a note), unless a change of
  // yours is still being saved. Typing defers the refresh itself (LiveRefresh).
  useEffect(() => {
    if (!id) return;
    const reload = () => {
      if (savingRef.current) return;
      loadTaskDetail(id).then((d) => {
        if (d && !savingRef.current) setData((cur) => (cur?.task.id === d.task.id ? d : cur));
      });
    };
    window.addEventListener(REFRESHED_EVENT, reload);
    return () => window.removeEventListener(REFRESHED_EVENT, reload);
  }, [id]);

  if (!id) return null;

  const task = data?.task.id === id ? data.task : null;
  const save = (patch: Parameters<typeof saveTask>[1]) => {
    if (!task) return;
    if (patch.status === "dropped" && task.status !== "dropped") announceDrop({ ids: [task.id], title: task.title });
    setData((d) => (d ? { ...d, task: { ...d.task, ...patch } as Task } : d));
    startTransition(async () => {
      const updated = await saveTask(task.id, patch);
      if (!updated) return;
      setData((d) => (d && d.task.id === updated.id ? { ...d, task: updated } : d));
      // The save added history lines: fetch them (and anything Claude changed meanwhile).
      const fresh = await loadTaskDetail(updated.id);
      if (fresh) setData((d) => (d && d.task.id === fresh.task.id ? { ...d, history: fresh.history } : d));
    });
  };

  return (
    <div className="fixed inset-0 z-40">
      <button
        aria-label={t("close")}
        tabIndex={-1}
        onClick={() => open(null)}
        className={clsx("absolute inset-0 bg-[var(--scrim)] transition-opacity duration-150", shown ? "opacity-100" : "opacity-0")}
      />
      <aside
        ref={panel}
        tabIndex={-1}
        onKeyDown={(e) => {
          // Keep Tab inside the panel.
          if (e.key !== "Tab") return;
          const f = [...e.currentTarget.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea")].filter(
            (x) => !x.hasAttribute("disabled"),
          );
          if (!f.length) return;
          const first = f[0];
          const last = f[f.length - 1];
          if (e.shiftKey && (document.activeElement === first || document.activeElement === e.currentTarget)) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }}
        role="dialog"
        aria-modal="true"
        aria-label={task?.title || (state === "missing" ? t("taskNotFound") : state === "error" ? t("loadFailed") : t("loading"))}
        className={clsx(
          "glass absolute inset-y-2 right-2 left-2 flex flex-col overflow-hidden rounded-2xl outline-none transition duration-200 ease-out sm:left-auto sm:w-[480px]",
          shown ? "translate-x-0 opacity-100" : "translate-x-4 opacity-0",
        )}
      >
        <header className="flex items-center gap-2 border-b border-line px-3 py-2.5">
          {!task && state === "loading" && <div aria-hidden className="h-7 w-56 max-w-full animate-pulse rounded-md bg-ink/[0.06]" />}
          {task && (
            // Status as a macOS segmented control.
            <div className="flex min-w-0 flex-1 rounded-md bg-ink/[0.06] p-0.5 sm:flex-none">
              {STATUSES.map((s) => {
                const Icon = s.icon;
                const active = task.status === s.value;
                return (
                  <button
                    key={s.value}
                    onClick={() => save({ status: s.value })}
                    aria-pressed={active}
                    className={clsx(
                      "inline-flex h-6 flex-1 items-center justify-center gap-1.5 rounded-[5px] px-2 text-[12px] font-medium whitespace-nowrap transition-colors pointer-coarse:h-8 sm:flex-none sm:px-2.5",
                      active ? "bg-segment text-ink shadow-btn" : "text-ink-2 hover:text-ink",
                    )}
                  >
                    <Icon className={clsx("size-3.5 max-sm:hidden", active ? s.tone : "text-ink-3")} aria-hidden />
                    {t(s.label)}
                  </button>
                );
              })}
            </div>
          )}
          <button
            onClick={() => open(null)}
            aria-label={t("close")}
            title={`${t("close")} (Esc)`}
            className="ml-auto grid size-7 shrink-0 place-items-center rounded-full bg-ink/[0.06] text-ink-2 transition-colors hover:bg-ink/[0.1] hover:text-ink pointer-coarse:size-9"
          >
            <X className="size-3.5" />
          </button>
        </header>

        {!task ? (
          state === "missing" || state === "error" ? (
            <p role={state === "error" ? "alert" : undefined} className="p-6 text-[13px] text-ink-3">
              {t(state === "error" ? "loadFailed" : "taskNotFound")}
            </p>
          ) : (
            <Skeleton label={t("loading")} />
          )
        ) : (
          <div className="flex-1 overflow-y-auto">
            <div className="flex flex-col gap-6 px-3 py-4">
              <AutoTextarea
                value={task.title}
                onCommit={(v) => save({ title: v })}
                className={clsx(
                  "bg-transparent px-2 py-1 text-[20px] leading-[26px] font-semibold tracking-[-0.01em] hover:bg-ink/[0.04]",
                  task.status === "done" ? "text-ink-3 line-through" : "text-ink",
                )}
              />

              <dl className="rounded-lg bg-ink/[0.04]">
                <Field label={t("project")}>
                  <select
                    value={task.project || ""}
                    onChange={(e) => save({ project: e.target.value })}
                    className={input}
                  >
                    <option value="">{t("noProject")}</option>
                    {data!.projects.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t("due")} tall>
                  <DueField due={task.due} onChange={(due) => save({ due })} />
                </Field>
                <Field label={t("repeat")} tall={!!task.recurrence}>
                  <RepeatField rule={isRecurrence(task.recurrence) ? task.recurrence : null} due={task.due} onChange={(recurrence) => save({ recurrence })} />
                </Field>
                <Field label={t("priority")}>
                  <div className="ml-2 flex rounded-md bg-ink/[0.06] p-0.5">
                    {([1, 2, 3] as const).map((p) => (
                      <button
                        key={p}
                        onClick={() => save({ priority: p })}
                        aria-pressed={task.priority === p}
                        className={clsx(
                          "inline-flex h-6 items-center rounded-[5px] px-2.5 text-[12px] font-medium transition-colors pointer-coarse:h-8",
                          task.priority === p
                            ? clsx("bg-segment shadow-btn", p === 1 ? "text-danger" : "text-ink")
                            : "text-ink-2 hover:text-ink",
                        )}
                      >
                        {t(p === 1 ? "priorityHigh" : p === 2 ? "priorityNormal" : "priorityLow")}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label={t("waitingOn")}>
                  <input
                    key={`w${task.id}${task.waiting_on}`}
                    defaultValue={task.waiting_on || ""}
                    placeholder="–"
                    onBlur={(e) => e.target.value !== (task.waiting_on || "") && save({ waiting_on: e.target.value })}
                    onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                    className={input}
                  />
                </Field>
              </dl>

              <WorkOnTask
                key={`work${task.id}`}
                taskId={task.id}
                work={data!.work}
                onStarted={() => loadTaskDetail(task.id).then((d) => d && setData((cur) => (cur?.task.id === d.task.id ? d : cur)))}
              />

              {data!.sessions.length > 0 && (
                <section>
                  <h3 className={h3}>{t("taskSessions")}</h3>
                  <ul className="flex flex-col gap-2">
                    {data!.sessions.map((s) => (
                      <li key={s.id} className="flex flex-col items-start gap-1.5 rounded-lg bg-ink/[0.04] px-3 py-2.5">
                        <p className="flex max-w-full flex-wrap items-center gap-x-2 text-[12px] leading-5 text-ink-3">
                          <span className="font-medium text-ink-2">{ago(s.updated_at)}</span>
                          {s.branch && <span className="min-w-0 truncate font-mono">{s.branch}</span>}
                        </p>
                        {s.last_message && <p className="line-clamp-3 text-[13px] leading-[18px] text-ink">{s.last_message}</p>}
                        <CopyCommand command={s.resume} label={t("resume")} copied={t("copied")} />
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section>
                <h3 className={h3}>{t("notes")}</h3>
                <AutoTextarea
                  value={task.notes || ""}
                  onCommit={(v) => save({ notes: v })}
                  placeholder={t("addNotes")}
                  className="min-h-20 bg-ink/[0.04] px-3 py-2 text-[14px] leading-[21px] text-ink"
                />
              </section>

              <section>
                <h3 className={clsx(h3, "flex items-center gap-1.5")}>
                  {task.created_by === "claude" ? <Bot className="size-4 text-ink-3" aria-hidden /> : <User className="size-4 text-ink-3" aria-hidden />}
                  {t("whyHere")}
                </h3>
                <div className="rounded-lg bg-ink/[0.04] px-3 py-2.5">
                <p className="text-[13px] leading-[18px] text-ink-2">
                  {task.created_by === "claude" ? t("createdByClaude") : t("createdByMe")} · {ago(task.created_at)}
                  {task.source && (
                    <>
                      {" · "}
                      {t("from")} <span className="text-ink">{task.source}</span>
                    </>
                  )}
                </p>
                <SourceActions
                  url={data!.link}
                  // The session a task came from can also be one opened for it: its command is listed above then.
                  resume={data!.resume && data!.sessions.some((s) => data!.resume!.endsWith(` ${s.id}`)) ? null : data!.resume}
                  labels={{ open: t("openSource"), resume: t("resume"), copied: t("copied") }}
                  className="mt-1.5"
                />
                {data!.source && (
                  <div className="mt-2.5 border-t border-line pt-2.5">
                    <div className="flex items-center gap-2 text-[13px] font-medium text-ink">
                      {(() => {
                        const Icon = KIND_ICON[data!.source.kind] || StickyNote;
                        return <Icon className="size-3.5 shrink-0 text-ink-3" />;
                      })()}
                      <span className="min-w-0 truncate">{data!.source.title}</span>
                      <span className="ml-auto shrink-0 text-[12px] font-normal text-ink-3">
                        {ago(data!.source.ts)}
                      </span>
                    </div>
                    {data!.source.body && (
                      <div className="md mt-1.5 text-[13px] text-ink-2">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{data!.source.body}</ReactMarkdown>
                      </div>
                    )}
                  </div>
                )}
                </div>
              </section>

              {data!.entities.length > 0 && (
                <section>
                  <h3 className={h3}>{t("wherePeople")}</h3>
                  <div className="flex flex-wrap gap-1.5">
                    {data!.entities.map((e) => (
                      <Link
                        key={e.id}
                        href={`/people/${e.id}`}
                        className={clsx(
                          "inline-flex h-6 items-center gap-1 rounded-full bg-accent-soft px-2.5 text-[12px] font-medium text-accent transition-colors hover:bg-accent-fill hover:text-accent-ink",
                        )}
                      >
                        {e.kind === "topic" ? <Hash className="size-3" /> : <User className="size-3" />}
                        {e.name}
                      </Link>
                    ))}
                  </div>
                </section>
              )}

              {data!.project && (
                <section>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2 px-1">
                    <h3 className="flex min-w-0 items-center gap-2 text-[15px] leading-5 font-semibold text-ink">
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ background: projectColor(data!.project.slug) }}
                      />
                      {data!.project.name}
                    </h3>
                    <Link
                      href={`/projects/${data!.project.slug}`}
                      className="shrink-0 text-[13px] text-accent hover:underline"
                    >
                      {t("openProject")}
                    </Link>
                  </div>
                  {data!.project.left_off && (
                    <p className="px-1 text-[13px] leading-[19px] text-ink-2">
                      <span className="text-ink-3">{t("leftOff")}: </span>
                      {data!.project.left_off}
                    </p>
                  )}
                  {data!.project.next_step && (
                    <p className="mt-1 px-1 text-[13px] leading-[19px] text-ink-2">
                      <span className="text-ink-3">{t("nextStep")}: </span>
                      {data!.project.next_step}
                    </p>
                  )}
                </section>
              )}

              {data!.recent.length > 0 && (
                <section>
                  <h3 className={h3}>{t("relatedContext")}</h3>
                  <ul className="rounded-lg bg-ink/[0.04] px-3">
                    {data!.recent.map((c) => {
                      const Icon = KIND_ICON[c.kind] || StickyNote;
                      return (
                        <li key={c.id} className="flex gap-2.5">
                          <Icon className="mt-[11px] size-3.5 shrink-0 text-ink-3" aria-hidden />
                          <details className="group min-w-0 flex-1 border-b border-line py-2 [li:last-child_&]:border-transparent">
                            <summary className="flex cursor-pointer list-none items-center gap-2 rounded text-[13px] leading-[18px] [&::-webkit-details-marker]:hidden">
                              <span className="min-w-0 flex-1 truncate text-ink-2 group-open:text-ink">{c.title}</span>
                              <span className="shrink-0 text-[12px] text-ink-3">{ago(c.ts)}</span>
                            </summary>
                            {c.body && (
                              <div className="md mt-1.5 mb-0.5 text-[13px] text-ink-2">
                                <ReactMarkdown remarkPlugins={[remarkGfm]}>{c.body}</ReactMarkdown>
                              </div>
                            )}
                          </details>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              <History key={task.id} events={data!.history} projects={data!.projects} />
            </div>
          </div>
        )}

        {task && (
          <footer className="flex items-center justify-between gap-2 border-t border-line px-4 py-2 text-[12px] text-ink-3">
            <span>
              {t("created")} {ago(task.created_at)} · {t("updated")} {ago(task.updated_at)}
            </span>
            {task.status !== "dropped" ? (
              <button
                onClick={() => {
                  save({ status: "dropped" });
                  open(null);
                }}
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-2 font-medium text-ink-2 transition-colors hover:bg-danger-soft hover:text-danger pointer-coarse:h-9"
              >
                <Trash2 className="size-3.5" aria-hidden />
                {t("drop")}
              </button>
            ) : (
              <span>{t("dropped")}</span>
            )}
          </footer>
        )}
      </aside>
    </div>
  );
}
