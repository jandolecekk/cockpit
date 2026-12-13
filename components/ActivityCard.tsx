import { activityByDay } from "@/lib/activity";
import { localDate } from "@/lib/config";
import { addDays, mondayOf, trimLeadingWeeks } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { Card } from "./ui";
import { Heatmap } from "./Heatmap";

const WEEKS = 26;
const MIN_WEEKS = 8;

/**
 * Contribution heatmap (context items + completed tasks), overall or for one project: up to 26 weeks,
 * starting at the first week with data so a fresh install is not mostly empty squares (at least 8 weeks).
 */
export function ActivityCard({ project, className }: { project?: string; className?: string }) {
  const today = localDate();
  const from = addDays(mondayOf(today), -(WEEKS - 1) * 7);
  const days = trimLeadingWeeks(activityByDay({ from, to: today, project }), (d) => d.context + d.done > 0, MIN_WEEKS);
  const span = t("lastNWeeks").replace("{n}", String(Math.ceil(days.length / 7)));
  const context = days.reduce((s, d) => s + d.context, 0);
  const done = days.reduce((s, d) => s + d.done, 0);
  const active = days.filter((d) => d.context + d.done > 0).length;
  const stats = [
    { label: t("contextItems"), value: context },
    { label: t("tasksDone"), value: done },
    { label: t("activeDays"), value: active },
  ];

  return (
    <Card title={t("activity")} action={<span className="text-[12px] text-ink-3">{span}</span>} className={className}>
      {/* Stats as a quiet row of label / value pairs above the map. */}
      <dl className="flex flex-wrap gap-x-5 gap-y-1 pb-3 text-[13px] leading-[18px]">
        {stats.map((s) => (
          <div key={s.label} className="flex items-baseline gap-1.5">
            <dt className="text-ink-3">{s.label}</dt>
            <dd className="font-semibold text-ink tabular-nums">{s.value}</dd>
          </div>
        ))}
      </dl>
      <Heatmap
        days={days}
        hrefBase="/review?w="
        hash={project ? `#p-${project}` : ""}
        label={`${t("activity")}, ${span.toLowerCase()}. ${t("heatHint")}`}
      />
      <p className="pt-2 text-[12px] leading-4 text-ink-3">{t("heatHint")}</p>
    </Card>
  );
}
