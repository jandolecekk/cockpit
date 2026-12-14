"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { saveSettingsForm, type SaveSettingsResult } from "@/app/settings-actions";
import type { Key } from "@/lib/i18n";
import type { PhoneView } from "@/lib/phone-view";
import { sectionById, type SettingsSectionId } from "@/lib/settings-sections";
import type { SettingsField, SettingsValues, SettingsView, SourceValue } from "@/lib/settings";
import { ExportLinks } from "../ExportLinks";
import { useI18n } from "../I18n";
import { PhoneAccess } from "../PhoneAccess";
import { quietButton } from "../styles";
import { Group, ListInput, Row, Segmented, Switch, TextInput, TimeInput, fieldClass } from "./parts";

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
const domId = (f: SettingsField) => `set-${f.replace(/\./g, "-")}`;

/** How long a time field waits for the next keystroke before it saves. */
const TYPING_MS = 700;

type SaveState = "idle" | "saving" | "saved" | "error";

/**
 * Every change is saved at once (app/settings-actions.ts), as in macOS: switches and choices when
 * they change, a time a moment after the last keystroke, a text when it is left or on Enter. Only
 * the changed key is sent, so a save never writes back a value the user did not touch. A refused
 * value stays in its field with the reason under it, and nothing else is affected.
 */
function useAutoSave(initial: SettingsValues) {
  const { t } = useI18n();
  const [saved, setSaved] = useState(initial);
  const [form, setForm] = useState(initial);
  const [state, setState] = useState<SaveState>("idle");
  const [errors, setErrors] = useState<Partial<Record<SettingsField, string>>>({});
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const formRef = useRef(form);
  formRef.current = form;
  const pending = useRef<Partial<SettingsValues>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const patch = pending.current;
    pending.current = {};
    const fields = Object.keys(patch) as SettingsField[];
    if (!fields.length) return;
    setState("saving");
    const r = await saveSettingsForm(patch).catch(() => null);
    if (r?.ok) {
      setSaved(r.values);
      // What the file now holds (trimmed, without repeats), but only for the fields this save sent:
      // a field typed into meanwhile keeps what is being typed.
      setForm((f) => {
        const next = { ...f };
        for (const k of fields) if (!(k in pending.current)) (next as Record<string, unknown>)[k] = r.values[k];
        return next;
      });
      setErrors((e) => {
        const next = { ...e };
        for (const k of fields) delete next[k];
        return next;
      });
      setState("saved");
      return;
    }
    const field = r && "field" in r && r.field ? r.field : fields[0];
    setErrors((e) => ({ ...e, [field]: t(r ? ERROR_TEXT[r.error] : "projErrSave") }));
    setState("error");
  };

  // Leaving the page (another category, another page) saves what is still waiting.
  useEffect(
    () => () => {
      void flush();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // "Saved" shows for a moment, then the header is quiet again.
  useEffect(() => {
    if (state !== "saved") return;
    const id = setTimeout(() => setState("idle"), 1800);
    return () => clearTimeout(id);
  }, [state]);

  /** Set a value and save it (after `delay` ms: a time being typed). */
  const save = <F extends SettingsField>(f: F, value: SettingsValues[F], delay = 0) => {
    setForm((old) => ({ ...old, [f]: value }));
    if (same(value, savedRef.current[f]) && !(f in pending.current)) return;
    (pending.current as Record<string, unknown>)[f] = value;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), delay);
  };
  /** Change a text without saving it yet (it saves on commit). */
  const edit = <F extends SettingsField>(f: F, value: SettingsValues[F]) => {
    setForm((old) => ({ ...old, [f]: value }));
    setErrors((e) => (e[f] ? { ...e, [f]: undefined } : e));
  };
  const commit = (f: SettingsField) => {
    const value = formRef.current[f];
    if (same(value, savedRef.current[f])) return;
    save(f, value);
  };
  const revert = (f: SettingsField) => edit(f, savedRef.current[f]);

  return { saved, form, state, errors, save, edit, commit, revert };
}

type SourceMode = "auto" | "named" | "off";

/** One category of Settings: its groups of rows, each change saved at once. */
export function SettingsPane({ section, view, phone }: { section: SettingsSectionId; view: SettingsView; phone: PhoneView }) {
  const { t } = useI18n();
  const { saved, form, state, errors, save, edit, commit, revert } = useAutoSave(view.values);
  const unusable = view.file.state === "bad";
  const title = t(sectionById(section)?.title ?? "settings");

  // The browser's own timezone, known only after mounting.
  const [browserZone, setBrowserZone] = useState("");
  useEffect(() => {
    try {
      setBrowserZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "");
    } catch {}
  }, []);

  // The time a switched-off time comes back with: the last one it had, else the default.
  const lastTimes = useRef<Record<string, string>>({});
  const timeOf = (f: keyof typeof view.defaults.times) => {
    const v = form[f];
    if (v !== null) lastTimes.current[f] = v;
    return lastTimes.current[f] ?? view.defaults.times[f];
  };
  const quiet = form["notifications.quietHours"];
  const lastQuiet = useRef(quiet ?? view.defaults.quietHours);
  if (quiet) lastQuiet.current = quiet;

  // Names about to leave the exclude list, asked about once before the save goes out.
  const [excludeAsk, setExcludeAsk] = useState<{ next: string[]; removed: string[] } | null>(null);

  const timeRow = (f: keyof typeof view.defaults.times, key: Key, hint?: Key, disabled?: boolean) => {
    const on = form[f] !== null;
    return (
      <Row key={f} label={t(key)} htmlFor={domId(f)} hint={hint ? t(hint) : undefined} error={errors[f]}>
        <TimeInput
          value={timeOf(f)}
          disabled={!on || disabled}
          onChange={(v) => save(f, v, TYPING_MS)}
          label={`${t("setTimeOf")} ${t(key)}`}
          invalid={!!errors[f]}
        />
        <Switch id={domId(f)} checked={on} disabled={disabled} onChange={(v) => save(f, v ? timeOf(f) : null)} />
      </Row>
    );
  };

  const sourceRow = (key: "calendar" | "meetings" | "chat", label: Key) => {
    const f = `sources.${key}` as const;
    const value: SourceValue = form[f];
    const mode: SourceMode = value === null ? "auto" : value === false ? "off" : "named";
    return (
      <Row
        key={key}
        label={t(label)}
        error={errors[f]}
        below={
          mode === "named" && (
            <TextInput
              value={value as string}
              onChange={(v) => edit(f, v)}
              onCommit={() => commit(f)}
              onRevert={() => revert(f)}
              placeholder={t("setSourcePlaceholder")}
              aria-label={`${t(label)}: ${t("setSourceNamed")}`}
              invalid={!!errors[f]}
              maxLength={view.limits.sourceHint}
              autoFocus={typeof saved[f] !== "string"}
              className="w-full"
            />
          )
        }
      >
        <Segmented<SourceMode>
          id={domId(f)}
          name={f}
          legend={t(label)}
          value={mode}
          onChange={(m) => (m === "named" ? edit(f, typeof saved[f] === "string" ? (saved[f] as string) : "") : save(f, m === "auto" ? null : false))}
          options={[
            { value: "auto", label: t("setSourceAuto") },
            { value: "named", label: t("setSourceNamed") },
            { value: "off", label: t("setSourceOff") },
          ]}
        />
      </Row>
    );
  };

  const notifyOff = !form["notifications.enabled"];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-baseline justify-between gap-3 md:mt-1">
        <h2 className="text-[22px] leading-7 font-bold tracking-[-0.01em] text-ink">{title}</h2>
        <p role="status" className={clsx("shrink-0 text-[12px] text-ink-3 transition-opacity", state === "idle" && "opacity-0", state === "error" && "text-danger")}>
          {state === "saving" ? t("setSaving") : state === "saved" ? t("setSaved") : state === "error" ? t("setNotSaved") : ""}
        </p>
      </header>

      {view.file.state !== "ok" && (
        <p role={unusable ? "alert" : "status"} className={clsx("rounded-lg px-3 py-2 text-[13px] leading-[18px]", unusable ? "bg-danger-soft text-danger" : "bg-ink/[0.06] text-ink-2")}>
          {t(unusable ? "setFileBad" : "setFileMissing")}
        </p>
      )}

      <fieldset disabled={unusable} className="m-0 flex min-w-0 flex-col gap-6 border-0 p-0">
        {section === "general" && (
          <>
            <Group title={t("setYou")}>
              <Row label={t("setName")} htmlFor={domId("userName")} hint={t("setNameHint")} error={errors.userName}>
                <TextInput
                  id={domId("userName")}
                  value={form.userName}
                  onChange={(v) => edit("userName", v)}
                  onCommit={() => commit("userName")}
                  onRevert={() => revert("userName")}
                  placeholder={view.defaults.userName}
                  maxLength={view.limits.userName}
                  invalid={!!errors.userName}
                  className="w-44"
                />
              </Row>
              <Row
                label={t("setEmails")}
                hint={t("setEmailsHint")}
                error={errors.userEmails}
                below={
                  <ListInput
                    id={domId("userEmails")}
                    label={t("setEmails")}
                    items={form.userEmails}
                    onChange={(v) => save("userEmails", v)}
                    placeholder="you@example.com"
                    maxLength={view.limits.listEntry}
                    type="email"
                    invalid={!!errors.userEmails}
                  />
                }
              />
            </Group>
            <Group title={t("setLangTime")}>
              <Row label={t("setLanguage")} htmlFor={domId("language")}>
                <Segmented
                  id={domId("language")}
                  name="language"
                  legend={t("setLanguage")}
                  value={form.language}
                  onChange={(v) => save("language", v)}
                  options={view.languages.map((l) => ({ value: l, label: LANGUAGE_NAME[l] ?? l }))}
                />
              </Row>
              <Row
                label={t("setTimezone")}
                htmlFor={domId("timezone")}
                hint={t("setTimezoneHint").replace("{zone}", view.defaults.timezone)}
                error={errors.timezone}
                below={
                  browserZone &&
                  browserZone !== (form.timezone.trim() || view.defaults.timezone) && (
                    <button type="button" onClick={() => save("timezone", browserZone)} className={quietButton}>
                      {t("setTimezoneUse").replace("{zone}", browserZone)}
                    </button>
                  )
                }
              >
                <TextInput
                  id={domId("timezone")}
                  value={form.timezone}
                  onChange={(v) => edit("timezone", v)}
                  onCommit={() => commit("timezone")}
                  onRevert={() => revert("timezone")}
                  placeholder={view.defaults.timezone}
                  maxLength={view.limits.timezone}
                  invalid={!!errors.timezone}
                  mono
                  className="w-44"
                />
              </Row>
            </Group>
          </>
        )}

        {section === "projects" && (
          <Group footer={t("setExcludeGuardHint")}>
            <Row
              label={t("setProjectsRoot")}
              htmlFor={domId("projectsRoot")}
              hint={t("setProjectsRootHint")}
              error={errors.projectsRoot}
              below={
                <TextInput
                  id={domId("projectsRoot")}
                  value={form.projectsRoot}
                  onChange={(v) => edit("projectsRoot", v)}
                  onCommit={() => commit("projectsRoot")}
                  onRevert={() => revert("projectsRoot")}
                  placeholder={view.defaults.projectsRoot}
                  maxLength={view.limits.projectsRoot}
                  invalid={!!errors.projectsRoot}
                  mono
                  className="w-full"
                />
              }
            />
            <Row
              label={t("setExclude")}
              hint={t("setExcludeHint")}
              error={errors.exclude}
              below={
                <div className="flex flex-col gap-2">
                  <ListInput
                    id={domId("exclude")}
                    label={t("setExclude")}
                    items={excludeAsk ? excludeAsk.next : form.exclude}
                    onChange={(next) => {
                      const removed = saved.exclude.filter((n) => !next.some((x) => x.toLowerCase() === n.toLowerCase()));
                      if (removed.length) setExcludeAsk({ next, removed });
                      else {
                        setExcludeAsk(null);
                        save("exclude", next);
                      }
                    }}
                    maxLength={view.limits.listEntry}
                    invalid={!!errors.exclude}
                  />
                  {excludeAsk && (
                    <div role="alert" className="flex flex-col gap-2 rounded-lg bg-warn-soft px-3 py-2 text-[12px] leading-[17px] text-ink sm:flex-row sm:items-center">
                      <p className="min-w-0 flex-1">{t("setExcludeConfirm").replace("{names}", excludeAsk.removed.join(", "))}</p>
                      <div className="flex shrink-0 gap-2">
                        <button type="button" autoFocus onClick={() => setExcludeAsk(null)} className={quietButton}>
                          {t("setExcludeKeep")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            save("exclude", excludeAsk.next);
                            setExcludeAsk(null);
                          }}
                          className={clsx(quietButton, "text-danger")}
                        >
                          {t("setExcludeConfirmYes")}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              }
            />
          </Group>
        )}

        {section === "day" && (
          <Group>
            {timeRow("closeDayFrom", "setCloseDayFrom", "setCloseDayFromHint")}
            <Row label={t("setWorkday")} htmlFor={domId("workday")} hint={t("setWorkdayHint")} error={errors.workday}>
              {(["start", "end"] as const).map((k, i) => (
                <span key={k} className="flex items-center gap-2">
                  {i === 1 && <span className="text-ink-3">–</span>}
                  <TimeInput
                    id={k === "start" ? domId("workday") : undefined}
                    value={form.workday[k]}
                    onChange={(v) => save("workday", { ...form.workday, [k]: v }, TYPING_MS)}
                    label={t(k === "start" ? "setWorkdayStart" : "setWorkdayEnd")}
                    invalid={!!errors.workday}
                  />
                </span>
              ))}
            </Row>
          </Group>
        )}

        {section === "notifications" && (
          <>
            <Group footer={t("setNotifyNote")}>
              <Row label={t("setNotifyEnabled")} htmlFor={domId("notifications.enabled")}>
                <Switch id={domId("notifications.enabled")} checked={!notifyOff} onChange={(v) => save("notifications.enabled", v)} />
              </Row>
            </Group>
            <Group title={t("setNotifyWhat")} dim={notifyOff}>
              {(
                [
                  ["notifications.newTasks", "setNotifyNewTasks"],
                  ["notifications.dueChanges", "setNotifyDueChanges"],
                  ["notifications.weekends", "setNotifyWeekends"],
                ] as const
              ).map(([f, key]) => (
                <Row key={f} label={t(key)} htmlFor={domId(f)}>
                  <Switch id={domId(f)} checked={form[f]} disabled={notifyOff} onChange={(v) => save(f, v)} />
                </Row>
              ))}
            </Group>
            <Group title={t("setNotifyWhen")} dim={notifyOff}>
              {timeRow("notifications.morningAt", "setMorningAt", undefined, notifyOff)}
              {timeRow("notifications.afternoonAt", "setAfternoonAt", undefined, notifyOff)}
              {timeRow("notifications.syncCheckAt", "setSyncCheckAt", undefined, notifyOff)}
              {timeRow("notifications.weeklyReviewAt", "setWeeklyReviewAt", undefined, notifyOff)}
              {timeRow("notifications.closeDayAt", "setCloseDayAt", undefined, notifyOff)}
              <Row label={t("setQuietHours")} htmlFor={domId("notifications.quietHours")} error={errors["notifications.quietHours"]}>
                {([0, 1] as const).map((i) => (
                  <span key={i} className="flex items-center gap-2">
                    {i === 1 && <span className="text-ink-3">–</span>}
                    <TimeInput
                      value={(quiet ?? lastQuiet.current)[i]}
                      disabled={!quiet || notifyOff}
                      onChange={(v) => quiet && save("notifications.quietHours", i === 0 ? [v, quiet[1]] : [quiet[0], v], TYPING_MS)}
                      label={t(i === 0 ? "setQuietFrom" : "setQuietTo")}
                      invalid={!!errors["notifications.quietHours"]}
                    />
                  </span>
                ))}
                <Switch
                  id={domId("notifications.quietHours")}
                  checked={!!quiet}
                  disabled={notifyOff}
                  onChange={(v) => save("notifications.quietHours", v ? lastQuiet.current : null)}
                />
              </Row>
            </Group>
          </>
        )}

        {section === "sync" && (
          <>
            <Group title={t("setSources")} footer={t("setSourcesHint")}>
              {sourceRow("calendar", "setSourceCalendar")}
              {sourceRow("meetings", "setSourceMeetings")}
              {sourceRow("chat", "setSourceChat")}
            </Group>
            <Group
              title={t("setSourceTools")}
              footer={
                <>
                  {t("setSyncToolsHint")} <span className="block">{t("setSyncToolsWarn")}</span>
                </>
              }
            >
              <Row
                label={t("setSyncTools")}
                error={errors.syncTools}
                below={
                  <ListInput
                    id={domId("syncTools")}
                    label={t("setSyncTools")}
                    items={form.syncTools}
                    onChange={(v) => save("syncTools", v)}
                    placeholder="mcp__<server>__<tool>"
                    maxLength={view.limits.listEntry}
                    invalid={!!errors.syncTools}
                    mono
                  />
                }
              />
            </Group>
          </>
        )}

        {section === "agent" && (
          <Group footer={t("setAgentCommandHint")}>
            <Row
              label={t("setAgentCommand")}
              htmlFor={domId("agent.command")}
              error={errors["agent.command"]}
              below={
                <TextInput
                  id={domId("agent.command")}
                  value={form["agent.command"]}
                  onChange={(v) => edit("agent.command", v)}
                  onCommit={() => commit("agent.command")}
                  onRevert={() => revert("agent.command")}
                  placeholder={view.defaults.agentCommand}
                  maxLength={view.limits["agent.command"]}
                  invalid={!!errors["agent.command"]}
                  mono
                  className="w-full"
                />
              }
            />
            <Row label={t("setAgentName")} htmlFor={domId("agent.name")} error={errors["agent.name"]}>
              <TextInput
                id={domId("agent.name")}
                value={form["agent.name"]}
                onChange={(v) => edit("agent.name", v)}
                onCommit={() => commit("agent.name")}
                onRevert={() => revert("agent.name")}
                placeholder={view.defaults.agentName}
                maxLength={view.limits["agent.name"]}
                invalid={!!errors["agent.name"]}
                className="w-44"
              />
            </Row>
          </Group>
        )}

        {section === "phone" && <PhoneAccess initial={phone} />}

        {section === "data" && (
          <>
            <Group title={t("setMaintenance")}>
              <Row label={t("setBackups")} htmlFor={domId("backups")} hint={t("setBackupsHint")} error={errors.backups}>
                <input
                  id={domId("backups")}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={view.limits.backupsMax}
                  step={1}
                  value={Number.isNaN(form.backups) ? "" : form.backups}
                  onChange={(e) => edit("backups", e.target.value === "" ? NaN : Number(e.target.value))}
                  onBlur={() => commit("backups")}
                  onKeyDown={(e) => e.key === "Enter" && commit("backups")}
                  aria-invalid={!!errors.backups || undefined}
                  className={clsx(fieldClass, "h-7 w-20 text-right tabular-nums pointer-coarse:h-9")}
                />
              </Row>
              <Row label={t("setUpdateCheck")} htmlFor={domId("updateCheck")}>
                <Switch id={domId("updateCheck")} checked={form.updateCheck} onChange={(v) => save("updateCheck", v)} />
              </Row>
            </Group>
            <Group title={t("setExport")} footer={t("setExportHint")}>
              <div className="px-3 py-2.5">
                <ExportLinks />
              </div>
            </Group>
            <Group title={t("setFile")} footer={t("setFileHint")}>
              <Row label={<span className="font-mono text-[12px] break-all text-ink-2">{view.file.path}</span>} />
              {(
                [
                  ["setAllowedHosts", view.readOnly.allowedHosts],
                  ["setGuardBlock", view.readOnly.guardBlock],
                  ["setGuardAllow", view.readOnly.guardAllow],
                ] as const
              ).map(([key, count]) => (
                <Row key={key} label={t(key)}>
                  <span className="text-[12px] text-ink-3 tabular-nums">{t("setEntries").replace("{n}", String(count))}</span>
                </Row>
              ))}
            </Group>
          </>
        )}
      </fieldset>
    </div>
  );
}
