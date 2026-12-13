"use client";

import { useEffect, useState } from "react";
import { dayLoad, dayLoadLine, type Workday } from "@/lib/day-load";
import { dateIn, durationLabel } from "@/lib/ui-format";
import { useI18n } from "./I18n";
import { nowMinutes } from "./MeetingPrep";

/**
 * One quiet line under the day strip: time in meetings, free time in the working day (from now
 * once it has started), tasks for today, and a calm hint when less than an hour is free
 * (lib/day-load.ts). Counted again every 30 s, as the strip's now line moves, so "free from now"
 * stays true while the page is open. Nothing when the day has no meetings and no tasks.
 */
export function DayLoad({
  date,
  events,
  tasks,
  workday,
  now: serverNow,
}: {
  date: string;
  events: { start: string | null; end: string | null }[];
  tasks: number;
  workday: Workday;
  now: { date: string; min: number };
}) {
  const { t, timezone } = useI18n();
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const tick = () => setNow({ date: dateIn(new Date().toISOString(), timezone), min: nowMinutes(timezone) });
    // Once at mount too: a page restored from sleep or the back-forward cache is current at once.
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [timezone]);

  const line = dayLoadLine(
    dayLoad({ date, events, tasks, workday, now }),
    {
      meetings: t("dayLoadMeetings"),
      free: t("dayLoadFree"),
      freeNow: t("dayLoadFreeNow"),
      noFree: t("dayLoadNoFree"),
      noFreeNow: t("dayLoadNoFreeNow"),
      tasks: t("dayLoadTasks"),
      tight: t("dayLoadTight"),
    },
    durationLabel,
  );
  if (!line) return null;
  return (
    <p className="mt-2 text-[13px] leading-[18px] text-ink-3 tabular-nums">
      {line.facts.join(" · ")}
      {line.hint && (
        <>
          <span aria-hidden> · </span>
          <span className="text-ink-2">{line.hint}</span>
        </>
      )}
    </p>
  );
}
