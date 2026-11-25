"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import clsx from "clsx";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  CircleDot,
  ExternalLink,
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
import { dueInfo, hueOf, relativeTime } from "@/lib/ui-format";
import type { Key } from "@/lib/i18n";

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

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="pt-1.5 text-[12px] text-ink-3">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}

const input =
  "h-8 w-full rounded-lg border border-transparent bg-transparent px-2 text-[13px] text-ink outline-none transition hover:border-line focus:border-accent/60 focus:bg-panel-2/60";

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
        "w-full resize-none overflow-hidden rounded-lg border border-transparent bg-transparent px-2 py-1 outline-none transition placeholder:text-ink-3 hover:border-line focus:border-accent/60 focus:bg-panel-2/60",
        className,
      )}
    />
  );
}

export function TaskDrawer() {
  const params = useSearchParams();
  const id = Number(params.get("task")) || null;
  const open = useOpenTask();
  const { t, locale, today } = useI18n();
  const [data, setData] = useState<Detail | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "missing">("idle");
  const [shown, setShown] = useState(false);
  const [, startTransition] = useTransition();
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
    loadTaskDetail(id).then((d) => {
      if (!live) return;
      setData(d);
      setState(d ? "idle" : "missing");
      requestAnimationFrame(() => setShown(true));
    });
    return () => {
      live = false;
    };
  }, [id]);

  useEffect(() => {
    if (!id) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target as HTMLElement).closest("textarea, input, select")) open(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id, open]);

  if (!id) return null;

  const task = data?.task.id === id ? data.task : null;
  const save = (patch: Parameters<typeof saveTask>[1]) => {
    if (!task) return;
    setData((d) => (d ? { ...d, task: { ...d.task, ...patch } as Task } : d));
    startTransition(async () => {
      const updated = await saveTask(task.id, patch);
      if (updated) setData((d) => (d && d.task.id === updated.id ? { ...d, task: updated } : d));
    });
  };
  const due = task ? dueInfo(task.due, today, locale, { overdue: t("overdue"), today: t("dueTodayShort"), tomorrow: t("tomorrow") }) : null;
  const isUrl = (s: string | null) => !!s && /^https?:\/\//.test(s);

  return (
    <div className="fixed inset-0 z-40">
      <button
        aria-label={t("close")}
        tabIndex={-1}
        onClick={() => open(null)}
        className={clsx("absolute inset-0 bg-black/30 transition-opacity duration-150", shown ? "opacity-100" : "opacity-0")}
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
        aria-label={task?.title || t("loading")}
        className={clsx(
          "absolute top-0 right-0 flex h-full w-full flex-col border-l outline-none border-line bg-panel shadow-2xl transition duration-200 ease-out sm:w-[480px]",
          shown ? "translate-x-0 opacity-100" : "translate-x-4 opacity-0",
        )}
      >
        <header className="flex items-center gap-1 border-b border-line px-4 py-2.5">
          {task &&
            STATUSES.map((s) => {
              const Icon = s.icon;
              const active = task.status === s.value;
              return (
                <button
                  key={s.value}
                  onClick={() => save({ status: s.value })}
                  className={clsx(
                    "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] transition",
                    active ? `bg-panel-2 font-medium ${s.tone}` : "text-ink-3 hover:bg-panel-2/60 hover:text-ink-2",
                  )}
                >
                  <Icon className="size-3.5" />
                  {t(s.label)}
                </button>
              );
            })}
          <button
            onClick={() => open(null)}
            aria-label={t("close")}
            title={`${t("close")} (Esc)`}
            className="ml-auto grid size-8 place-items-center rounded-lg text-ink-3 transition hover:bg-panel-2 hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </header>

        {!task ? (
          <p className="p-6 text-sm text-ink-3">{state === "missing" ? t("taskNotFound") : t("loading")}</p>
        ) : (
          <div className="flex-1 overflow-y-auto">
            <div className="flex flex-col gap-5 px-4 py-4">
              <AutoTextarea
                value={task.title}
                onCommit={(v) => save({ title: v })}
                className={clsx("text-[18px] leading-snug font-semibold", task.status === "done" && "text-ink-3 line-through")}
              />

              <dl className="grid grid-cols-[96px_1fr] gap-x-2 gap-y-1 px-2">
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
                <Field label={t("due")}>
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={task.due || ""}
                      onChange={(e) => save({ due: e.target.value })}
                      className={clsx(input, "w-auto")}
                    />
                    {due && (
                      <span
                        className={clsx(
                          "text-[12px] whitespace-nowrap",
                          due.tone === "danger" ? "text-danger" : due.tone === "warn" ? "text-warn" : "text-ink-3",
                        )}
                      >
                        {due.text}
                      </span>
                    )}
                  </div>
                </Field>
                <Field label={t("priority")}>
                  <div className="flex gap-1 px-1 pt-0.5">
                    {([1, 2, 3] as const).map((p) => (
                      <button
                        key={p}
                        onClick={() => save({ priority: p })}
                        className={clsx(
                          "rounded-md px-2.5 py-1 text-[12px] transition",
                          task.priority === p
                            ? p === 1
                              ? "bg-danger-soft font-medium text-danger"
                              : "bg-panel-2 font-medium text-ink"
                            : "text-ink-3 hover:bg-panel-2/60",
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

              <section>
                <h3 className="mb-1 px-2 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{t("notes")}</h3>
                <AutoTextarea
                  value={task.notes || ""}
                  onCommit={(v) => save({ notes: v })}
                  placeholder={t("addNotes")}
                  className="min-h-16 text-[13px] leading-relaxed text-ink-2"
                />
              </section>

              <section className="rounded-xl border border-line bg-panel-2/40 p-3">
                <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
                  {task.created_by === "claude" ? <Bot className="size-3.5 text-accent" /> : <User className="size-3.5" />}
                  {t("whyHere")}
                </h3>
                <p className="text-[12.5px] text-ink-2">
                  {task.created_by === "claude" ? t("createdByClaude") : t("createdByMe")} · {relativeTime(task.created_at, locale)}
                  {task.source && (
                    <>
                      {" · "}
                      {t("from")} <span className="text-ink">{task.source}</span>
                    </>
                  )}
                </p>
                {isUrl(task.source_ref) && (
                  <a
                    href={task.source_ref!}
                    target="_blank"
                    className="mt-1 inline-flex items-center gap-1 text-[12px] text-accent hover:underline"
                  >
                    {t("source")} <ExternalLink className="size-3" />
                  </a>
                )}
                {data!.source && (
                  <div className="mt-3 border-t border-line pt-3">
                    <div className="flex items-center gap-2 text-[13px] font-medium">
                      {(() => {
                        const Icon = KIND_ICON[data!.source.kind] || StickyNote;
                        return <Icon className="size-3.5 shrink-0 text-ink-3" />;
                      })()}
                      <span className="min-w-0 truncate">{data!.source.title}</span>
                      <span className="ml-auto shrink-0 text-[11px] font-normal text-ink-3">
                        {relativeTime(data!.source.ts, locale)}
                      </span>
                    </div>
                    {data!.source.body && (
                      <div className="md mt-2 text-[12.5px] text-ink-2">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{data!.source.body}</ReactMarkdown>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {data!.entities.length > 0 && (
                <section className="px-2">
                  <h3 className="mb-2 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{t("wherePeople")}</h3>
                  <div className="flex flex-wrap gap-1.5">
                    {data!.entities.map((e) => (
                      <Link
                        key={e.id}
                        href={`/people/${e.id}`}
                        className={clsx(
                          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] transition",
                          e.kind === "topic" ? "bg-accent-soft text-accent" : "bg-panel-2 text-ink-2 hover:text-ink",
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
                <section className="px-2">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
                      <span
                        className="size-2 rounded-full"
                        style={{ background: `hsl(${hueOf(data!.project.slug)} 65% 55%)` }}
                      />
                      {data!.project.name}
                    </h3>
                    <Link
                      href={`/projects/${data!.project.slug}`}
                      className="inline-flex items-center gap-1 text-[11.5px] text-ink-3 hover:text-ink"
                    >
                      {t("openProject")} <ArrowRight className="size-3" />
                    </Link>
                  </div>
                  {data!.project.left_off && (
                    <p className="text-[12.5px] leading-relaxed text-ink-2">
                      <span className="text-ink-3">{t("leftOff")}: </span>
                      {data!.project.left_off}
                    </p>
                  )}
                  {data!.project.next_step && (
                    <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">
                      <span className="text-ink-3">{t("nextStep")}: </span>
                      {data!.project.next_step}
                    </p>
                  )}
                </section>
              )}

              {data!.recent.length > 0 && (
                <section className="px-2">
                  <h3 className="mb-1 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{t("relatedContext")}</h3>
                  <ul>
                    {data!.recent.map((c) => {
                      const Icon = KIND_ICON[c.kind] || StickyNote;
                      return (
                        <li key={c.id} className="border-b border-line last:border-0">
                          <details className="group py-1.5">
                            <summary className="flex cursor-pointer list-none items-center gap-2 text-[12.5px] [&::-webkit-details-marker]:hidden">
                              <Icon className="size-3.5 shrink-0 text-ink-3" />
                              <span className="min-w-0 flex-1 truncate text-ink-2 group-open:text-ink">{c.title}</span>
                              <span className="shrink-0 text-[11px] text-ink-3">{relativeTime(c.ts, locale)}</span>
                            </summary>
                            {c.body && (
                              <div className="md mt-1.5 mb-1 ml-5 text-[12px] text-ink-2">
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
            </div>
          </div>
        )}

        {task && (
          <footer className="flex items-center justify-between border-t border-line px-4 py-2.5 text-[11.5px] text-ink-3">
            <span>
              {t("created")} {relativeTime(task.created_at, locale)} · {t("updated")} {relativeTime(task.updated_at, locale)}
            </span>
            {task.status !== "dropped" ? (
              <button
                onClick={() => {
                  save({ status: "dropped" });
                  open(null);
                }}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 transition hover:bg-danger-soft hover:text-danger"
              >
                <Trash2 className="size-3.5" />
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
