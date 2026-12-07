"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import type { CalEvent } from "@/lib/db";
import { useI18n } from "./I18n";

const toMin = (hhmm: string | null) => {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(":").map(Number);
  return Number.isFinite(h) ? h * 60 + (m || 0) : null;
};
const fmt = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

function nowMinutes(timezone: string) {
  const s = new Date().toLocaleTimeString("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hour12: false });
  return toMin(s)!;
}

/**
 * Today's meetings on a time ruler, like a flight strip: the elapsed part of the day is hatched,
 * a red line marks now, as in Calendar. The signature element of the design (docs/design.md).
 */
export function DayStrip({ events, now: serverNow, timezone }: { events: CalEvent[]; now: number; timezone: string }) {
  const { t } = useI18n();
  const [now, setNow] = useState(serverNow);
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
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

  // Each meeting reserves ~150px for its label, so short meetings stay readable on any width.
  // Greedy lanes keep overlapping labels apart.
  const labelSpan = span * Math.min(0.6, 150 / Math.max(width, 1));
  const lanes: number[] = [];
  const placed = timed.map((x) => {
    const reserve = Math.max(x.end, x.s + labelSpan);
    let lane = lanes.findIndex((endOfLane) => endOfLane <= x.s);
    if (lane === -1) lane = lanes.push(0) - 1;
    lanes[lane] = reserve;
    return { ...x, lane, reserve };
  });
  const laneCount = Math.max(lanes.length, 1);
  const hours = Array.from({ length: span / 60 + 1 }, (_, i) => from + i * 60);
  const nowIn = now >= from && now <= to;
  // The now badge (~40px wide, centred on the needle) hides an hour label it would cover.
  const pxPerMin = Math.max(width, 1) / span;
  const underBadge = (h: number) => nowIn && Math.abs(h - now) < 36 / pxPerMin;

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
          {placed.map(({ e, s, end, lane, reserve }) => {
            const past = end <= now;
            const live = s <= now && now < end;
            return (
              <li
                key={e.id}
                title={`${fmt(s)}–${fmt(end)} ${e.title}${e.attendees ? `\n${e.attendees}` : ""}`}
                className={clsx(
                  "absolute flex items-center overflow-hidden rounded-md",
                  live ? "bg-accent-fill text-accent-ink" : past ? "bg-panel-3/70 text-ink-3" : "bg-accent-soft text-ink",
                )}
                style={{ left: pct(s), width: `calc(${pct(Math.min(reserve, to))} - ${pct(s)} - 4px)`, top: 26 + lane * 32, height: 28 }}
              >
                {/* the true duration, under the label */}
                <span
                  aria-hidden
                  className={clsx("absolute inset-y-0 left-0", live ? "bg-white/15" : past ? "bg-ink-3/10" : "bg-accent/12")}
                  style={{ width: `max(4px, ${((end - s) / (Math.min(reserve, to) - s)) * 100}%)` }}
                />
                <span aria-hidden className={clsx("absolute inset-y-0 left-0 w-[3px]", live ? "bg-white/70" : past ? "bg-ink-3/50" : "bg-accent")} />
                <span className="relative flex min-w-0 items-baseline gap-1.5 pr-2 pl-2.5 text-[12px] leading-4">
                  <span className={clsx("clock shrink-0 text-[11px]", live ? "text-accent-ink/85" : "text-ink-3")}>{fmt(s)}</span>
                  <span className="truncate font-medium">{e.title}</span>
                </span>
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
    </section>
  );
}
