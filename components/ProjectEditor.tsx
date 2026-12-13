"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import clsx from "clsx";
import { useRouter } from "next/navigation";
import { Check, Pencil, Plus } from "lucide-react";
import { newProject, saveProject } from "@/app/project-actions";
import { PROJECT_LIMITS, PROJECT_STATUSES, PROJECT_STATUS_LABEL, changedProjectFields, isProjectStatus, type ProjectStatus } from "@/lib/project-edit";
import { isProjectColor, paletteColor, type ProjectColorName } from "@/lib/ui-format";
import type { Key } from "@/lib/i18n";
import { useI18n } from "./I18n";
import { quietButton } from "./styles";

const COLOR_LABEL: Record<ProjectColorName, Key> = {
  blue: "colorBlue",
  red: "colorRed",
  green: "colorGreen",
  yellow: "colorYellow",
  purple: "colorPurple",
  teal: "colorTeal",
  orange: "colorOrange",
  pink: "colorPink",
  sky: "colorSky",
  indigo: "colorIndigo",
};

/** The palette in wheel order (red → pink), which reads better in a row than the order colours are handed out in. */
const SWATCHES: ProjectColorName[] = ["red", "orange", "yellow", "green", "teal", "sky", "blue", "indigo", "purple", "pink"];

const label = "mb-1 block text-[13px] font-medium text-ink-2";
const field =
  "w-full rounded-md bg-ink/[0.06] px-2.5 text-[14px] text-ink placeholder:text-ink-3 transition-colors hover:bg-ink/[0.08] focus:bg-ink/[0.08]";

export type EditableProject = {
  slug: string;
  name: string;
  status: string;
  color: string | null;
  summary: string | null;
  left_off: string | null;
  next_step: string | null;
};

/** The palette as a radio group of ten swatches, with a line that says which projects already have the picked colour. */
function ColorField({ color, onChange, sharedWith, hint }: { color: ProjectColorName | null; onChange: (c: ProjectColorName) => void; sharedWith: string[]; hint?: string }) {
  const { t } = useI18n();
  return (
    <fieldset>
      <legend className={label}>{t("projColor")}</legend>
      {/* One row of ten; two rows of five where the sheet is narrow. */}
      <div className="grid w-fit grid-cols-5 gap-2 pointer-coarse:gap-1.5 sm:grid-cols-10">
        {SWATCHES.map((c) => (
          <label key={c} title={t(COLOR_LABEL[c])} className="relative grid size-7 cursor-pointer place-items-center pointer-coarse:size-10">
            <input
              type="radio"
              name="color"
              value={c}
              checked={color === c}
              onChange={() => onChange(c)}
              aria-label={t(COLOR_LABEL[c])}
              className="peer absolute inset-0 cursor-pointer appearance-none rounded-full outline-none"
            />
            <span
              aria-hidden
              className="pointer-events-none grid size-6 place-items-center rounded-full ring-ink ring-offset-2 ring-offset-[var(--glass-solid)] transition-shadow peer-checked:ring-2 peer-focus-visible:outline-solid peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-[5px] peer-focus-visible:outline-[color-mix(in_srgb,var(--accent)_55%,transparent)] pointer-coarse:size-8"
              style={{ background: paletteColor(c) }}
            >
              {color === c && <Check className="size-3.5 text-bg pointer-coarse:size-4" strokeWidth={3} />}
            </span>
          </label>
        ))}
      </div>
      <p aria-live="polite" className="mt-1.5 min-h-[18px] text-[12px] leading-[18px] text-ink-3">
        {sharedWith.length > 0 ? `${t("projColorTaken")} ${sharedWith.join(", ")}.` : hint}
      </p>
    </fieldset>
  );
}

/**
 * "Edit" on the project page: a modal sheet with the project's name, description, colour,
 * status, where the user left off and the next step. `others` = the other projects that are not
 * archived, to say when a colour is already theirs.
 */
export function ProjectEditor({ project, others }: { project: EditableProject; others: { name: string; color: string | null }[] }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={quietButton}>
        <Pencil className="size-3.5 text-ink-2" aria-hidden />
        {t("projEdit")}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => setOpen(false)}
        // A click on the backdrop lands on the dialog element itself.
        onClick={(e) => e.target === e.currentTarget && setOpen(false)}
        className="glass m-auto max-h-[calc(100dvh-1.5rem)] w-[min(520px,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl p-0 text-ink backdrop:bg-[var(--scrim)]"
      >
        {/* Mounted per opening, so Cancel leaves no half-typed values behind. */}
        {open && <EditForm project={project} others={others} titleId={titleId} onDone={() => setOpen(false)} />}
      </dialog>
    </>
  );
}

function EditForm({
  project,
  others,
  titleId,
  onDone,
}: {
  project: EditableProject;
  others: { name: string; color: string | null }[];
  titleId: string;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [color, setColor] = useState<ProjectColorName | null>(isProjectColor(project.color) ? project.color : null);
  // A status this form does not know stays unselected, and unsent unless the user picks one.
  const [status, setStatus] = useState<ProjectStatus | null>(isProjectStatus(project.status) ? project.status : null);
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const [pending, start] = useTransition();
  const sharedWith = color ? others.filter((o) => o.color === color).map((o) => o.name) : [];

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const text = (k: string) => String(fd.get(k) ?? "");
    // Only what changed is sent: see changedProjectFields.
    const patch = changedProjectFields(project, {
      name: text("name"),
      summary: text("summary"),
      left_off: text("left_off"),
      next_step: text("next_step"),
      status,
      color,
    });
    if (!Object.keys(patch).length) return onDone();
    setError(null);
    start(async () => {
      const r = await saveProject(project.slug, patch).catch(() => null);
      if (r?.ok) return onDone();
      const key: Key = r?.error === "nameRequired" ? "projErrName" : r?.error === "tooLong" ? "projErrTooLong" : "projErrSave";
      setError({ text: t(key), field: r?.field });
    });
  };
  const invalid = (k: string) => (error?.field === k ? true : undefined);

  return (
    <form onSubmit={submit} className="flex flex-col">
      <h2 id={titleId} className="px-5 pt-4 text-[17px] leading-[22px] font-semibold tracking-[-0.01em]">{t("projEditTitle")}</h2>

      <div className="flex flex-col gap-4 px-5 pt-3 pb-4">
        <div>
          <label htmlFor={`${id}name`} className={label}>
            {t("projName")}
          </label>
          <input
            id={`${id}name`}
            name="name"
            defaultValue={project.name}
            required
            maxLength={PROJECT_LIMITS.name}
            autoComplete="off"
            aria-invalid={invalid("name")}
            className={clsx(field, "h-8 pointer-coarse:h-10")}
          />
        </div>

        <div>
          <label htmlFor={`${id}summary`} className={label}>
            {t("projSummary")}
          </label>
          <input
            id={`${id}summary`}
            name="summary"
            defaultValue={project.summary || ""}
            maxLength={PROJECT_LIMITS.summary}
            autoComplete="off"
            aria-invalid={invalid("summary")}
            className={clsx(field, "h-8 pointer-coarse:h-10")}
          />
        </div>

        <ColorField color={color} onChange={setColor} sharedWith={sharedWith} />

        <fieldset className="-mt-2">
          <legend className={label}>{t("projStatus")}</legend>
          {/* A macOS segmented control; two rows on a phone, where four Czech labels do not fit one. */}
          <div className="grid grid-cols-2 gap-0.5 rounded-md bg-ink/[0.06] p-0.5 sm:grid-cols-4">
            {PROJECT_STATUSES.map((s) => (
              <label key={s} className="relative cursor-pointer">
                <input
                  type="radio"
                  name="status"
                  value={s}
                  checked={status === s}
                  onChange={() => setStatus(s)}
                  aria-label={t(PROJECT_STATUS_LABEL[s])}
                  className="peer absolute inset-0 cursor-pointer appearance-none rounded-[5px] outline-none"
                />
                <span className="pointer-events-none flex h-6 items-center justify-center rounded-[5px] px-2 text-[12px] font-medium whitespace-nowrap text-ink-2 transition-colors peer-checked:bg-segment peer-checked:text-ink peer-checked:shadow-btn peer-focus-visible:outline-solid peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-1 peer-focus-visible:outline-[color-mix(in_srgb,var(--accent)_55%,transparent)] pointer-coarse:h-9">
                  {t(PROJECT_STATUS_LABEL[s])}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor={`${id}left`} className={label}>
            {t("leftOff")}
          </label>
          <textarea
            id={`${id}left`}
            name="left_off"
            defaultValue={project.left_off || ""}
            rows={4}
            maxLength={PROJECT_LIMITS.left_off}
            aria-describedby={`${id}lefthint`}
            aria-invalid={invalid("left_off")}
            className={clsx(field, "block resize-y py-1.5 leading-5")}
          />
          <p id={`${id}lefthint`} className="mt-1 text-[12px] leading-[18px] text-ink-3">
            {t("projLeftOffHint")}
          </p>
        </div>

        <div>
          <label htmlFor={`${id}next`} className={label}>
            {t("nextStep")}
          </label>
          <input
            id={`${id}next`}
            name="next_step"
            defaultValue={project.next_step || ""}
            maxLength={PROJECT_LIMITS.next_step}
            autoComplete="off"
            aria-invalid={invalid("next_step")}
            className={clsx(field, "h-8 pointer-coarse:h-10")}
          />
        </div>
      </div>

      <footer className="flex items-center gap-2 border-t border-line px-5 py-3">
        <p role="alert" className="min-w-0 flex-1 text-[13px] leading-[18px] text-danger">
          {error?.text}
        </p>
        <button type="button" onClick={onDone} className={quietButton}>
          {t("projCancel")}
        </button>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-7 items-center rounded-md bg-accent-fill px-3 text-[13px] font-semibold text-accent-ink transition hover:brightness-110 disabled:opacity-60 pointer-coarse:h-9 pointer-coarse:px-4"
        >
          {t("projSave")}
        </button>
      </footer>
    </form>
  );
}

/**
 * "New project" on the Projects page: the same sheet with what a project needs to exist (name,
 * description, colour, an optional folder). The slug is derived on the server; afterwards the new
 * project's page opens. `others` = the projects that are not archived, for the colour line.
 */
export function NewProject({ others }: { others: { name: string; color: string | null }[] }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={quietButton}>
        <Plus className="size-3.5 text-ink-2" aria-hidden />
        {t("projNew")}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === e.currentTarget && setOpen(false)}
        className="glass m-auto max-h-[calc(100dvh-1.5rem)] w-[min(520px,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl p-0 text-ink backdrop:bg-[var(--scrim)]"
      >
        {open && <CreateForm others={others} titleId={titleId} onDone={() => setOpen(false)} />}
      </dialog>
    </>
  );
}

function CreateForm({ others, titleId, onDone }: { others: { name: string; color: string | null }[]; titleId: string; onDone: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const id = useId();
  // No colour picked: the server hands out the first free one.
  const [color, setColor] = useState<ProjectColorName | null>(null);
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const [pending, start] = useTransition();
  const sharedWith = color ? others.filter((o) => o.color === color).map((o) => o.name) : [];

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const text = (k: string) => String(fd.get(k) ?? "");
    setError(null);
    start(async () => {
      const r = await newProject({ name: text("name"), summary: text("summary"), folder: text("folder"), ...(color ? { color } : {}) }).catch(() => null);
      if (r?.ok) {
        onDone();
        return router.push(`/projects/${encodeURIComponent(r.slug)}`);
      }
      const key: Key =
        r?.error === "nameRequired"
          ? "projErrName"
          : r?.error === "nameChars"
            ? "projErrNameChars"
            : r?.error === "tooLong"
              ? "projErrTooLong"
              : r?.error === "nameTaken"
                ? "projErrTaken"
                : r?.error === "excluded"
                  ? "projErrExcluded"
                  : r?.error === "badFolder"
                    ? "projErrFolder"
                    : "projErrSave";
      setError({ text: t(key).replace("{name}", (r && !r.ok && r.other) || ""), field: r?.field });
    });
  };
  const invalid = (k: string) => (error?.field === k ? true : undefined);

  return (
    <form onSubmit={submit} className="flex flex-col">
      <h2 id={titleId} className="px-5 pt-4 text-[17px] leading-[22px] font-semibold tracking-[-0.01em]">{t("projNew")}</h2>

      <div className="flex flex-col gap-4 px-5 pt-3 pb-4">
        <div>
          <label htmlFor={`${id}name`} className={label}>
            {t("projName")}
          </label>
          <input
            id={`${id}name`}
            name="name"
            required
            autoFocus
            maxLength={PROJECT_LIMITS.name}
            autoComplete="off"
            aria-invalid={invalid("name")}
            className={clsx(field, "h-8 pointer-coarse:h-10")}
          />
        </div>

        <div>
          <label htmlFor={`${id}summary`} className={label}>
            {t("projSummary")}
          </label>
          <input
            id={`${id}summary`}
            name="summary"
            maxLength={PROJECT_LIMITS.summary}
            autoComplete="off"
            aria-invalid={invalid("summary")}
            className={clsx(field, "h-8 pointer-coarse:h-10")}
          />
        </div>

        <ColorField color={color} onChange={setColor} sharedWith={sharedWith} hint={color ? undefined : t("projColorAuto")} />

        <div className="-mt-2">
          <label htmlFor={`${id}folder`} className={label}>
            {t("projFolder")}
          </label>
          <input
            id={`${id}folder`}
            name="folder"
            maxLength={300}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="~/projects/website"
            aria-describedby={`${id}folderhint`}
            aria-invalid={invalid("folder")}
            className={clsx(field, "h-8 font-mono text-[13px] pointer-coarse:h-10")}
          />
          <p id={`${id}folderhint`} className="mt-1 text-[12px] leading-[18px] text-ink-3">
            {t("projFolderHint")}
          </p>
        </div>
      </div>

      <footer className="flex items-center gap-2 border-t border-line px-5 py-3">
        <p role="alert" className="min-w-0 flex-1 text-[13px] leading-[18px] text-danger">
          {error?.text}
        </p>
        <button type="button" onClick={onDone} className={quietButton}>
          {t("projCancel")}
        </button>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-7 items-center rounded-md bg-accent-fill px-3 text-[13px] font-semibold text-accent-ink transition hover:brightness-110 disabled:opacity-60 pointer-coarse:h-9 pointer-coarse:px-4"
        >
          {t("projCreate")}
        </button>
      </footer>
    </form>
  );
}
