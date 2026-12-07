"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { fmtDate } from "@/lib/dates";
import { useI18n } from "./I18n";

export type HeatDay = { date: string; context: number; done: number };

// Small 10px squares, 2px apart, drawn at 1:1 so the 11px labels stay at the type floor.
const CELL = 10;
const STEP = 12;
const LEFT = 30;
const TOP = 18;
const LABEL = 11;
const LEVELS = [0, 1, 2, 3, 4] as const;
const heat = (l: number) => `var(--heat-${l})`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * GitHub-style contribution heatmap: one square per day, weeks as columns (Monday first).
 * `days` must start on a Monday and be contiguous; it may end mid-week (today).
 * Clicking a day opens `${hrefBase}${monday of that week}${hash}`.
 */
export function Heatmap({ days, hrefBase, hash = "", label }: { days: HeatDay[]; hrefBase: string; hash?: string; label: string }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [active, setActive] = useState<number | null>(null);
  const pointer = useRef<string>("mouse");

  const weeks = Math.ceil(days.length / 7);
  const W = LEFT + weeks * STEP - (STEP - CELL);
  const H = TOP + 7 * STEP - (STEP - CELL);
  const total = (d: HeatDay) => d.context + d.done;
  const max = Math.max(0, ...days.map(total));
  const level = (n: number) => (n === 0 || max === 0 ? 0 : Math.min(4, Math.ceil((4 * n) / max)));

  // Month label over the first column of each month; drop the first one if the next follows too closely.
  const months: { col: number; text: string }[] = [];
  for (let c = 0; c < weeks; c++) {
    const m = days[c * 7].date.slice(0, 7);
    if (c === 0 || m !== days[(c - 1) * 7].date.slice(0, 7)) {
      months.push({ col: c, text: cap(fmtDate(days[c * 7].date, locale, { month: "short" }).replace(".", "")) });
    }
  }
  if (months.length > 1 && months[1].col - months[0].col < 3) months.shift();
  const weekday = (row: number) => cap(fmtDate(days[row]?.date ?? days[0].date, locale, { weekday: "short" }));

  const open = (i: number) => router.push(`${hrefBase}${days[i - (i % 7)].date}${hash}`);
  const describe = (d: HeatDay) =>
    `${cap(fmtDate(d.date, locale, { weekday: "short", day: "numeric", month: "long", year: "numeric" }))}: ${t("contextItems")} ${d.context}, ${t("tasksDone").toLowerCase()} ${d.done}`;

  const onKey = (e: React.KeyboardEvent) => {
    const cur = active ?? days.length - 1;
    const move: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7, Home: -cur, End: days.length - 1 - cur };
    if (e.key in move) {
      e.preventDefault();
      setActive(Math.max(0, Math.min(days.length - 1, cur + move[e.key])));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open(cur);
    } else if (e.key === "Escape") {
      setActive(null);
    }
  };

  const a = active !== null ? days[active] : null;
  const col = active !== null ? Math.floor(active / 7) : 0;
  const row = active !== null ? active % 7 : 0;
  // Keep the tooltip inside the card near the left and right edges.
  const align = col < 4 ? "-12px" : col > weeks - 5 ? "calc(-100% + 12px)" : "-50%";

  return (
    <div className="flex flex-col gap-2">
      <div
        className="relative w-full rounded-md"
        style={{ maxWidth: W }}
        tabIndex={0}
        role="group"
        aria-label={label}
        onKeyDown={onKey}
        onFocus={() => setActive((v) => v ?? days.length - 1)}
        onBlur={() => setActive(null)}
      >
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" aria-hidden onPointerLeave={() => setActive(null)}>
          {months.map((m) => {
            // A month that starts in the last columns would run past the right edge: end it there instead.
            const atEnd = weeks - m.col < 3;
            return (
              <text key={m.col} x={atEnd ? W : LEFT + m.col * STEP} y={11} textAnchor={atEnd ? "end" : "start"} className="fill-ink-3" fontSize={LABEL}>
                {m.text}
              </text>
            );
          })}
          {[0, 2, 4].map((r) => (
            <text key={r} x={0} y={TOP + r * STEP + CELL - 1} className="fill-ink-3" fontSize={LABEL}>
              {weekday(r)}
            </text>
          ))}
          {days.map((d, i) => (
            <rect
              key={d.date}
              x={LEFT + Math.floor(i / 7) * STEP}
              y={TOP + (i % 7) * STEP}
              width={CELL}
              height={CELL}
              rx={2}
              fill={heat(level(total(d)))}
              stroke={i === active ? "var(--ink)" : "var(--heat-edge)"}
              strokeWidth={i === active ? 1.2 : 1}
              className="cursor-pointer"
              onPointerDown={(e) => (pointer.current = e.pointerType)}
              onPointerEnter={(e) => e.pointerType === "mouse" && setActive(i)}
              onClick={() => {
                // Touch: first tap shows the tooltip, second tap opens the week.
                if (pointer.current !== "mouse" && active !== i) setActive(i);
                else open(i);
              }}
            />
          ))}
        </svg>
        {a && (
          <div
            role="tooltip"
            className="pointer-events-none absolute z-10 rounded-md bg-tip px-2 py-1 text-[12px] leading-[18px] whitespace-nowrap text-tip-ink shadow-float"
            style={{
              left: `${((LEFT + col * STEP + CELL / 2) / W) * 100}%`,
              top: `${((TOP + row * STEP) / H) * 100}%`,
              transform: `translate(${align}, calc(-100% - 6px))`,
            }}
          >
            <span className="font-semibold">
              {cap(fmtDate(a.date, locale, { weekday: "short", day: "numeric", month: "long", year: "numeric" }))}
            </span>
            <br />
            <span>
              {t("contextItems")} {a.context} · {t("tasksDone")} {a.done}
            </span>
          </div>
        )}
        <span className="sr-only" aria-live="polite">
          {a ? describe(a) : ""}
        </span>
      </div>
      <div className="flex items-center justify-end gap-1 text-[11px] leading-[14px] text-ink-3" style={{ maxWidth: W }}>
        <span className="mr-1">{t("heatLess")}</span>
        {LEVELS.map((l) => (
          <span key={l} aria-hidden className="size-[10px] rounded-[2px] outline outline-1 -outline-offset-1 outline-[var(--heat-edge)]" style={{ background: heat(l) }} />
        ))}
        <span className="ml-1">{t("heatMore")}</span>
      </div>
    </div>
  );
}
