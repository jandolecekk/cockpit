import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FolderKanban, Hash, History, Link2, ListTodo } from "lucide-react";
import { entitiesForContext, entityDetail, listProjects } from "@/lib/db";
import { t } from "@/lib/i18n";
import { Avatar, EntityChip } from "@/components/EntityBits";
import { ContextFeed } from "@/components/ContextFeed";
import { TaskList } from "@/components/TaskRow";
import { Card, Empty, Pill, ProjectChip } from "@/components/ui";

export default async function EntityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = entityDetail(Number(id));
  if (!d) notFound();
  const { entity: e } = d;
  const names = Object.fromEntries(listProjects({ includeDone: true }).map((p) => [p.slug, p.name]));
  const links = entitiesForContext(d.items.map((i) => i.id));

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3 pt-1">
        <Link href="/people" className="inline-flex w-fit items-center gap-1 text-xs text-ink-3 hover:text-ink">
          <ArrowLeft className="size-3" /> {t("peopleAndTopics")}
        </Link>
        <div className="flex items-center gap-4">
          {e.kind === "person" ? (
            <Avatar name={e.name} size="lg" />
          ) : (
            <span className="grid size-14 place-items-center rounded-panel border border-line bg-panel text-ink-2">
              <Hash className="size-6" />
            </span>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="display text-[28px] leading-[1.1] sm:text-[32px]">{e.name}</h1>
              <Pill>{t(e.kind)}</Pill>
            </div>
            {e.notes && <p className="text-sm text-ink-2">{e.notes}</p>}
            {e.aliases && <p className="text-xs text-ink-3">aka {e.aliases}</p>}
          </div>
        </div>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title={t("appearsIn")} icon={FolderKanban}>
          {d.projects.length ? (
            <ul className="flex flex-col gap-2">
              {d.projects.map((p) => (
                <li key={p.project} className="flex items-center justify-between">
                  <ProjectChip slug={p.project} name={names[p.project]} />
                  <span className="text-xs text-ink-3 tabular-nums">
                    {t("mentions")}: {p.n}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{t("nothing")}</Empty>
          )}
        </Card>
        <Card title={t("relatedTo")} icon={Link2}>
          {d.related.length ? (
            <div className="flex flex-wrap gap-1.5">
              {d.related.map((r) => (
                <EntityChip key={r.id} id={r.id} kind={r.kind} name={r.name} />
              ))}
            </div>
          ) : (
            <Empty>{t("nothing")}</Empty>
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card title={t("tasksMentioning")} icon={ListTodo} count={d.tasks.length} className="lg:col-span-2">
          {d.tasks.length ? <TaskList tasks={d.tasks} projectNames={names} /> : <Empty>{t("nothing")}</Empty>}
        </Card>
        <Card title={t("timeline")} icon={History} className="lg:col-span-3">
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
