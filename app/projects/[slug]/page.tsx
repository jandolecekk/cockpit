import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import clsx from "clsx";
import { Archive, ArchiveRestore, ArrowRight, ChevronLeft } from "lucide-react";
import { EntityChip } from "@/components/EntityBits";
import { entitiesForContext, getProject, listContext, listEntities, listProjects, listSessions, listTasks, resumeCommand, type SessionRow } from "@/lib/db";
import { relTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { QuickAdd } from "@/components/QuickAdd";
import { TaskList } from "@/components/TaskRow";
import { Card, Empty, PageTitle, Pill, ProjectDot } from "@/components/ui";
import { ContextFeed } from "@/components/ContextFeed";
import { ActivityCard } from "@/components/ActivityCard";
import { CopyCommand } from "@/components/CopyCommand";
import { ProjectEditor } from "@/components/ProjectEditor";
import { quietButton } from "@/components/styles";
import { setProjectArchived } from "@/app/project-actions";
import { PROJECT_STATUS_LABEL, isProjectStatus } from "@/lib/project-edit";

/** The project's name as the page title. */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const p = getProject(slug);
  return { title: p ? p.name : t("notFoundTitle") };
}

export default async function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = getProject(slug);
  if (!p) notFound();
  const open = listTasks({ project: slug });
  const done = listTasks({ project: slug, status: ["done"], limit: 10, order: "done" });
  const context = listContext({ project: slug, limit: 40 });
  const around = listEntities({ project: slug });
  const all = listProjects({ includeDone: true });
  const names = Object.fromEntries(all.map((x) => [x.slug, x.name]));
  const archived = p.status === "done";
  // The other live projects, so the editor can say when a colour is already theirs.
  const others = all.filter((x) => x.slug !== slug && x.status !== "done").map((x) => ({ name: x.name, color: x.color }));
  const sessions = listSessions({ project: slug, limit: 5 });
  const side = sessions.length > 0 || around.length > 0;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col">
        <Link href="/projects" className="-my-1 -ml-1 inline-flex w-fit items-center gap-0.5 rounded py-1 pr-1.5 text-[13px] text-accent hover:underline pointer-coarse:-my-2 pointer-coarse:py-2 pointer-coarse:pr-3">
          <ChevronLeft className="size-4" aria-hidden /> {t("projects")}
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <ProjectDot slug={slug} className="size-3.5" />
          <PageTitle>{p.name}</PageTitle>
          {p.status !== "active" && <Pill>{isProjectStatus(p.status) ? t(PROJECT_STATUS_LABEL[p.status]) : p.status}</Pill>}
          <div className="ml-auto flex items-center gap-2">
            <form action={setProjectArchived}>
              <input type="hidden" name="slug" value={slug} />
              <input type="hidden" name="archived" value={archived ? "0" : "1"} />
              <button className={quietButton}>
                {archived ? <ArchiveRestore className="size-3.5 text-ink-2" aria-hidden /> : <Archive className="size-3.5 text-ink-2" aria-hidden />}
                {t(archived ? "projUnarchive" : "projArchive")}
              </button>
            </form>
            <ProjectEditor
              project={{ slug, name: p.name, status: p.status, color: p.color, summary: p.summary, left_off: p.left_off, next_step: p.next_step }}
              others={others}
            />
          </div>
        </div>
        <p className="mt-0.5 text-[13px] text-ink-3">
          {p.summary ? `${p.summary} · ` : ""}
          {t("lastActivity")} {relTime(p.last_activity)}
          {p.folder ? ` · ${p.folder}` : ""}
        </p>
      </header>

      {/* Two columns on a wide screen, every section of the page in one of them: the main column (where I
          left off, tasks, activity, timeline) and the side column (sessions, people and topics), so all
          main sections share one width and a section's right-hand label ends at its own column. The side
          column spans both rows; the second row is 1fr so a tall side column never pushes the main
          sections apart. On a narrow screen: the main column's top, the side column, then the rest.
          With nothing for the side column the main one takes the width. */}
      <div className={clsx("-mt-2 grid gap-x-10 gap-y-8", side && "lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)] lg:grid-rows-[auto_1fr]")}>
        <div className="flex min-w-0 flex-col gap-8">
          <Card title={t("leftOff")} className="max-w-[72ch]">
            <p className="text-[15px] leading-[22px] text-ink-2">{p.left_off || t("noLeftOff")}</p>
            {p.next_step && (
              <p className="mt-2 flex items-start gap-2 text-[14px] leading-5 text-ink">
                <ArrowRight className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                <span>
                  <span className="sr-only">{t("nextStep")}: </span>
                  <span className="font-medium">{p.next_step}</span>
                </span>
              </p>
            )}
          </Card>
          <Card title={t("openTasksTitle")} count={open.length}>
            {open.length ? <TaskList tasks={open} showProject={false} /> : <Empty>{t("allClear")}</Empty>}
            <div className="mt-2">
              <QuickAdd projects={[{ slug: p.slug, name: p.name }]} defaultProject={p.slug} />
            </div>
          </Card>
          {done.length > 0 && (
            <Card title={t("recentlyDone")}>
              <TaskList tasks={done} showProject={false} />
            </Card>
          )}
        </div>

        {side && (
          <div className="flex min-w-0 flex-col gap-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            {sessions.length > 0 && <SessionsCard sessions={sessions} />}
            {around.length > 0 && (
              <Card title={t("peopleAndTopics")}>
                <div className="flex flex-col gap-3 pt-1">
                  {(["person", "topic"] as const).map((kind) => {
                    const list = around.filter((e) => e.kind === kind);
                    if (!list.length) return null;
                    return (
                      <ul key={kind} className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        {list.map((e) => {
                          const elsewhere = (e.projects || "").split(",").filter((x) => x && x !== slug);
                          return (
                            <li key={e.id} className="inline-flex min-w-0 items-center gap-1.5">
                              <EntityChip id={e.id} kind={e.kind} name={e.name} />
                              {elsewhere.length > 0 && (
                                <span className="text-[12px] text-ink-3">+ {elsewhere.map((x) => names[x] || x).join(", ")}</span>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    );
                  })}
                </div>
              </Card>
            )}
          </div>
        )}

        <div className="flex min-w-0 flex-col gap-8 lg:col-start-1 lg:row-start-2">
          <ActivityCard project={slug} />
          <Card title={t("timeline")}>
            {context.length ? <ContextFeed items={context} showProject={false} entities={entitiesForContext(context.map((c) => c.id))} /> : <Empty>{t("nothing")}</Empty>}
          </Card>
        </div>
      </div>
    </div>
  );
}

/** The latest Claude Code sessions in this project, as the Stop hook saw their end. */
function SessionsCard({ sessions }: { sessions: SessionRow[] }) {
  return (
    <Card title={t("lastSessions")} count={sessions.length}>
      {/* Each session is one tinted entry: its end state, the last message and the resume command. */}
      <ul className="flex flex-col gap-2 pt-1">
        {sessions.map((s) => (
          <li key={s.id} className="flex flex-col gap-1.5 rounded-panel bg-panel-2 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-5 text-ink-3">
              <span className="font-medium text-ink-2">{relTime(s.updated_at)}</span>
              <span aria-hidden>·</span>
              <span className="tabular-nums">
                {s.turns} {t("turns")}
              </span>
              {s.branch && (
                <>
                  <span aria-hidden>·</span>
                  <span className="min-w-0 truncate font-mono">{s.branch}</span>
                </>
              )}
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
            </div>
            {s.last_message && <p className="line-clamp-3 text-[13px] leading-[18px] text-ink">{s.last_message}</p>}
            <CopyCommand command={resumeCommand(s.id)} label={t("resume")} copied={t("copied")} className="mt-0.5 self-start" />
          </li>
        ))}
      </ul>
    </Card>
  );
}
