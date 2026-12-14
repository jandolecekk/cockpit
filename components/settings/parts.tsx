"use client";

import { useId, useRef, useState } from "react";
import clsx from "clsx";
import { X } from "lucide-react";
import { useI18n } from "../I18n";
import { quietButton } from "../styles";

// The building blocks of the Settings page, after the grouped lists of macOS System Settings:
// a group is a rounded box of rows, a row has its name on the left and its control on the
// right, and a short footnote under the group explains it.

export const fieldClass =
  "rounded-md bg-ink/[0.06] px-2.5 text-[13px] text-ink placeholder:text-ink-3 transition-colors hover:bg-ink/[0.08] focus:bg-ink/[0.08] disabled:opacity-50";
export const footClass = "px-3 text-[12px] leading-[17px] text-ink-3";

/** A rounded box of rows, with an optional small title above and a footnote below. */
export function Group({ title, footer, children, dim }: { title?: string; footer?: React.ReactNode; children: React.ReactNode; dim?: boolean }) {
  const id = useId();
  return (
    <section aria-labelledby={title ? id : undefined} className="flex flex-col gap-1.5">
      {title && (
        <h3 id={id} className="px-3 text-[12px] font-medium text-ink-2">
          {title}
        </h3>
      )}
      <div className={clsx("divide-y divide-line rounded-xl bg-ink/[0.04] transition-opacity", dim && "opacity-50")}>{children}</div>
      {footer && <div className={footClass}>{footer}</div>}
    </section>
  );
}

/** One row: the name (and a hint under it) on the left, the control on the right; `below` takes the whole width under them. */
export function Row({
  label,
  htmlFor,
  hint,
  children,
  below,
  error,
}: {
  label: React.ReactNode;
  htmlFor?: string;
  hint?: React.ReactNode;
  children?: React.ReactNode;
  below?: React.ReactNode;
  error?: string | null;
}) {
  return (
    <div className="px-3 py-2">
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 pointer-coarse:min-h-9">
        <div className="min-w-0 flex-1 basis-28">
          {htmlFor ? (
            <label htmlFor={htmlFor} className="text-[13px] leading-[18px] text-ink">
              {label}
            </label>
          ) : (
            <span className="text-[13px] leading-[18px] text-ink">{label}</span>
          )}
          {hint && <p className="text-[12px] leading-[17px] text-ink-3">{hint}</p>}
        </div>
        {children && <div className="flex max-w-full min-w-0 shrink-0 items-center gap-2">{children}</div>}
      </div>
      {below && <div className="mt-2">{below}</div>}
      {error && (
        <p role="alert" className="mt-1 text-[12px] leading-[17px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** An on/off switch (role="switch"), the size of a macOS one, an iOS one on touch screens. */
export function Switch({
  id,
  checked,
  onChange,
  label,
  disabled,
}: {
  id?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  /** The accessible name when no <label> points at it. */
  label?: string;
  disabled?: boolean;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx(
        "relative inline-flex h-[18px] w-8 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-default disabled:opacity-50 pointer-coarse:h-[31px] pointer-coarse:w-[51px]",
        checked ? "bg-accent-fill" : "bg-ink/[0.16]",
      )}
    >
      <span
        aria-hidden
        className={clsx(
          "absolute top-[2px] left-[2px] size-[14px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.25)] transition-transform pointer-coarse:size-[27px]",
          checked ? "translate-x-[14px] pointer-coarse:translate-x-[20px]" : "translate-x-0",
        )}
      />
    </button>
  );
}

/** A time of day (HH:MM). Reports a change only for a whole time: an emptied field keeps the last value. */
export function TimeInput({
  value,
  onChange,
  label,
  disabled,
  invalid,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
}) {
  return (
    <input
      id={id}
      type="time"
      value={value}
      disabled={disabled}
      onChange={(e) => e.target.value && onChange(e.target.value)}
      aria-label={label}
      aria-invalid={invalid || undefined}
      className={clsx(fieldClass, "h-7 w-auto tabular-nums pointer-coarse:h-9")}
    />
  );
}

/** The segmented control of the project editor's status, as radio buttons. */
export function Segmented<T extends string>({
  id,
  name,
  legend,
  options,
  value,
  onChange,
}: {
  id?: string;
  name: string;
  legend: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{legend}</legend>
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
            <span className="pointer-events-none flex h-6 items-center justify-center rounded-[5px] px-2.5 text-[12px] font-medium whitespace-nowrap text-ink-2 transition-colors peer-checked:bg-segment peer-checked:text-ink peer-checked:shadow-btn peer-focus-visible:outline-solid peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-1 peer-focus-visible:outline-[color-mix(in_srgb,var(--accent)_55%,transparent)] pointer-coarse:h-8">
              {o.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * A text field that saves when it is left or on Enter (`onCommit`), not on every key. Escape puts
 * back what was saved.
 */
export function TextInput({
  value,
  onChange,
  onCommit,
  onRevert,
  mono,
  invalid,
  className,
  ...input
}: {
  value: string;
  onChange: (v: string) => void;
  onCommit: () => void;
  onRevert?: () => void;
  mono?: boolean;
  invalid?: boolean;
  className?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "className">) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onCommit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onCommit();
        } else if (e.key === "Escape" && onRevert) {
          e.preventDefault();
          onRevert();
        }
      }}
      autoComplete="off"
      aria-invalid={invalid || undefined}
      className={clsx(fieldClass, "h-7 min-w-0 pointer-coarse:h-9", mono && "font-mono text-[12px]", className)}
      {...(mono ? { autoCapitalize: "off", spellCheck: false } : {})}
      {...input}
    />
  );
}

/**
 * A list of short texts: each entry a capsule with a remove button, and a field that adds one
 * (Enter, a comma, leaving the field or Add). Every change is reported at once.
 */
export function ListInput({
  id,
  items,
  onChange,
  placeholder,
  maxLength,
  mono,
  type,
  invalid,
  label,
}: {
  id?: string;
  items: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  maxLength: number;
  mono?: boolean;
  type?: "email";
  invalid?: boolean;
  label: string;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const add = () => {
    const fresh = draft
      .split(",")
      .map((x) => x.trim())
      .filter((x, i, all) => x && all.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i && !items.some((it) => it.toLowerCase() === x.toLowerCase()));
    setDraft("");
    if (fresh.length) onChange([...items, ...fresh]);
  };
  return (
    <div className="flex flex-col gap-2">
      {items.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {items.map((item) => (
            <li
              key={item}
              className={clsx("flex min-w-0 items-center gap-1 rounded-full bg-ink/[0.07] py-0.5 pr-1 pl-2.5 text-[12px] leading-5 text-ink", mono && "font-mono text-[11.5px]")}
            >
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
          ref={input}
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
          aria-label={label}
          aria-invalid={invalid || undefined}
          className={clsx(fieldClass, "h-7 min-w-0 flex-1 pointer-coarse:h-9", mono && "font-mono text-[12px]")}
        />
        <button type="button" onClick={add} disabled={!draft.trim()} className={clsx(quietButton, "disabled:opacity-50")}>
          {t("setAdd")}
        </button>
      </div>
    </div>
  );
}
