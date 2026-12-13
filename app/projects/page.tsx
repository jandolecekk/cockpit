import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { ArrowRight } from "lucide-react";
import { listProjects, listSessions, listTasks, type SessionRow, type Task } from "@/lib/db";
import { localDate } from "@/lib/config";
import { daysSince, relTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { projectColor } from "@/lib/ui-format";
import { PROJECT_STATUS_LABEL, isProjectStatus } from "@/lib/project-edit";
import { Card, Empty, PageTitle, Pill } from "@/components/ui";
import { ActivityCard } from "@/components/ActivityCard";
import { NewProject } from "@/components/ProjectEditor";

type ProjectItem = ReturnType<typeof listProjects>[number];

export function generateMetadata(): Metadata {
  return { title: t("projects") };
}

export default function ProjectsPage() {
  const projects = listProjects({ includeDone: true });
  const active = projects.filter((p) => p.status === "active");
  const other = projects.filter((p) => p.status !== "active");
  const open = listTasks();
  const today = localDate();
  const lastSession = Object.fromEntries(listSessions({ latestPerProject: true, limit: 200 }).map((x) => [x.project, x]));

  return (
    <div className="flex flex-col gap-8">
      <header className="-mb-3 flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <PageTitle>{t("projects")}</PageTitle>
          <p className="mt-0.5 text-[13px] text-ink-3">{t("projectsHint")}</p>
        </div>
        <div className="pt-1">
          <NewProject others={projects.filter((p) => p.status !== "done").map((p) => ({ name: p.name, color: p.color }))} />
        </div>
      </header>

      {projects.length === 0 ? (
        <Empty>{t("noProjects")}</Empty>
      ) : (
        <>
          {active.length > 0 && <ProjectList projects={active} open={open} today={today} lastSession={lastSession} />}
          {other.length > 0 && (
            <Card title={t("otherProjects")} count={other.length}>
              <ProjectList projects={other} open={open} today={today} lastSession={lastSession} quiet />
            </Card>
          )}
        </>
      )}

      <ActivityCard />
    </div>
  );
}

/** Projects as list rows (as "Where I left off" on Today): colour dot, name, description, status, next step. */
function ProjectList({
  projects,
  open,
  today,
  lastSession,
  quiet = false,
}: {
  projects: ProjectItem[];
  open: Task[];
  today: string;
  /** The newest session of each project: its uncommitted files are work in progress. */
  lastSession: Record<string, SessionRow>;
  /** Paused and done projects: muted, without the status lines. */
  quiet?: boolean;
}) {
  return (
    <ul className="flex flex-col">
      {projects.map((p) => {
        const late = open.filter((x) => x.project === p.slug && x.due && x.due < today && x.status !== "waiting").length;
        const idle = daysSince(p.last_activity);
        const dirty = lastSession[p.slug]?.dirty_files || 0;
        return (
          <li key={p.slug} className="group/row">
            <Link href={`/projects/${p.slug}`} className="-mx-2 flex gap-3 rounded-lg px-2 transition-colors hover:bg-panel-2/70">
              <span aria-hidden className={clsx("grid w-[18px] shrink-0 place-items-center", quiet ? "h-11" : "h-[46px]")}>
                <span className={clsx("size-3 rounded-full", quiet && "opacity-60")} style={{ background: projectColor(p.slug) }} />
              </span>
              <div
                className={clsx(
                  "grid min-w-0 flex-1 gap-x-6 gap-y-1 border-b border-line py-3 group-last/row:border-transparent",
                  quiet ? "sm:grid-cols-[minmax(0,1fr)_auto]" : "sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_auto]",
                )}
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className={clsx("truncate text-[14px] leading-5 font-semibold", quiet ? "text-ink-2" : "text-ink")}>{p.name}</span>
                  {p.summary && (
                    <span title={p.summary} className="line-clamp-2 text-[13px] leading-[18px] break-words text-ink-3">
                      {p.summary}
                    </span>
                  )}
                </div>
                {!quiet && (
                  <div className="min-w-0 text-[13px] leading-[18px]">
                    <p className="line-clamp-2 text-ink-2">{p.left_off || t("noLeftOff")}</p>
                    {p.next_step && (
                      <p className="mt-1 flex items-start gap-1.5 text-ink">
                        <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-accent" aria-label={t("nextStep")} />
                        <span className="line-clamp-1 font-medium">{p.next_step}</span>
                      </p>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap items-start gap-1.5 sm:flex-col sm:items-end sm:gap-1">
                  <div className="flex flex-wrap gap-1.5 sm:justify-end">
                    {quiet && <Pill>{isProjectStatus(p.status) ? t(PROJECT_STATUS_LABEL[p.status]) : p.status}</Pill>}
                    {late > 0 && (
                      <Pill tone="danger">
                        {late} {t("overdueCount")}
                      </Pill>
                    )}
                    {!quiet && dirty > 0 && (
                      <Pill tone="warn">
                        {dirty} {t("uncommitted")}
                      </Pill>
                    )}
                    {!quiet && idle >= 7 && (
                      <Pill tone="warn">
                        {t("quiet")} {idle} d
                      </Pill>
                    )}
                  </div>
                  <span className="text-[12px] leading-5 whitespace-nowrap text-ink-3 tabular-nums">
                    {p.open_tasks} {t("openTasks")}
                    <span aria-hidden> · </span>
                    {relTime(p.last_activity)}
                  </span>
                </div>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
