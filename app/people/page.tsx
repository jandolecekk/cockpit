import Link from "next/link";
import { Hash } from "lucide-react";
import { listEntities, listProjects } from "@/lib/db";
import { relTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { Avatar } from "@/components/EntityBits";
import { Empty, ProjectChip } from "@/components/ui";

export default function PeoplePage() {
  const people = listEntities({ kind: "person" });
  const topics = listEntities({ kind: "topic" });
  const names = Object.fromEntries(listProjects({ includeDone: true }).map((p) => [p.slug, p.name]));
  const projectsOf = (s: string | null) => (s ? s.split(",").filter(Boolean) : []);

  return (
    <div className="flex flex-col gap-6">
      <header className="pt-1">
        <h1 className="text-[24px] font-semibold tracking-tight">{t("peopleAndTopics")}</h1>
      </header>

      {!people.length && !topics.length && <Empty>{t("noPeople")}</Empty>}

      {people.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="px-1 text-[13px] font-semibold tracking-wide text-ink-2 uppercase">{t("people")}</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {people.map((p) => (
              <Link
                key={p.id}
                href={`/people/${p.id}`}
                className="flex gap-3 rounded-2xl border border-line bg-panel p-4 shadow-card transition hover:-translate-y-0.5 hover:border-accent/40"
              >
                <Avatar name={p.name} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-medium">{p.name}</span>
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
          <h2 className="px-1 text-[13px] font-semibold tracking-wide text-ink-2 uppercase">{t("topics")}</h2>
          <div className="flex flex-wrap gap-2">
            {topics.map((tp) => (
              <Link
                key={tp.id}
                href={`/people/${tp.id}`}
                className="group inline-flex items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2 shadow-card transition hover:border-accent/40"
              >
                <Hash className="size-3.5 text-accent" />
                <span className="text-sm font-medium">{tp.name}</span>
                <span className="text-xs text-ink-3 tabular-nums">{tp.items}</span>
                <span className="hidden gap-1 sm:flex">
                  {projectsOf(tp.projects)
                    .slice(0, 4)
                    .map((slug) => {
                      let h = 0;
                      for (const c of slug) h = (h * 31 + c.charCodeAt(0)) % 360;
                      return (
                        <span key={slug} title={names[slug] || slug} className="size-2 rounded-full" style={{ background: `hsl(${h} 65% 55%)` }} />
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
