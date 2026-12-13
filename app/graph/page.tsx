import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { getGraph } from "@/lib/db";
import { t } from "@/lib/i18n";
import { Graph } from "@/components/Graph";
import { Empty, PageTitle } from "@/components/ui";

const RANGES = [
  { key: "7", days: 7, label: "range7" as const },
  { key: "30", days: 30, label: "range30" as const },
  { key: "all", days: undefined, label: "rangeAll" as const },
];

export function generateMetadata(): Metadata {
  return { title: t("graph") };
}

export default async function GraphPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const { range = "30" } = await searchParams;
  const r = RANGES.find((x) => x.key === range) || RANGES[1];
  const { nodes, edges } = getGraph({ sinceDays: r.days });

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <PageTitle>{t("graph")}</PageTitle>
          <p className="mt-1 max-w-2xl text-[13px] leading-[18px] text-ink-3">{t("graphHint")}</p>
        </div>
        {/* macOS segmented control, as the Appearance switch in the sidebar. */}
        <nav aria-label={t("graph")} className="flex rounded-md bg-ink/[0.06] p-0.5">
          {RANGES.map((x) => (
            <Link
              key={x.key}
              href={`/graph?range=${x.key}`}
              aria-current={x.key === r.key ? "page" : undefined}
              className={clsx(
                "inline-flex h-6 items-center rounded-[5px] px-3 text-[12px] font-medium transition-colors pointer-coarse:h-8",
                x.key === r.key ? "bg-segment text-ink shadow-btn" : "text-ink-3 hover:text-ink",
              )}
            >
              {t(x.label)}
            </Link>
          ))}
        </nav>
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
