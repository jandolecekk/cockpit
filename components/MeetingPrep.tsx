"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { Activity, ExternalLink } from "lucide-react";
import type { CalEvent } from "@/lib/db";
import type { MeetingPrep, PrepTask } from "@/lib/meeting-prep";
import { httpUrl } from "@/lib/links";
import { dateIn, shortDate } from "@/lib/ui-format";
import { useI18n } from "./I18n";
import { EntityChip } from "./EntityBits";
import { TaskOpen } from "./TaskOpen";
import { KIND_ICON, SectionTitle } from "./ui";

/** The Today card shows a meeting that starts within this many minutes, or is running. */
const SOON_MIN = 120;

export const toMin = (hhmm: string | null) => {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(":").map(Number);
  return Number.isFinite(h) ? h * 60 + (m || 0) : null;
};

export function nowMinutes(timezone: string) {
  const s = new Date().toLocaleTimeString("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hour12: false });
  return toMin(s)!;
}

const label = "pb-1 text-[12px] leading-4 font-semibold text-ink-3";

/** Who the meeting is with: known people as links to their page, the others as plain names. */
export function PrepPeople({ prep, className }: { prep: MeetingPrep; className?: string }) {
  return (
    <div className={clsx("flex flex-wrap items-center gap-1.5", className)}>
      {prep.people.map((p) => (
        <EntityChip key={p.id} id={p.id} kind="person" name={p.name} />
      ))}
      {prep.unmatched.length > 0 && <span className="text-[12px] text-ink-3">{prep.unmatched.join(", ")}</span>}
    </div>
  );
}

function TaskLine({ task, today, locale }: { task: PrepTask; today: string; locale: string }) {
  const late = !!task.due && task.due < today;
  return (
    <li>
      <TaskOpen
        id={task.id}
        className="-mx-1.5 flex cursor-pointer items-baseline gap-2 rounded-md px-1.5 py-1 text-[13px] leading-[18px] transition-colors hover:bg-panel-3/60 pointer-coarse:py-2"
      >
        <span className="min-w-0 flex-1 text-ink">{task.title}</span>
        {task.due && (
          <span className={clsx("shrink-0 text-[12px] tabular-nums", late ? "text-danger" : "text-ink-3")}>{shortDate(task.due, locale)}</span>
        )}
      </TaskOpen>
    </li>
  );
}

/**
 * The prep itself: "Last time" (the latest items with these people, each with its date and
 * source) and "Open with them" (my tasks, and what I wait on). A part with nothing in it is not
 * shown; with nothing at all the component renders nothing.
 */
export function PrepBody({ prep, stacked }: { prep: MeetingPrep; stacked?: boolean }) {
  const { t, locale, today, timezone } = useI18n();
  const open = prep.mine.length + prep.waiting.length > 0;
  if (!prep.lastTime.length && !open) return null;
  return (
    <div className={clsx("grid gap-x-8 gap-y-3", !stacked && prep.lastTime.length > 0 && open && "sm:grid-cols-2")}>
      {prep.lastTime.length > 0 && (
        <div className="min-w-0">
          <h4 className={label}>{t("prepLastTime")}</h4>
          <ul className="flex flex-col gap-1.5">
            {prep.lastTime.map((c) => {
              const Icon = KIND_ICON[c.kind] || Activity;
              const url = httpUrl(c.source_ref);
              return (
                <li key={c.id} className="flex gap-2 text-[13px] leading-[18px]">
                  <Icon className="mt-0.5 size-3.5 shrink-0 text-ink-3" aria-label={c.kind} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 text-ink">{c.title}</span>
                      <span className="shrink-0 text-[12px] text-ink-3 tabular-nums">{shortDate(dateIn(c.ts, timezone), locale)}</span>
                    </p>
                    {c.excerpt && <p className="line-clamp-2 text-[12px] leading-4 text-ink-3">{c.excerpt}</p>}
                    {url && (
                      <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] text-accent hover:underline">
                        {t("source")} <ExternalLink className="size-3" aria-hidden />
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {open && (
        <div className="min-w-0">
          <h4 className={label}>{t("prepOpen")}</h4>
          {prep.mine.length > 0 && (
            <>
              <p className="text-[12px] leading-4 text-ink-3">{t("prepMine")}</p>
              <ul className="flex flex-col pb-1">
                {prep.mine.map((x) => (
                  <TaskLine key={x.id} task={x} today={today} locale={locale} />
                ))}
              </ul>
              {prep.more.mine > 0 && <p className="pb-1 text-[12px] text-ink-3">+ {prep.more.mine}</p>}
            </>
          )}
          {prep.waiting.length > 0 && (
            <>
              <p className="text-[12px] leading-4 text-ink-3">{t("prepWaiting")}</p>
              <ul className="flex flex-col">
                {prep.waiting.map((x) => (
                  <TaskLine key={x.id} task={x} today={today} locale={locale} />
                ))}
              </ul>
              {prep.more.waiting > 0 && <p className="text-[12px] text-ink-3">+ {prep.more.waiting}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Today: the meeting that is running or starts within two hours, with its prep. Shown only when
 * the cockpit knows someone in it; the minute is kept on the client so the card comes and goes on time.
 */
export function NextMeeting({
  events,
  preps,
  now: serverNow,
  timezone,
  className,
}: {
  events: CalEvent[];
  preps: Record<number, MeetingPrep>;
  now: number;
  timezone: string;
  className?: string;
}) {
  const { t } = useI18n();
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const tick = () => setNow(nowMinutes(timezone));
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [timezone]);

  const next = events
    .map((e) => {
      const s = toMin(e.start);
      return s === null ? null : { e, s, end: Math.max(toMin(e.end) ?? s + 30, s + 15) };
    })
    .filter((x): x is { e: CalEvent; s: number; end: number } => !!x && !!preps[x.e.id])
    .filter((x) => x.end > now && x.s - now <= SOON_MIN)
    .sort((a, b) => a.s - b.s)[0];
  if (!next) return null;
  const prep = preps[next.e.id];
  const wait = next.s - now;
  return (
    <section className={clsx("min-w-0", className)} aria-labelledby="next-meeting-title">
      <header className="flex min-h-8 flex-wrap items-baseline gap-x-2 pb-1">
        <SectionTitle className="whitespace-nowrap">
          <span id="next-meeting-title">{t("nextMeeting")}</span>
        </SectionTitle>
        <span className={clsx("ml-auto text-[12px] whitespace-nowrap", wait <= 0 ? "font-semibold text-now" : "text-ink-3")}>
          {wait <= 0 ? t("now") : `${t("startsIn")} ${wait >= 60 ? `${Math.floor(wait / 60)} h ${wait % 60 ? `${wait % 60} min` : ""}`.trim() : `${wait} min`}`}
        </span>
      </header>
      <div className="flex flex-col gap-3 rounded-panel bg-panel-2 px-3 py-3 sm:px-4">
        <div>
          <p className="text-[14px] leading-5 text-ink">
            <span className="clock mr-2 text-[12px] text-ink-3">{next.e.start}</span>
            <span className="font-semibold">{next.e.title}</span>
          </p>
          <PrepPeople prep={prep} className="pt-2" />
        </div>
        <PrepBody prep={prep} stacked />
      </div>
    </section>
  );
}
