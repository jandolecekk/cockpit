"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { Activity } from "lucide-react";
import type { CalEvent } from "@/lib/db";
import type { MeetingPrep, PrepTask } from "@/lib/meeting-prep";
import type { FromLastTime } from "@/lib/meeting-carry";
import { eventWindow, toMin } from "@/lib/events";
import { dateIn, shortDate } from "@/lib/ui-format";
import { useI18n } from "./I18n";
import { EntityChip } from "./EntityBits";
import { SourceActions } from "./SourceBits";
import { TaskOpen } from "./TaskOpen";
import { KIND_ICON, SectionTitle } from "./ui";

/** The Today card shows a meeting that starts within this many minutes, or is running. */
const SOON_MIN = 120;

export { toMin };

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

function TaskLine({ task, today, locale, who, quiet }: { task: PrepTask; today: string; locale: string; who?: boolean; quiet?: boolean }) {
  const late = !quiet && !!task.due && task.due < today;
  return (
    <li>
      <TaskOpen
        id={task.id}
        className="-mx-1.5 flex cursor-pointer items-baseline gap-2 rounded-md px-1.5 py-1 text-[13px] leading-[18px] transition-colors hover:bg-panel-3/60 pointer-coarse:py-2"
      >
        <span className={clsx("min-w-0 flex-1", quiet ? "text-ink-3" : "text-ink")}>
          {task.title}
          {who && task.waiting_on && <span className="text-[12px] text-ink-3"> · {task.waiting_on}</span>}
        </span>
        {task.due && !quiet && (
          <span className={clsx("shrink-0 text-[12px] tabular-nums", late ? "text-danger" : "text-ink-3")}>{shortDate(task.due, locale)}</span>
        )}
      </TaskOpen>
    </li>
  );
}

const sub = "text-[12px] leading-4 text-ink-3";

/**
 * "From the last meeting": the previous occurrence's notes (title, date, link) and the tasks that
 * came out of them: what I still owe, what the others owe, and, folded, what was done since.
 * Every line is a task or the notes themselves; nothing is summarised.
 */
function CarryOver({ carry, className }: { carry: FromLastTime; className?: string }) {
  const { t, locale, today } = useI18n();
  const more = (n: number) => (n > 0 ? <p className="pb-1 text-[12px] text-ink-3">{t("prepAndMore").replace("{n}", String(n))}</p> : null);
  const { previous: prev, counts } = carry;
  return (
    <div className={clsx("min-w-0", className)}>
      <h4 className={label}>{t("prepCarry")}</h4>
      <p className="flex items-baseline gap-2 text-[13px] leading-[18px]">
        <span className="min-w-0 flex-1 text-ink-2">{prev.title}</span>
        <span className="shrink-0 text-[12px] text-ink-3 tabular-nums">{shortDate(prev.date, locale)}</span>
      </p>
      <SourceActions url={prev.url} labels={{ open: t("openSource"), resume: t("resume"), copied: t("copied") }} className="pt-0.5" />
      {carry.youOwe.length > 0 && (
        <>
          <p className={clsx(sub, "pt-1.5")}>{t("prepYouOwe")}</p>
          <ul className="flex flex-col pb-1">
            {carry.youOwe.map((x) => (
              <TaskLine key={x.id} task={x} today={today} locale={locale} />
            ))}
          </ul>
          {more(counts.youOwe - carry.youOwe.length)}
        </>
      )}
      {carry.theyOwe.length > 0 && (
        <>
          <p className={clsx(sub, "pt-1.5")}>{t("prepTheyOwe")}</p>
          <ul className="flex flex-col pb-1">
            {carry.theyOwe.map((x) => (
              <TaskLine key={x.id} task={x} today={today} locale={locale} who />
            ))}
          </ul>
          {more(counts.theyOwe - carry.theyOwe.length)}
        </>
      )}
      {carry.doneSince.length > 0 && (
        <details className="pt-1.5">
          <summary className={clsx(sub, "cursor-pointer rounded select-none pointer-coarse:py-2")}>
            {t("prepDoneSince")} · <span className="tabular-nums">{counts.doneSince}</span>
          </summary>
          <ul className="flex flex-col">
            {carry.doneSince.map((x) => (
              <TaskLine key={x.id} task={x} today={today} locale={locale} quiet />
            ))}
          </ul>
          {more(counts.doneSince - carry.doneSince.length)}
        </details>
      )}
    </div>
  );
}

/**
 * The prep itself: "From the last meeting" (the previous occurrence and its tasks), "Last time"
 * (the latest items with these people, each with its date and source) and "Open with them" (my
 * tasks, and what I wait on). A part with nothing in it is not
 * shown; with nothing at all the component renders nothing.
 */
export function PrepBody({ prep, stacked }: { prep: MeetingPrep; stacked?: boolean }) {
  const { t, locale, today, timezone } = useI18n();
  // Tasks listed under "From the last meeting" are not repeated under "Open with them". Without
  // tasks, the previous notes get their own line only when "Last time" does not already list them.
  const carry = prep.fromLastTime;
  const withTasks = !!carry && carry.counts.youOwe + carry.counts.theyOwe + carry.counts.doneSince > 0;
  const showCarry = !!carry && (withTasks || !prep.lastTime.some((c) => c.id === carry.previous.id));
  const carried = new Set(carry ? [...carry.youOwe, ...carry.theyOwe].map((x) => x.id) : []);
  const mine = prep.mine.filter((x) => !carried.has(x.id));
  const waiting = prep.waiting.filter((x) => !carried.has(x.id));
  const open = mine.length + waiting.length > 0;
  if (!prep.lastTime.length && !open && !showCarry) return null;
  return (
    <div className={clsx("grid gap-x-8 gap-y-3", !stacked && prep.lastTime.length > 0 && open && "sm:grid-cols-2")}>
      {showCarry && <CarryOver carry={carry} className="col-span-full" />}
      {prep.lastTime.length > 0 && (
        <div className="min-w-0">
          <h4 className={label}>{t("prepLastTime")}</h4>
          <ul className="flex flex-col gap-1.5">
            {prep.lastTime.map((c) => {
              const Icon = KIND_ICON[c.kind] || Activity;
              return (
                <li key={c.id} className="flex gap-2 text-[13px] leading-[18px]">
                  <Icon className="mt-0.5 size-3.5 shrink-0 text-ink-3" aria-label={c.kind} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 text-ink">{c.title}</span>
                      <span className="shrink-0 text-[12px] text-ink-3 tabular-nums">{shortDate(dateIn(c.ts, timezone), locale)}</span>
                    </p>
                    {c.excerpt && <p className="line-clamp-2 text-[12px] leading-4 text-ink-3">{c.excerpt}</p>}
                    <SourceActions
                      url={c.url}
                      resume={c.resume}
                      labels={{ open: t("openSource"), resume: t("resume"), copied: t("copied") }}
                      className="pt-0.5"
                    />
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
          {mine.length > 0 && (
            <>
              <p className="text-[12px] leading-4 text-ink-3">{t("prepMine")}</p>
              <ul className="flex flex-col pb-1">
                {mine.map((x) => (
                  <TaskLine key={x.id} task={x} today={today} locale={locale} />
                ))}
              </ul>
              {prep.more.mine > 0 && <p className="pb-1 text-[12px] text-ink-3">+ {prep.more.mine}</p>}
            </>
          )}
          {waiting.length > 0 && (
            <>
              <p className="text-[12px] leading-4 text-ink-3">{t("prepWaiting")}</p>
              <ul className="flex flex-col">
                {waiting.map((x) => (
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
      const w = eventWindow(e);
      return w && preps[e.id] ? { e, s: w.start, end: w.end } : null;
    })
    .filter((x): x is { e: CalEvent; s: number; end: number } => !!x)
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
