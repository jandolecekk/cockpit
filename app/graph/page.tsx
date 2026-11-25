import Link from "next/link";
import clsx from "clsx";
import { getGraph } from "@/lib/db";
import { t } from "@/lib/i18n";
import { Graph } from "@/components/Graph";
import { Empty } from "@/components/ui";

const RANGES = [
  { key: "7", days: 7, label: "range7" as const },
  { key: "30", days: 30, label: "range30" as const },
  { key: "all", days: undefined, label: "rangeAll" as const },
];

export default async function GraphPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const { range = "30" } = await searchParams;
  const r = RANGES.find((x) => x.key === range) || RANGES[1];
  const { nodes, edges } = getGraph({ sinceDays: r.days });

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3 pt-1">
        <div>
          <h1 className="display text-[28px] leading-[1.1] sm:text-[32px]">{t("graph")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-3">{t("graphHint")}</p>
        </div>
        <div className="flex gap-0.5 rounded-md border border-line bg-panel p-0.5">
          {RANGES.map((x) => (
            <Link
              key={x.key}
              href={`/graph?range=${x.key}`}
              className={clsx(
                "rounded px-2.5 py-1 text-xs transition-colors",
                x.key === r.key ? "bg-ink font-medium text-bg" : "text-ink-2 hover:text-ink",
              )}
            >
              {t(x.label)}
            </Link>
          ))}
        </div>
      </header>
      {nodes.length ? (
        <Graph
          key={r.key}
          nodes={nodes}
          edges={edges}
          labels={{ project: t("projects"), person: t("people"), topic: t("topics") }}
        />
      ) : (
        <Empty>{t("noPeople")}</Empty>
      )}
    </div>
  );
}
