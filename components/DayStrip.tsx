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
 * a magenta needle marks now. The one memorable element of the design (docs/design.md).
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
  const underBadge = (h: number) => nowIn && h + 6 / pxPerMin < now + 24 / pxPerMin && h + 26 / pxPerMin > now - 24 / pxPerMin;

  return (
    <section aria-label={t("dayPlan")} className="relative overflow-hidden rounded-panel border border-line bg-panel">
      <div ref={ref} className="relative mx-4 sm:mx-5" style={{ height: 30 + laneCount * 46 + 12 }}>
        {/* flown part of the day */}
        {now > from && <div aria-hidden className="flown absolute inset-y-0 left-0" style={{ width: pct(now) }} />}

        {/* hour ruler */}
        {hours.map((h, i) => (
          <div key={h} aria-hidden className="absolute top-0 bottom-0" style={{ left: pct(h) }}>
            <div className={clsx("h-full border-l", i % 2 ? "border-line/60" : "border-line")} />
            <span
              className={clsx(
                "clock absolute top-2 left-1.5 text-[10.5px] text-ink-3",
                i % 2 === 1 && "max-sm:hidden",
                (i === hours.length - 1 || underBadge(h)) && "hidden",
              )}
            >
              {String(h / 60).padStart(2, "0")}
            </span>
          </div>
        ))}

        {/* meetings */}
        <ol>
          {placed.map(({ e, s, end, lane, reserve }) => {
            const past = end <= now;
            const live = s <= now && now < end;
            return (
              <li
                key={e.id}
                title={`${fmt(s)}–${fmt(end)} ${e.title}${e.attendees ? `\n${e.attendees}` : ""}`}
                className="absolute"
                style={{ left: pct(s), width: `calc(${pct(Math.min(reserve, to))} - ${pct(s)} - 6px)`, top: 30 + lane * 46, height: 40 }}
              >
                {/* left tick + true-duration bar along the bottom, like a route segment */}
                <span aria-hidden className={clsx("absolute top-0 bottom-0 left-0 w-0.5", live ? "bg-accent" : past ? "bg-line-strong" : "bg-ink")} />
                <span
                  aria-hidden
                  className={clsx("absolute bottom-0 left-0 h-1 rounded-r-sm", live ? "bg-accent" : past ? "bg-line-strong" : "bg-ink")}
                  style={{ width: `max(6px, ${((end - s) / (Math.min(reserve, to) - s)) * 100}%)` }}
                />
                <span className="absolute top-0 bottom-1 left-0.5 flex max-w-[calc(100%-2px)] min-w-0 flex-col justify-center rounded-r bg-panel pr-2 pl-2">
                  <span className={clsx("clock truncate text-[10.5px] leading-tight", live ? "font-bold text-accent" : "text-ink-3")}>
                    {fmt(s)}–{fmt(end)}
                  </span>
                  <span className={clsx("truncate text-[12.5px] leading-tight font-medium", past ? "text-ink-2" : "text-ink")}>{e.title}</span>
                </span>
              </li>
            );
          })}
        </ol>

        {/* now needle */}
        {nowIn && (
          <div aria-hidden className="pointer-events-none absolute inset-y-0 z-10" style={{ left: pct(now) }}>
            <div className="absolute inset-y-0 -left-px w-0.5 bg-accent" />
            <span className="clock absolute top-1.5 left-0 -translate-x-1/2 rounded bg-accent px-1 py-px text-[10.5px] font-bold text-accent-ink">
              {fmt(now)}
            </span>
          </div>
        )}
      </div>
      {!timed.length && (
        <p className="absolute right-5 bottom-3 text-[12.5px] text-ink-3">{t("noEvents")}</p>
      )}
    </section>
  );
}
