import Link from "next/link";
import { Hash } from "lucide-react";
import { listEntities, listProjects } from "@/lib/db";
import { relTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { Avatar } from "@/components/EntityBits";
import { Empty, PageTitle, ProjectChip } from "@/components/ui";
import { projectColor } from "@/lib/ui-format";

export default function PeoplePage() {
  const people = listEntities({ kind: "person" });
  const topics = listEntities({ kind: "topic" });
  const names = Object.fromEntries(listProjects({ includeDone: true }).map((p) => [p.slug, p.name]));
  const projectsOf = (s: string | null) => (s ? s.split(",").filter(Boolean) : []);

  return (
    <div className="flex flex-col gap-6">
      <header className="pt-1">
        <PageTitle>{t("peopleAndTopics")}</PageTitle>
      </header>

      {!people.length && !topics.length && <Empty>{t("noPeople")}</Empty>}

      {people.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-[16px] font-semibold text-ink">{t("people")}</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {people.map((p) => (
              <Link
                key={p.id}
                href={`/people/${p.id}`}
                className="group flex gap-3 rounded-panel border border-line bg-panel p-4"
              >
                <Avatar name={p.name} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[15px] font-semibold text-accent group-hover:underline">{p.name}</span>
                    <span className="shrink-0 text-xs text-ink-3">{relTime(p.last_seen)}</span>
                  </div>
                  {p.notes && <p className="mt-0.5 line-clamp-2 text-[13px] text-ink-2">{p.notes}</p>}
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                    {projectsOf(p.projects).map((slug) => (
                      <ProjectChip key={slug} slug={slug} name={names[slug]} link={false} />
                    ))}
                  </div>
                  <div className="mt-1.5 text-xs text-ink-3">
                    {t("mentions")}: {p.items}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {topics.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-[16px] font-semibold text-ink">{t("topics")}</h2>
          <div className="flex flex-wrap gap-2">
            {topics.map((tp) => (
              <Link
                key={tp.id}
                href={`/people/${tp.id}`}
                className="group inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-accent transition-colors hover:bg-accent hover:text-accent-ink"
              >
                <Hash className="size-3.5" />
                <span className="text-[12.5px] font-medium">{tp.name}</span>
                <span className="text-[12px] opacity-80 tabular-nums">{tp.items}</span>
                <span className="hidden gap-1 sm:flex">
                  {projectsOf(tp.projects)
                    .slice(0, 4)
                    .map((slug) => {
                      return (
                        <span key={slug} title={names[slug] || slug} className="size-2 rounded-full" style={{ background: projectColor(slug) }} />
                      );
                    })}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
