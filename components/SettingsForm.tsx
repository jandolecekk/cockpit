"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import clsx from "clsx";
import { X } from "lucide-react";
import { saveSettingsForm, type SaveSettingsResult } from "@/app/settings-actions";
import type { Key } from "@/lib/i18n";
import { setLeaveGuard } from "@/lib/leave-guard";
import type { SettingsField, SettingsValues, SettingsView, SourceValue } from "@/lib/settings";
import type { PhoneView } from "@/lib/phone-view";
import { ExportLinks } from "./ExportLinks";
import { PhoneAccess } from "./PhoneAccess";
import { useI18n } from "./I18n";
import { quietButton } from "./styles";

// The form controls of the project editor (components/ProjectEditor.tsx).
const label = "mb-1 block text-[13px] font-medium text-ink-2";
const field =
  "w-full rounded-md bg-ink/[0.06] px-2.5 text-[14px] text-ink placeholder:text-ink-3 transition-colors hover:bg-ink/[0.08] focus:bg-ink/[0.08] disabled:opacity-50";
const hintText = "mt-1 text-[12px] leading-[18px] text-ink-3";
const check = "size-4 shrink-0 accent-accent-fill";

/** Each language under its own name, so the picker reads the same whatever the UI language is. */
const LANGUAGE_NAME: Record<string, string> = { en: "English", cs: "Čeština" };

const ERROR_TEXT: Record<Exclude<SaveSettingsResult, { ok: true }>["error"], Key> = {
  badInput: "projErrSave",
  badLanguage: "projErrSave",
  tooLong: "setErrTooLong",
  tooMany: "setErrTooMany",
  badChars: "setErrChars",
  badTime: "setErrTime",
  badWorkday: "setErrWorkday",
  badTimezone: "setErrTimezone",
  badEmail: "setErrEmail",
  badTool: "setErrTool",
  badPath: "setErrPath",
  badCommand: "setErrCommand",
  badNumber: "setErrNumber",
  badFile: "setErrFile",
  writeFailed: "setErrWrite",
  readOnly: "setErrReadOnly",
  forbidden: "setErrForbidden",
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The DOM id of a field's first control: the label points to it, and a refused save puts the focus there. */
const domId = (f: SettingsField) => `set-${f.replace(/\./g, "-")}`;

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="border-t border-line pt-5">
      <h2 id={id} className="text-[17px] leading-[22px] font-semibold tracking-[-0.01em] text-ink">
        {title}
      </h2>
      {note && <p className={hintText}>{note}</p>}
      <div className="mt-3 flex flex-col gap-4">{children}</div>
    </section>
  );
}

function TextField({
  id,
  title,
  hint,
  value,
  onChange,
  invalid,
  mono,
  children,
  ...input
}: {
  id: string;
  title: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
  mono?: boolean;
  children?: React.ReactNode;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "id" | "value" | "onChange" | "title">) {
  return (
    <div>
      <label htmlFor={id} className={label}>
        {title}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="off"
          aria-invalid={invalid || undefined}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className={clsx(field, "h-8 min-w-0 flex-1 pointer-coarse:h-10", mono && "font-mono text-[13px]")}
          {...(mono ? { autoCapitalize: "off", spellCheck: false } : {})}
          {...input}
        />
        {children}
      </div>
      {hint && (
        <p id={`${id}-hint`} className={hintText}>
          {hint}
        </p>
      )}
    </div>
  );
}

/** A list of short texts: each entry a capsule with a remove button, and a field that adds one (Enter, a comma, or leaving the field). */
function ListField({
  id,
  title,
  hint,
  note,
  items,
  onChange,
  invalid,
  placeholder,
  maxLength,
  mono,
  type,
}: {
  id: string;
  title: string;
  hint?: string;
  /** A second line under the hint: a consequence worth knowing before changing the list. */
  note?: string;
  items: string[];
  onChange: (v: string[]) => void;
  invalid?: boolean;
  placeholder?: string;
  maxLength: number;
  mono?: boolean;
  type?: "email";
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState("");
  const add = () => {
    const fresh = draft
      .split(",")
      .map((x) => x.trim())
      .filter((x) => x && !items.some((i) => i.toLowerCase() === x.toLowerCase()));
    if (fresh.length) onChange([...items, ...fresh]);
    setDraft("");
  };
  return (
    <div>
      <label htmlFor={id} className={label}>
        {title}
      </label>
      {items.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-1.5">
          {items.map((item) => (
            <li key={item} className={clsx("flex min-w-0 items-center gap-1 rounded-full bg-ink/[0.06] py-0.5 pr-1 pl-2.5 text-[13px] leading-5 text-ink", mono && "font-mono text-[12px]")}>
              <span className="truncate">{item}</span>
              <button
                type="button"
                onClick={() => onChange(items.filter((i) => i !== item))}
                aria-label={`${t("setRemove")}: ${item}`}
                title={t("setRemove")}
                className="grid size-5 shrink-0 place-items-center rounded-full text-ink-3 transition-colors hover:bg-ink/[0.1] hover:text-ink pointer-coarse:size-7"
              >
                <X className="size-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-2">
        <input
          id={id}
          type={type}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={add}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add();
            }
          }}
          placeholder={placeholder}
          maxLength={maxLength}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={invalid || undefined}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className={clsx(field, "h-8 min-w-0 flex-1 pointer-coarse:h-10", mono && "font-mono text-[13px]")}
        />
        <button type="button" onClick={add} disabled={!draft.trim()} className={clsx(quietButton, "disabled:opacity-50")}>
          {t("setAdd")}
        </button>
      </div>
      {hint && (
        <p id={`${id}-hint`} className={hintText}>
          {hint}
          {note && <span className="block">{note}</span>}
        </p>
      )}
    </div>
  );
}

/** The segmented control of the project editor's status. */
function Segmented<T extends string>({
  id,
  name,
  legend,
  options,
  value,
  onChange,
  hideLegend,
}: {
  id: string;
  name: string;
  legend: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  hideLegend?: boolean;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className={hideLegend ? "sr-only" : label}>{legend}</legend>
      <div className="grid gap-0.5 rounded-md bg-ink/[0.06] p-0.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((o, i) => (
          <label key={o.value} className="relative cursor-pointer">
            <input
              id={i === 0 ? id : undefined}
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              aria-label={o.label}
              className="peer absolute inset-0 cursor-pointer appearance-none rounded-[5px] outline-none"
            />
            <span className="pointer-events-none flex h-6 items-center justify-center rounded-[5px] px-2 text-[12px] font-medium whitespace-nowrap text-ink-2 transition-colors peer-checked:bg-segment peer-checked:text-ink peer-checked:shadow-btn peer-focus-visible:outline-solid peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-1 peer-focus-visible:outline-[color-mix(in_srgb,var(--accent)_55%,transparent)] pointer-coarse:h-9">
              {o.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Toggle({ id, title, checked, onChange }: { id: string; title: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex min-h-7 cursor-pointer items-center gap-2.5 text-[14px] leading-5 text-ink pointer-coarse:min-h-10">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className={check} />
      <span>{title}</span>
    </label>
  );
}

/** A time of day that can be switched off: a checkbox with the name, and the time beside it. */
function TimeField({
  id,
  title,
  hint,
  value,
  fallback,
  onChange,
  invalid,
}: {
  id: string;
  title: string;
  hint?: string;
  value: string | null;
  /** The time it comes back with when switched on again. */
  fallback: string;
  onChange: (v: string | null) => void;
  invalid?: boolean;
}) {
  const { t } = useI18n();
  const last = useRef(value ?? fallback);
  if (value !== null) last.current = value;
  return (
    <div>
      <div className="flex min-h-8 items-center gap-3 pointer-coarse:min-h-10">
        <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-[14px] leading-5 text-ink">
          <input id={id} type="checkbox" checked={value !== null} onChange={(e) => onChange(e.target.checked ? last.current : null)} className={check} />
          <span>{title}</span>
        </label>
        <input
          type="time"
          value={value ?? last.current}
          disabled={value === null}
          // An emptied time field is not a value: the last one stays until a whole time is typed.
          onChange={(e) => e.target.value && onChange(e.target.value)}
          aria-label={`${t("setTimeOf")} ${title}`}
          aria-invalid={invalid || undefined}
          className={clsx(field, "h-8 w-auto! shrink-0 tabular-nums pointer-coarse:h-10")}
        />
      </div>
      {hint && <p className={hintText}>{hint}</p>}
    </div>
  );
}

const primaryButton =
  "inline-flex h-7 shrink-0 items-center rounded-md bg-accent-fill px-3 text-[13px] font-semibold text-accent-ink transition hover:brightness-110 disabled:opacity-60 pointer-coarse:h-9 pointer-coarse:px-4";

type SourceMode = "auto" | "named" | "off";

/**
 * Settings, one form: every section of the config a person may change, and one Save. Only the
 * fields that differ from what was loaded are sent, so a save never writes back a value the user
 * did not touch. A refused save keeps everything typed and puts the focus on the field at fault.
 * With unsaved changes, leaving asks first: the browser's own warning on closing or reloading the
 * tab, and a question in the save bar when the sidebar, the palette or a "g" key would leave the
 * page (lib/leave-guard.ts). The browser's Back button is not held.
 */
export function SettingsForm({ view, phone }: { view: SettingsView; phone: PhoneView }) {
  const { t } = useI18n();
  const router = useRouter();
  // What the file holds (as of the load or the last save) and what the form holds now.
  const [base, setBase] = useState<SettingsValues>(view.values);
  const [form, setForm] = useState<SettingsValues>(view.values);
  const [error, setError] = useState<{ text: string; field?: SettingsField } | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  // Names about to leave the exclude list, shown for one confirmation before the save goes out.
  const [confirm, setConfirm] = useState<string[] | null>(null);
  // Where an in-app navigation was going when unsaved changes held it back; asked about in the save bar.
  const [leaving, setLeaving] = useState<string | null>(null);
  // The browser's own timezone, known only after mounting.
  const [browserZone, setBrowserZone] = useState("");
  useEffect(() => {
    try {
      setBrowserZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "");
    } catch {}
  }, []);

  const fields = Object.keys(form) as SettingsField[];
  const changed = fields.filter((f) => !same(form[f], base[f]));
  const dirty = changed.length > 0;
  const unusable = view.file.state === "bad";

  // Only while something is unsaved: after a save, or with nothing changed, nothing warns.
  const dropGuard = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!dirty) {
      setLeaving(null);
      return;
    }
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true; // older browsers ask only with this set
    };
    window.addEventListener("beforeunload", warn);
    const off = setLeaveGuard({
      path: "/settings",
      ask: (href) => {
        setConfirm(null);
        setLeaving(href);
      },
    });
    dropGuard.current = off;
    return () => {
      window.removeEventListener("beforeunload", warn);
      off();
    };
  }, [dirty]);

  const set = <F extends SettingsField>(f: F, value: SettingsValues[F]) => {
    setForm((old) => ({ ...old, [f]: value }));
    setSaved(false);
    setConfirm(null);
    setLeaving(null);
    if (error?.field === f) setError(null);
  };
  const invalid = (f: SettingsField) => error?.field === f;

  // Excluded names keep things out of the cockpit and out of commits: taking one off the list is asked about once.
  const removed = base.exclude.filter((name) => !form.exclude.some((x) => x.toLowerCase() === name.toLowerCase()));

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!dirty || pending) return;
    setLeaving(null);
    if (removed.length && !confirm) return setConfirm(removed);
    setConfirm(null);
    const patch = Object.fromEntries(changed.map((f) => [f, form[f]]));
    setError(null);
    start(async () => {
      const r = await saveSettingsForm(patch).catch(() => null);
      if (r?.ok) {
        setBase(r.values);
        setForm(r.values);
        setSaved(true);
        return;
      }
      setError({ text: t(r ? ERROR_TEXT[r.error] : "projErrSave"), field: r?.field });
      if (r?.field) document.getElementById(domId(r.field))?.focus();
    });
  };

  const zone = form.timezone.trim() || view.defaults.timezone;
  const quiet = form["notifications.quietHours"];
  const lastQuiet = useRef(quiet ?? view.defaults.quietHours);
  if (quiet) lastQuiet.current = quiet;

  const sourceRow = (key: "calendar" | "meetings" | "chat", title: string) => {
    const f = `sources.${key}` as const;
    const value: SourceValue = form[f];
    const mode: SourceMode = value === null ? "auto" : value === false ? "off" : "named";
    return (
      <div key={key} className="grid items-center gap-x-3 gap-y-1.5 sm:grid-cols-[9rem_minmax(0,1fr)]">
        <span className="text-[14px] leading-5 text-ink">{title}</span>
        <div className="flex min-w-0 flex-col gap-1.5">
          <Segmented<SourceMode>
            id={domId(f)}
            name={f}
            legend={title}
            hideLegend
            value={mode}
            onChange={(m) => set(f, m === "auto" ? null : m === "off" ? false : typeof base[f] === "string" ? (base[f] as string) : "")}
            options={[
              { value: "auto", label: t("setSourceAuto") },
              { value: "named", label: t("setSourceNamed") },
              { value: "off", label: t("setSourceOff") },
            ]}
          />
          {mode === "named" && (
            <input
              value={value as string}
              onChange={(e) => set(f, e.target.value)}
              placeholder={t("setSourcePlaceholder")}
              aria-label={`${title}: ${t("setSourceNamed")}`}
              aria-invalid={invalid(f) || undefined}
              maxLength={view.limits.sourceHint}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              className={clsx(field, "h-8 pointer-coarse:h-10")}
            />
          )}
        </div>
      </div>
    );
  };

  return (
    <form onSubmit={submit} noValidate className="mt-5 flex flex-col gap-6">
      {view.file.state !== "ok" && (
        <p role={unusable ? "alert" : "status"} className={clsx("rounded-md px-3 py-2 text-[13px] leading-[18px]", unusable ? "bg-danger-soft text-danger" : "bg-ink/[0.06] text-ink-2")}>
          {t(unusable ? "setFileBad" : "setFileMissing")}
        </p>
      )}

      <Section title={t("setYou")}>
        <TextField
          id={domId("userName")}
          title={t("setName")}
          hint={t("setNameHint")}
          value={form.userName}
          onChange={(v) => set("userName", v)}
          invalid={invalid("userName")}
          placeholder={view.defaults.userName}
          maxLength={view.limits.userName}
        />
        <ListField
          id={domId("userEmails")}
          title={t("setEmails")}
          hint={t("setEmailsHint")}
          items={form.userEmails}
          onChange={(v) => set("userEmails", v)}
          invalid={invalid("userEmails")}
          placeholder="you@example.com"
          maxLength={view.limits.listEntry}
          type="email"
        />
        <Segmented
          id={domId("language")}
          name="language"
          legend={t("setLanguage")}
          value={form.language}
          onChange={(v) => set("language", v)}
          options={view.languages.map((l) => ({ value: l, label: LANGUAGE_NAME[l] ?? l }))}
        />
        <TextField
          id={domId("timezone")}
          title={t("setTimezone")}
          hint={t("setTimezoneHint").replace("{zone}", view.defaults.timezone)}
          value={form.timezone}
          onChange={(v) => set("timezone", v)}
          invalid={invalid("timezone")}
          placeholder={view.defaults.timezone}
          maxLength={view.limits.timezone}
          mono
        >
          {browserZone && browserZone !== zone && (
            <button type="button" onClick={() => set("timezone", browserZone)} className={quietButton}>
              {t("setTimezoneUse").replace("{zone}", browserZone)}
            </button>
          )}
        </TextField>
      </Section>

      <Section title={t("setProjects")}>
        <TextField
          id={domId("projectsRoot")}
          title={t("setProjectsRoot")}
          hint={t("setProjectsRootHint")}
          value={form.projectsRoot}
          onChange={(v) => set("projectsRoot", v)}
          invalid={invalid("projectsRoot")}
          placeholder={view.defaults.projectsRoot}
          maxLength={view.limits.projectsRoot}
          mono
        />
        <ListField
          id={domId("exclude")}
          title={t("setExclude")}
          hint={t("setExcludeHint")}
          note={t("setExcludeGuardHint")}
          items={form.exclude}
          onChange={(v) => set("exclude", v)}
          invalid={invalid("exclude")}
          maxLength={view.limits.listEntry}
        />
      </Section>

      <Section title={t("setDay")}>
        <TimeField
          id={domId("closeDayFrom")}
          title={t("setCloseDayFrom")}
          hint={t("setCloseDayFromHint")}
          value={form.closeDayFrom}
          fallback={view.defaults.times.closeDayFrom}
          onChange={(v) => set("closeDayFrom", v)}
          invalid={invalid("closeDayFrom")}
        />
        {/* The working day: always on, two times (start, end) as in the quiet hours. */}
        <div>
          <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 pointer-coarse:min-h-10">
            <label htmlFor={domId("workday")} className="min-w-0 flex-1 text-[14px] leading-5 text-ink">
              {t("setWorkday")}
            </label>
            <span className="flex shrink-0 items-center gap-1.5">
              {(["start", "end"] as const).map((k) => (
                <input
                  key={k}
                  id={k === "start" ? domId("workday") : undefined}
                  type="time"
                  value={form.workday[k]}
                  // An emptied time field is not a value: the last one stays until a whole time is typed.
                  onChange={(e) => e.target.value && set("workday", { ...form.workday, [k]: e.target.value })}
                  aria-label={t(k === "start" ? "setWorkdayStart" : "setWorkdayEnd")}
                  aria-invalid={invalid("workday") || undefined}
                  className={clsx(field, "h-8 w-auto! tabular-nums pointer-coarse:h-10")}
                />
              ))}
            </span>
          </div>
          <p className={hintText}>{t("setWorkdayHint")}</p>
        </div>
      </Section>

      <Section title={t("setNotifications")} note={t("setNotifyNote")}>
        <div className="flex flex-col gap-1">
          <Toggle id={domId("notifications.enabled")} title={t("setNotifyEnabled")} checked={form["notifications.enabled"]} onChange={(v) => set("notifications.enabled", v)} />
        </div>
        {/* What and when only matter while notifications are on: off, the rest stays as it was but is disabled and dimmed. */}
        <fieldset
          disabled={!form["notifications.enabled"]}
          className={clsx("m-0 flex min-w-0 flex-col gap-4 border-0 p-0", !form["notifications.enabled"] && "opacity-50")}
        >
          <div className="flex flex-col gap-1">
            <Toggle id={domId("notifications.newTasks")} title={t("setNotifyNewTasks")} checked={form["notifications.newTasks"]} onChange={(v) => set("notifications.newTasks", v)} />
            <Toggle
              id={domId("notifications.dueChanges")}
              title={t("setNotifyDueChanges")}
              checked={form["notifications.dueChanges"]}
              onChange={(v) => set("notifications.dueChanges", v)}
            />
            <Toggle id={domId("notifications.weekends")} title={t("setNotifyWeekends")} checked={form["notifications.weekends"]} onChange={(v) => set("notifications.weekends", v)} />
          </div>
          <div className="flex flex-col gap-1">
            {(
              [
                ["notifications.morningAt", "setMorningAt"],
                ["notifications.afternoonAt", "setAfternoonAt"],
                ["notifications.syncCheckAt", "setSyncCheckAt"],
                ["notifications.weeklyReviewAt", "setWeeklyReviewAt"],
                ["notifications.closeDayAt", "setCloseDayAt"],
              ] as const
            ).map(([f, key]) => (
              <TimeField key={f} id={domId(f)} title={t(key)} value={form[f]} fallback={view.defaults.times[f]} onChange={(v) => set(f, v)} invalid={invalid(f)} />
            ))}
            <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 pointer-coarse:min-h-10">
              <label htmlFor={domId("notifications.quietHours")} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-[14px] leading-5 text-ink">
                <input
                  id={domId("notifications.quietHours")}
                  type="checkbox"
                  checked={quiet !== null}
                  onChange={(e) => set("notifications.quietHours", e.target.checked ? lastQuiet.current : null)}
                  className={check}
                />
                <span>{t("setQuietHours")}</span>
              </label>
              <span className="flex shrink-0 items-center gap-1.5">
                {([0, 1] as const).map((i) => (
                  <input
                    key={i}
                    type="time"
                    value={(quiet ?? lastQuiet.current)[i]}
                    disabled={quiet === null}
                    onChange={(e) => {
                      if (!e.target.value || !quiet) return;
                      set("notifications.quietHours", i === 0 ? [e.target.value, quiet[1]] : [quiet[0], e.target.value]);
                    }}
                    aria-label={t(i === 0 ? "setQuietFrom" : "setQuietTo")}
                    aria-invalid={invalid("notifications.quietHours") || undefined}
                    className={clsx(field, "h-8 w-auto! tabular-nums pointer-coarse:h-10")}
                  />
                ))}
              </span>
            </div>
          </div>
        </fieldset>
      </Section>

      <Section title={t("setSources")} note={t("setSourcesHint")}>
        <div className="flex flex-col gap-3">
          {sourceRow("calendar", t("setSourceCalendar"))}
          {sourceRow("meetings", t("setSourceMeetings"))}
          {sourceRow("chat", t("setSourceChat"))}
        </div>
        <ListField
          id={domId("syncTools")}
          title={t("setSyncTools")}
          hint={t("setSyncToolsHint")}
          note={t("setSyncToolsWarn")}
          items={form.syncTools}
          onChange={(v) => set("syncTools", v)}
          invalid={invalid("syncTools")}
          placeholder="mcp__<server>__<tool>"
          maxLength={view.limits.listEntry}
          mono
        />
      </Section>

      <Section title={t("setAgent")}>
        <TextField
          id={domId("agent.command")}
          title={t("setAgentCommand")}
          hint={t("setAgentCommandHint")}
          value={form["agent.command"]}
          onChange={(v) => set("agent.command", v)}
          invalid={invalid("agent.command")}
          placeholder={view.defaults.agentCommand}
          maxLength={view.limits["agent.command"]}
          mono
        />
        <TextField
          id={domId("agent.name")}
          title={t("setAgentName")}
          value={form["agent.name"]}
          onChange={(v) => set("agent.name", v)}
          invalid={invalid("agent.name")}
          placeholder={view.defaults.agentName}
          maxLength={view.limits["agent.name"]}
        />
      </Section>

      <Section title={t("setMaintenance")}>
        <div>
          <label htmlFor={domId("backups")} className={label}>
            {t("setBackups")}
          </label>
          <input
            id={domId("backups")}
            type="number"
            inputMode="numeric"
            min={0}
            max={view.limits.backupsMax}
            step={1}
            value={Number.isNaN(form.backups) ? "" : form.backups}
            onChange={(e) => set("backups", e.target.value === "" ? NaN : Number(e.target.value))}
            aria-invalid={invalid("backups") || undefined}
            aria-describedby={`${domId("backups")}-hint`}
            className={clsx(field, "h-8 w-24 tabular-nums pointer-coarse:h-10")}
          />
          <p id={`${domId("backups")}-hint`} className={hintText}>
            {t("setBackupsHint")}
          </p>
        </div>
        <Toggle id={domId("updateCheck")} title={t("setUpdateCheck")} checked={form.updateCheck} onChange={(v) => set("updateCheck", v)} />
      </Section>

      <Section title={t("setPhone")} note={t("setPhoneNote")}>
        <PhoneAccess initial={phone} />
      </Section>

      <Section title={t("setExport")} note={t("setExportHint")}>
        <ExportLinks />
      </Section>

      <Section title={t("setFile")}>
        <p className="font-mono text-[13px] leading-5 break-all text-ink-2">{view.file.path}</p>
        <div>
          <dl className="flex flex-col gap-1 text-[13px] leading-5">
            {(
              [
                ["setAllowedHosts", view.readOnly.allowedHosts],
                ["setGuardBlock", view.readOnly.guardBlock],
                ["setGuardAllow", view.readOnly.guardAllow],
              ] as const
            ).map(([key, count]) => (
              <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-3">
                <dt className="text-ink">{t(key)}</dt>
                <dd className="text-ink-3 tabular-nums">{t("setEntries").replace("{n}", String(count))}</dd>
              </div>
            ))}
          </dl>
          <p className={hintText}>{t("setFileHint")}</p>
        </div>
      </Section>

      {/*
        The form's last row. With something to say (unsaved changes, a question, "Saved", an error) it
        floats on glass and stays in view while the form scrolls, on a phone just above the tab bar;
        with nothing to say it is only the Save button at the end of the form.
      */}
      <footer
        className={clsx(
          "flex flex-wrap items-center justify-end gap-x-3 gap-y-2",
          (dirty || saved || error || confirm) && "glass sticky bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+60px)] z-10 rounded-xl px-4 py-2.5 lg:bottom-4",
        )}
      >
        <p role="alert" className={clsx("min-w-0 flex-1 text-[13px] leading-[18px]", confirm || leaving ? "text-ink" : "text-danger")}>
          {leaving ? t("setLeaveConfirm") : confirm ? t("setExcludeConfirm").replace("{names}", confirm.join(", ")) : error?.text}
        </p>
        <p role="status" className="shrink-0 text-[13px] leading-[18px] text-ink-3">
          {!error && !confirm && !leaving && (dirty ? t("setUnsaved") : saved ? t("setSaved") : "")}
        </p>
        {leaving ? (
          // The question a held navigation asks. "Stay" takes the focus, so Enter loses nothing;
          // Save comes back with it.
          <>
            <button type="button" autoFocus onClick={() => setLeaving(null)} className={quietButton}>
              {t("setLeaveStay")}
            </button>
            <button
              type="button"
              onClick={() => {
                // Off now: the effect's cleanup would take the guard off only after this push.
                dropGuard.current?.();
                router.push(leaving);
              }}
              className={primaryButton}
            >
              {t("setLeaveYes")}
            </button>
          </>
        ) : (
          <>
            {confirm && (
              <button type="button" onClick={() => setConfirm(null)} className={quietButton}>
                {t("projCancel")}
              </button>
            )}
            <button type="submit" disabled={!dirty || pending || unusable} className={primaryButton}>
              {confirm ? t("setExcludeConfirmYes") : t("projSave")}
            </button>
          </>
        )}
      </footer>
    </form>
  );
}
