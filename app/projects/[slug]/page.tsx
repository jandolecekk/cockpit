import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CheckCircle2, ListTodo, MapPin, History, SquareTerminal, Users } from "lucide-react";
import { EntityChip } from "@/components/EntityBits";
import { entitiesForContext, getProject, listContext, listEntities, listProjects, listSessions, listTasks, resumeCommand, type SessionRow } from "@/lib/db";
import { relTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { QuickAdd } from "@/components/QuickAdd";
import { TaskList } from "@/components/TaskRow";
import { Card, Empty, Pill, ProjectDot } from "@/components/ui";
import { ContextFeed } from "@/components/ContextFeed";
import { ActivityCard } from "@/components/ActivityCard";
import { CopyCommand } from "@/components/CopyCommand";

export default async function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = getProject(slug);
  if (!p) notFound();
  const open = listTasks({ project: slug });
  const done = listTasks({ project: slug, status: ["done"], limit: 10, order: "done" });
  const context = listContext({ project: slug, limit: 40 });
  const around = listEntities({ project: slug });
  const names = Object.fromEntries(listProjects({ includeDone: true }).map((x) => [x.slug, x.name]));
  const sessions = listSessions({ project: slug, limit: 5 });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2 pt-1">
        <Link href="/projects" className="inline-flex w-fit items-center gap-1 text-xs text-ink-3 hover:text-ink">
          <ArrowLeft className="size-3" /> {t("projects")}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <ProjectDot slug={slug} className="size-3" />
          <h1 className="text-[24px] leading-tight font-semibold">{p.name}</h1>
          {p.status !== "active" && <Pill>{p.status}</Pill>}
        </div>
        <p className="text-sm text-ink-3">
          {p.summary ? `${p.summary} · ` : ""}
          {t("lastActivity")} {relTime(p.last_activity)}
          {p.folder ? ` · ${p.folder}` : ""}
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title={t("leftOff")} icon={MapPin}>
          <p className="text-[14px] leading-relaxed text-ink">{p.left_off || t("noLeftOff")}</p>
        </Card>
        <Card title={t("nextStep")} icon={ArrowRight}>
          <p className="text-[14px] leading-relaxed text-ink">{p.next_step || "–"}</p>
        </Card>
      </div>

      {sessions.length > 0 && <SessionsCard sessions={sessions} />}

      <ActivityCard project={slug} />

      {around.length > 0 && (
        <Card title={t("peopleAndTopics")} icon={Users}>
          <div className="flex flex-col gap-3">
            {(["person", "topic"] as const).map((kind) => {
              const list = around.filter((e) => e.kind === kind);
              if (!list.length) return null;
              return (
                <div key={kind} className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  {list.map((e) => {
                    const elsewhere = (e.projects || "").split(",").filter((x) => x && x !== slug);
                    return (
                      <span key={e.id} className="inline-flex items-center gap-1.5">
                        <EntityChip id={e.id} kind={e.kind} name={e.name} />
                        {elsewhere.length > 0 && (
                          <span className="text-[11px] text-ink-3">
                            + {elsewhere.map((x) => names[x] || x).join(", ")}
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Card title={t("openTasksTitle")} icon={ListTodo} count={open.length}>
            {open.length ? <TaskList tasks={open} showProject={false} /> : <Empty>{t("allClear")}</Empty>}
            <div className="mt-2 border-t border-line pt-3">
              <QuickAdd projects={[{ slug: p.slug, name: p.name }]} defaultProject={p.slug} />
            </div>
          </Card>
          {done.length > 0 && (
            <Card title={t("recentlyDone")} icon={CheckCircle2}>
              <TaskList tasks={done} showProject={false} />
            </Card>
          )}
        </div>
        <Card title={t("timeline")} icon={History} className="lg:col-span-3">
          {context.length ? <ContextFeed items={context} showProject={false} entities={entitiesForContext(context.map((c) => c.id))} /> : <Empty>{t("nothing")}</Empty>}
        </Card>
      </div>
    </div>
  );
}

/** The latest Claude Code sessions in this project, as the Stop hook saw their end. */
function SessionsCard({ sessions }: { sessions: SessionRow[] }) {
  return (
    <Card title={t("lastSessions")} icon={SquareTerminal} count={sessions.length}>
      <ul className="divide-y divide-line">
        {sessions.map((s) => (
          <li key={s.id} className="flex flex-col gap-1.5 py-2.5 first:pt-1 last:pb-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3">
              <span className="font-medium text-ink-2">{relTime(s.updated_at)}</span>
              <span>
                {s.turns} {t("turns")}
              </span>
              {s.branch && <span className="font-mono">{s.branch}</span>}
              {!!s.dirty_files && (
                <Pill tone="warn">
                  {s.dirty_files} {t("uncommitted")}
                </Pill>
              )}
              {!!s.unpushed && (
                <Pill tone="warn">
                  {s.unpushed} {t("unpushed")}
                </Pill>
              )}
              <CopyCommand command={resumeCommand(s.id)} label={t("resume")} copied={t("copied")} className="ml-auto" />
            </div>
            {s.last_message && <p className="line-clamp-3 text-[13px] leading-relaxed text-ink">{s.last_message}</p>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
