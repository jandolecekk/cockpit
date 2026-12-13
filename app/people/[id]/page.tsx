import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Hash } from "lucide-react";
import { entitiesForContext, entityDetail, getEntity, listEntities, listProjects } from "@/lib/db";
import { t } from "@/lib/i18n";
import { Avatar, EntityChip } from "@/components/EntityBits";
import { EntityEditor } from "@/components/EntityEditor";
import { mentionCount } from "@/lib/entity-store";
import { ContextFeed } from "@/components/ContextFeed";
import { TaskList } from "@/components/TaskRow";
import { Card, Empty, PageTitle, ProjectDot } from "@/components/ui";
import { pluralForm } from "@/lib/ui-format";

/** The person's or topic's name as the page title. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const e = /^\d+$/.test(id) ? getEntity(Number(id)) : null;
  return { title: e ? e.name : t("notFoundTitle") };
}

export default async function EntityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = entityDetail(Number(id));
  if (!d) notFound();
  const { entity: e } = d;
  const names = Object.fromEntries(listProjects({ includeDone: true }).map((p) => [p.slug, p.name]));
  const links = entitiesForContext(d.items.map((i) => i.id));
  // The other entries of the same kind: what this one can be merged into.
  const targets = listEntities({ kind: e.kind })
    .filter((x) => x.id !== e.id)
    .map((x) => ({ id: x.id, name: x.name, aliases: x.aliases, items: x.items }));

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-4">
        <Link href="/people" className="-my-1 -ml-1 inline-flex w-fit items-center gap-0.5 rounded py-1 pr-1.5 text-[13px] text-accent hover:underline pointer-coarse:-my-2 pointer-coarse:py-2 pointer-coarse:pr-3">
          <ChevronLeft className="size-4" aria-hidden /> {t("peopleAndTopics")}
        </Link>
        {/* As a Contacts card: large monogram, name, then kind and role in secondary text. */}
        <div className="flex items-center gap-4">
          {e.kind === "person" ? (
            <Avatar name={e.name} size="lg" />
          ) : (
            <span className="grid size-16 shrink-0 place-items-center rounded-full bg-panel-2 text-ink-3">
              <Hash className="size-7" aria-hidden />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <PageTitle className="truncate">{e.name}</PageTitle>
            <p className="mt-0.5 text-[15px] leading-[22px] text-ink-2">
              <span className="text-ink-3">{t(e.kind)}</span>
              {e.notes && (
                <>
                  <span className="text-ink-3" aria-hidden>
                    {" · "}
                  </span>
                  {e.notes}
                </>
              )}
            </p>
            {e.aliases && <p className="text-[13px] leading-[18px] text-ink-3">aka {e.aliases}</p>}
          </div>
          <div className="shrink-0 self-start pt-0.5">
            <EntityEditor entity={{ id: e.id, kind: e.kind, name: e.name, notes: e.notes }} mentions={mentionCount(e.id)} targets={targets} />
          </div>
        </div>
      </header>

      <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">
        <Card title={t("appearsIn")} count={d.projects.length}>
          {d.projects.length ? (
            <ul className="flex flex-col">
              {d.projects.map((p) => (
                <li key={p.project} className="group/row">
                  <Link
                    href={`/projects/${p.project}`}
                    className="-mx-2 flex items-center gap-3 rounded-lg px-2 transition-colors hover:bg-panel-2/70"
                  >
                    <span aria-hidden className="grid w-3 shrink-0 place-items-center">
                      <ProjectDot slug={p.project} className="size-2.5" />
                    </span>
                    <span className="flex min-w-0 flex-1 items-baseline gap-3 border-b border-line py-2.5 group-last/row:border-transparent">
                      <span className="min-w-0 flex-1 truncate text-[14px] leading-5 text-ink">{names[p.project] || p.project}</span>
                      <span className="shrink-0 text-[12px] text-ink-3 tabular-nums">
                        {pluralForm(t("mentionCount"), p.n)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{t("nothing")}</Empty>
          )}
        </Card>
        <Card title={t("relatedTo")} count={d.related.length}>
          {d.related.length ? (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {d.related.map((r) => (
                <EntityChip key={r.id} id={r.id} kind={r.kind} name={r.name} />
              ))}
            </div>
          ) : (
            <Empty>{t("nothing")}</Empty>
          )}
        </Card>
      </div>

      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-5">
        <Card title={t("tasksMentioning")} count={d.tasks.length} className="lg:col-span-2">
          {d.tasks.length ? <TaskList tasks={d.tasks} projectNames={names} /> : <Empty>{t("nothing")}</Empty>}
        </Card>
        <Card title={t("timeline")} className="lg:col-span-3">
          {d.items.length ? (
            <ContextFeed items={d.items} projectNames={names} entities={links} hideEntity={e.id} />
          ) : (
            <Empty>{t("nothing")}</Empty>
          )}
        </Card>
      </div>
    </div>
  );
}
