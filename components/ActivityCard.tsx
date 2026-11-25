import { activityByDay } from "@/lib/activity";
import { localDate } from "@/lib/config";
import { addDays, mondayOf } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { Card } from "./ui";
import { Heatmap } from "./Heatmap";

const WEEKS = 26;

/** Contribution heatmap of the last 26 weeks (context items + completed tasks), overall or for one project. */
export function ActivityCard({ project, className }: { project?: string; className?: string }) {
  const today = localDate();
  const from = addDays(mondayOf(today), -(WEEKS - 1) * 7);
  const days = activityByDay({ from, to: today, project });
  const context = days.reduce((s, d) => s + d.context, 0);
  const done = days.reduce((s, d) => s + d.done, 0);
  const active = days.filter((d) => d.context + d.done > 0).length;
  const stats = [
    { label: t("contextItems"), value: context },
    { label: t("tasksDone"), value: done },
    { label: t("activeDays"), value: active },
  ];

  return (
    <Card title={t("activity")} action={<span className="text-[12px] text-ink-3">{t("lastWeeks")}</span>} className={className}>
      <div className="flex flex-col gap-4 py-2 md:flex-row md:items-start md:gap-8">
        <div className="min-w-0 flex-1">
          <Heatmap
            days={days}
            hrefBase="/review?w="
            hash={project ? `#p-${project}` : ""}
            label={`${t("activity")}, ${t("lastWeeks").toLowerCase()}. ${t("heatHint")}`}
          />
        </div>
        <dl className="grid shrink-0 grid-cols-3 gap-4 md:w-36 md:grid-cols-1 md:gap-3 md:border-l md:border-line md:pl-6">
          {stats.map((s) => (
            <div key={s.label} className="flex flex-col">
              <dt className="order-2 text-[12px] text-ink-3">{s.label}</dt>
              <dd className="order-1 text-[20px] leading-7 font-semibold">{s.value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="pb-1 text-[12px] text-ink-3">{t("heatHint")}</p>
    </Card>
  );
}
