import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { listProjects } from "@/lib/db";
import { relTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { Card, Empty, PageTitle, Pill, ProjectDot } from "@/components/ui";
import { ActivityCard } from "@/components/ActivityCard";

export default function ProjectsPage() {
  const projects = listProjects({ includeDone: true });
  return (
    <div className="flex flex-col gap-5">
      <header className="pt-1">
        <PageTitle>{t("projects")}</PageTitle>
        <p className="mt-1.5 text-sm text-ink-3">{t("projectsHint")}</p>
      </header>
      <ActivityCard />
      {projects.length === 0 && (
        <Card>
          <Empty>{t("noProjects")}</Empty>
        </Card>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {projects.map((p) => (
          <Link
            key={p.slug}
            href={`/projects/${p.slug}`}
            className="group flex flex-col gap-2.5 rounded-panel border border-line bg-panel p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2 text-[16px] font-semibold text-accent group-hover:underline">
                <ProjectDot slug={p.slug} className="size-2.5" />
                <span className="truncate">{p.name}</span>
              </span>
              {p.status !== "active" && <Pill>{p.status}</Pill>}
            </div>
            {p.summary && <p className="-mt-1 text-[12.5px] text-ink-3">{p.summary}</p>}
            <p className="line-clamp-3 text-[13px] leading-relaxed text-ink-2">{p.left_off || t("noLeftOff")}</p>
            {p.next_step && (
              <p className="flex items-start gap-1.5 text-[13px] font-medium">
                <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-ink-3" aria-hidden />
                <span className="line-clamp-2">{p.next_step}</span>
              </p>
            )}
            <div className="mt-auto flex justify-between pt-1 text-xs text-ink-3">
              <span>
                {p.open_tasks} {t("openTasks")}
              </span>
              <span>
                {t("lastActivity")} {relTime(p.last_activity)}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
