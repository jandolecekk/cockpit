"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { Pencil } from "lucide-react";
import { mergeEntity, saveEntity } from "@/app/entity-actions";
import { ENTITY_KINDS, ENTITY_LIMITS, matchesQuery, type EntityKindName } from "@/lib/entity-edit";
import type { Key } from "@/lib/i18n";
import { useI18n } from "./I18n";
import { quietButton } from "./styles";
import { pluralForm } from "@/lib/ui-format";

const label = "mb-1 block text-[13px] font-medium text-ink-2";
const field =
  "w-full rounded-md bg-ink/[0.06] px-2.5 text-[14px] text-ink placeholder:text-ink-3 transition-colors hover:bg-ink/[0.08] focus:bg-ink/[0.08]";
const KIND_LABEL: Record<EntityKindName, Key> = { person: "person", topic: "topic" };
/** Merge targets listed at once; typing narrows the rest. */
const TARGETS_SHOWN = 6;

export type EditableEntity = { id: number; kind: EntityKindName; name: string; notes: string | null };
export type MergeTarget = { id: number; name: string; aliases: string | null; items: number };

/**
 * "Edit" on a person's or topic's page: a modal sheet (as the project editor) with the name, the
 * description and the kind, and under them "Merge into…" for a duplicate: pick the entry to keep,
 * confirm what moves, and land on that entry's page. `targets` = the other entries of the same kind.
 */
export function EntityEditor({ entity, mentions, targets }: { entity: EditableEntity; mentions: number; targets: MergeTarget[] }) {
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
        {open && <EditForm entity={entity} mentions={mentions} targets={targets} titleId={titleId} onDone={() => setOpen(false)} />}
      </dialog>
    </>
  );
}

function EditForm({
  entity,
  mentions,
  targets,
  titleId,
  onDone,
}: {
  entity: EditableEntity;
  mentions: number;
  targets: MergeTarget[];
  titleId: string;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const id = useId();
  const [kind, setKind] = useState<EntityKindName>(entity.kind);
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const [pending, start] = useTransition();
  const [q, setQ] = useState("");
  const [target, setTarget] = useState<MergeTarget | null>(null);
  const search = useRef<HTMLInputElement>(null);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const name = String(fd.get("name") ?? "").trim();
    const notes = String(fd.get("notes") ?? "").trim();
    // Only what changed is sent, so an untouched field never overwrites what a sync wrote meanwhile.
    const patch: Record<string, string> = {};
    if (name !== entity.name) patch.name = name;
    if (notes !== (entity.notes ?? "").trim()) patch.notes = notes;
    if (kind !== entity.kind) patch.kind = kind;
    if (!Object.keys(patch).length) return onDone();
    setError(null);
    start(async () => {
      const r = await saveEntity(entity.id, patch).catch(() => null);
      if (r?.ok) return onDone();
      const text =
        r?.error === "nameRequired"
          ? t("entErrName")
          : r?.error === "tooLong"
            ? t("projErrTooLong")
            : r?.error === "nameTaken"
              ? t("entErrTaken").replace("{name}", r.other || "")
              : t("projErrSave");
      setError({ text, field: r?.field });
    });
  };
  const invalid = (k: string) => (error?.field === k ? true : undefined);

  const matches = targets.filter((x) => matchesQuery(q, `${x.name} ${x.aliases || ""}`));
  const listed = matches.slice(0, TARGETS_SHOWN);
  const merge = () => {
    if (!target) return;
    setError(null);
    start(async () => {
      const r = await mergeEntity(entity.id, target.id).catch(() => null);
      if (!r?.ok) return setError({ text: t("projErrSave") });
      onDone();
      router.replace(`/people/${r.id}`);
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col">
      <h2 id={titleId} className="px-5 pt-4 text-[17px] leading-[22px] font-semibold tracking-[-0.01em]">
        {t(entity.kind === "person" ? "entEditPerson" : "entEditTopic")}
      </h2>

      <div className="flex flex-col gap-4 px-5 pt-3 pb-4">
        <div>
          <label htmlFor={`${id}name`} className={label}>
            {t("entName")}
          </label>
          <input
            id={`${id}name`}
            name="name"
            defaultValue={entity.name}
            required
            maxLength={ENTITY_LIMITS.name}
            autoComplete="off"
            aria-invalid={invalid("name")}
            className={clsx(field, "h-8 pointer-coarse:h-10")}
          />
        </div>

        <div>
          <label htmlFor={`${id}notes`} className={label}>
            {t("projSummary")}
          </label>
          <textarea
            id={`${id}notes`}
            name="notes"
            defaultValue={entity.notes || ""}
            rows={2}
            maxLength={ENTITY_LIMITS.notes}
            aria-invalid={invalid("notes")}
            className={clsx(field, "block resize-y py-1.5 leading-5")}
          />
        </div>

        <fieldset>
          <legend className={label}>{t("entKind")}</legend>
          <div className="grid w-fit grid-cols-2 gap-0.5 rounded-md bg-ink/[0.06] p-0.5">
            {ENTITY_KINDS.map((k) => (
              <label key={k} className="relative cursor-pointer">
                <input
                  type="radio"
                  name="kind"
                  value={k}
                  checked={kind === k}
                  onChange={() => setKind(k)}
                  aria-label={t(KIND_LABEL[k])}
                  aria-invalid={invalid("kind")}
                  className="peer absolute inset-0 cursor-pointer appearance-none rounded-[5px] outline-none"
                />
                <span className="pointer-events-none flex h-6 items-center justify-center rounded-[5px] px-4 text-[12px] font-medium whitespace-nowrap text-ink-2 transition-colors peer-checked:bg-segment peer-checked:text-ink peer-checked:shadow-btn peer-focus-visible:outline-solid peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-1 peer-focus-visible:outline-[color-mix(in_srgb,var(--accent)_55%,transparent)] pointer-coarse:h-9">
                  {t(KIND_LABEL[k])}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {/* Merging is its own step with its own confirmation; Save does not touch it. */}
        <div className="border-t border-line pt-3">
          {target ? (
            <div role="group" aria-label={t("entMerge")}>
              <p className="text-[13px] leading-[18px] text-ink">
                {t("entMergeConfirm").replaceAll("{from}", entity.name).replaceAll("{into}", target.name).replace("{n}", String(mentions))}
              </p>
              <div className="mt-2 flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={pending}
                  onKeyDown={(e) => e.repeat && e.preventDefault()}
                  onClick={merge}
                  className={clsx(quietButton, "[&]:text-danger disabled:opacity-60")}
                >
                  {t("entMergeDo")}
                </button>
                <button
                  type="button"
                  autoFocus
                  disabled={pending}
                  onClick={() => {
                    setTarget(null);
                    requestAnimationFrame(() => search.current?.focus());
                  }}
                  className={quietButton}
                >
                  {t("cancel")}
                </button>
              </div>
            </div>
          ) : (
            <>
              <label htmlFor={`${id}merge`} className={label}>
                {t("entMerge")}
              </label>
              {targets.length === 0 ? (
                <p className="text-[12px] leading-[18px] text-ink-3">{t("entMergeNoOne")}</p>
              ) : (
                <>
                  <input
                    ref={search}
                    id={`${id}merge`}
                    type="text"
                    inputMode="search"
                    autoComplete="off"
                    spellCheck={false}
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    // Enter here must not save the form; it picks the only match, if there is one.
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      if (matches.length === 1) setTarget(matches[0]);
                    }}
                    placeholder={t("entMergeSearch")}
                    aria-describedby={`${id}mergehint`}
                    className={clsx(field, "h-8 pointer-coarse:h-10")}
                  />
                  <p id={`${id}mergehint`} className="mt-1 text-[12px] leading-[18px] text-ink-3">
                    {t("entMergeHint")}
                  </p>
                  {q.trim() && (
                    <ul aria-label={t("entMerge")} className="mt-1.5 flex flex-col">
                      {listed.map((x) => (
                        <li key={x.id}>
                          <button
                            type="button"
                            onClick={() => setTarget(x)}
                            className="-mx-2 flex min-h-8 w-[calc(100%+1rem)] items-baseline gap-3 rounded-md px-2 py-1 text-left text-[14px] leading-5 text-ink transition-colors hover:bg-ink/[0.06] pointer-coarse:min-h-10 pointer-coarse:items-center"
                          >
                            <span className="min-w-0 flex-1 truncate">{x.name}</span>
                            <span className="shrink-0 text-[12px] text-ink-3 tabular-nums">
                              {pluralForm(t("mentionCount"), x.items)}
                            </span>
                          </button>
                        </li>
                      ))}
                      {matches.length === 0 && <li className="py-1 text-[13px] text-ink-3">{t("noResults")}</li>}
                      {matches.length > listed.length && (
                        <li className="py-1 text-[12px] text-ink-3">{t("entMergeMore").replace("{n}", String(matches.length - listed.length))}</li>
                      )}
                    </ul>
                  )}
                </>
              )}
            </>
          )}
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
