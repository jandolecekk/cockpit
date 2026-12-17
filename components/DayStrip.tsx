"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import type { CalEvent } from "@/lib/db";
import type { MeetingPrep } from "@/lib/meeting-prep";
import { attendeeLine } from "@/lib/events";
import { useI18n } from "./I18n";
import { nowMinutes, PrepBody, PrepPeople, toMin } from "./MeetingPrep";

const fmt = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Width a meeting's block needs for its label: padding and gap (28px), the start time (32px) and the title at 12px medium (up to 7px a character). */
const labelWidth = (title: string) => 28 + 32 + Math.ceil(title.length * 7);

/**
 * Today's meetings on a time ruler, like a flight strip: the elapsed part of the day is hatched,
 * a red line marks now, as in Calendar. The signature element of the design (docs/design.md).
 * A picked meeting shows its details under the strip, with its prep (lib/meeting-prep.ts) when
 * the cockpit knows someone in it.
 */
export function DayStrip({
  events,
  now: serverNow,
  timezone,
  preps = {},
}: {
  events: CalEvent[];
  now: number;
  timezone: string;
  preps?: Record<number, MeetingPrep>;
}) {
  const { t } = useI18n();
  const [now, setNow] = useState(serverNow);
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  // The meeting whose details show under the strip (click, tap or Enter): a cut title can be read in full.
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const tick = () => setNow(nowMinutes(timezone));
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [timezone]);

  const timed = events
    .map((e) => {
      const s = toMin(e.start);
      if (s === null) return null;
      const end = Math.max(toMin(e.end) ?? s + 30, s + 15);
      return { e, s, end };
    })
    .filter((x): x is { e: CalEvent; s: number; end: number } => !!x);

  const from = Math.min(8 * 60, ...timed.map((x) => Math.floor(x.s / 60) * 60));
  const to = Math.max(19 * 60, ...timed.map((x) => Math.ceil(x.end / 60) * 60));
  const span = to - from;
  const pct = (m: number) => `${((Math.min(Math.max(m, from), to) - from) / span) * 100}%`;

  // Each meeting reserves the room its own label needs (time + title, 90–240px, at most 60% of the
  // strip), so a short meeting stays readable and a short title does not push others to a new lane.
  // Greedy lanes keep overlapping labels apart.
  const pxPerMin = Math.max(width, 1) / span;
  const lanes: number[] = [];
  const placed = timed.map((x) => {
    const labelPx = Math.min(Math.max(labelWidth(x.e.title), 90), 240, width * 0.6);
    const reserve = Math.max(x.end, x.s + labelPx / pxPerMin);
    let lane = lanes.findIndex((endOfLane) => endOfLane <= x.s);
    if (lane === -1) lane = lanes.push(0) - 1;
    lanes[lane] = reserve;
    // A block cut short by the end of the day drops its time (the ruler shows it) to keep the title.
    const roomPx = (Math.min(reserve, to) - x.s) * pxPerMin;
    return { ...x, lane, reserve, showTime: roomPx + 0.5 >= Math.min(labelWidth(x.e.title), 200) };
  });
  const laneCount = Math.max(lanes.length, 1);
  const hours = Array.from({ length: span / 60 + 1 }, (_, i) => from + i * 60);
  const nowIn = now >= from && now <= to;
  // The now badge (~40px wide, centred on the needle) hides an hour label it would cover.
  const underBadge = (h: number) => nowIn && Math.abs(h - now) < 36 / pxPerMin;
  const picked = placed.find((x) => x.e.id === open);
  const pickedPrep = picked ? preps[picked.e.id] : undefined;

  return (
    <section aria-label={t("dayPlan")} className="relative overflow-hidden rounded-panel bg-panel-2">
      <div ref={ref} className="relative mx-3 sm:mx-4" style={{ height: 26 + laneCount * 32 + 8 }}>
        {/* the part of the day already gone, a shade darker */}
        {now > from && <div aria-hidden className="flown absolute inset-y-0 -left-4" style={{ width: `calc(${pct(now)} + 1rem)` }} />}

        {/* hour ruler */}
        {hours.map((h, i) => (
          <div key={h} aria-hidden className="absolute top-0 bottom-0" style={{ left: pct(h) }}>
            <div className="absolute top-6 bottom-0 border-l border-line" />
            <span
              className={clsx(
                "clock absolute top-1.5 -translate-x-1/2 text-[11px] text-ink-3",
                i % 2 === 1 && "max-sm:hidden",
                (i === 0 || i === hours.length - 1 || underBadge(h)) && "hidden",
              )}
            >
              {String(h / 60).padStart(2, "0")}
            </span>
          </div>
        ))}

        {/* meetings: a tinted block with a bar on the leading edge, as in Calendar */}
        <ol>
          {placed.map(({ e, s, end, lane, reserve, showTime }) => {
            const past = end <= now;
            const live = s <= now && now < end;
            const shown = open === e.id;
            // The tinted box covers only the meeting's own time; a label longer than that runs on past
            // its end as plain text, so the strip never shows a meeting longer than it is.
            const boxPct = Math.min(100, ((end - s) / (Math.min(reserve, to) - s)) * 100);
            const label = (time: boolean, clock: string) => (
              <span className="flex min-w-0 items-baseline gap-1.5 pr-2 pl-2.5 text-[12px] leading-4">
                <span className={clsx("clock shrink-0 text-[11px]", clock, !time && "sr-only")}>{fmt(s)}</span>
                <span className="truncate font-medium">{e.title}</span>
              </span>
            );
            return (
              <li
                key={e.id}
                className="absolute"
                style={{ left: pct(s), width: `calc(${pct(Math.min(reserve, to))} - ${pct(s)} - 4px)`, top: 26 + lane * 32, height: 28 }}
              >
                <button
                  type="button"
                  onClick={() => setOpen(shown ? null : e.id)}
                  onKeyDown={(ev) => ev.key === "Escape" && setOpen(null)}
                  aria-expanded={shown}
                  aria-controls="day-strip-detail"
                  title={`${fmt(s)}–${fmt(end)} ${e.title}${e.attendees ? `\n${attendeeLine(e.attendees)}` : ""}`}
                  className={clsx(
                    "group relative flex size-full cursor-pointer items-center overflow-hidden rounded-md text-left",
                    past ? "text-ink-3" : "text-ink",
                  )}
                >
                  {/* the meeting's own time: a tint with a bar on the leading edge */}
                  <span
                    aria-hidden
                    className={clsx(
                      "absolute inset-y-0 left-0 overflow-hidden rounded-md",
                      live ? "bg-accent-fill" : past ? "bg-ink-3/25" : "bg-accent/25 group-hover:bg-accent/35",
                      shown && "ring-2 ring-accent/70 ring-inset",
                    )}
                    style={{ width: `max(6px, ${boxPct}%)` }}
                  >
                    <span className={clsx("absolute inset-y-0 left-0 w-[3px]", live ? "bg-white/70" : past ? "bg-ink-3/50" : "bg-accent")} />
                  </span>
                  <span className="relative flex min-w-0">{label(showTime, "text-ink-3")}</span>
                  {/* on a running meeting, the part of the label over the filled box is drawn white */}
                  {live && (
                    <span
                      aria-hidden
                      className="absolute inset-y-0 left-0 flex items-center overflow-hidden text-accent-ink"
                      style={{ width: `max(6px, ${boxPct}%)` }}
                    >
                      <span className="flex min-w-0 shrink-0" style={{ width: `${10000 / Math.max(boxPct, 0.01)}%` }}>
                        {label(showTime, "text-accent-ink/85")}
                      </span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>

        {/* now: a red line with the time, as in Calendar */}
        {nowIn && (
          <div aria-hidden className="pointer-events-none absolute inset-y-0 z-10" style={{ left: pct(now) }}>
            <div className="absolute top-5 bottom-0 -left-px w-0.5 bg-now" />
            <span className="clock absolute top-1 left-0 -translate-x-1/2 rounded-full bg-now px-1.5 text-[11px] leading-4 font-semibold text-white">
              {fmt(now)}
            </span>
          </div>
        )}
      </div>
      {!timed.length && <p className="absolute right-4 bottom-2.5 text-[12px] text-ink-3">{t("noEvents")}</p>}
      <div id="day-strip-detail" aria-live="polite" className={clsx("border-t border-line px-3 py-2 sm:px-4", !picked && "hidden")}>
        {picked && (
          <>
            <p className="text-[13px] leading-[18px] text-ink">
              <span className="clock mr-2 text-[12px] text-ink-3">
                {fmt(picked.s)}–{fmt(picked.end)}
              </span>
              <span className="font-medium">{picked.e.title}</span>
              {!pickedPrep && picked.e.attendees && <span className="text-ink-3"> · {attendeeLine(picked.e.attendees)}</span>}
            </p>
            {pickedPrep && (
              <div className="flex flex-col gap-3 pt-2 pb-1.5">
                <PrepPeople prep={pickedPrep} />
                <PrepBody prep={pickedPrep} />
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
