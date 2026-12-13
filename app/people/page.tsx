import type { Metadata } from "next";
import Link from "next/link";
import { listEntities, listProjects } from "@/lib/db";
import { relTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { Avatar } from "@/components/EntityBits";
import { RowFilter } from "@/components/RowFilter";
import { Empty, PageTitle, ProjectDot, SectionTitle } from "@/components/ui";
import { pluralForm } from "@/lib/ui-format";

export function generateMetadata(): Metadata {
  return { title: t("peopleAndTopics") };
}

/** People as a Contacts list (avatar, name, role, projects) and topics as neutral capsules. */
export default function PeoplePage() {
  const people = listEntities({ kind: "person" });
  const topics = listEntities({ kind: "topic" });
  const names = Object.fromEntries(listProjects({ includeDone: true }).map((p) => [p.slug, p.name]));
  const projectsOf = (s: string | null) => (s ? s.split(",").filter(Boolean) : []);

  return (
    <div className="flex flex-col gap-4">
      <header>
        <PageTitle>{t("peopleAndTopics")}</PageTitle>
      </header>

      {!people.length && !topics.length && <Empty>{t("noPeople")}</Empty>}

      {(people.length > 0 || topics.length > 0) && (
      <RowFilter label={t("peopleFilter")} none={t("filterNone")} clear={t("filterClear")} count={t("filterCount")} className="flex flex-col gap-6">

      {people.length > 0 && (
        <section data-filter-group="" className="flex flex-col">
          <header className="flex min-h-8 items-baseline pb-1">
            <SectionTitle count={people.length}>{t("people")}</SectionTitle>
          </header>
          <ul className="flex flex-col">
            {people.map((p) => {
              const projects = projectsOf(p.projects);
              return (
                <li key={p.id} data-filter-text={[p.name, p.aliases, p.notes, ...projects.map((slug) => names[slug] || slug)].filter(Boolean).join(" ")} className="group/row">
                  <Link href={`/people/${p.id}`} className="-mx-2 flex items-center gap-3 rounded-lg px-2 transition-colors hover:bg-panel-2/70">
                    <Avatar name={p.name} />
                    {/* Inset separator: starts after the avatar, as in Contacts. */}
                    <div className="grid min-w-0 flex-1 gap-x-6 gap-y-1 border-b border-line py-2.5 group-last/row:border-transparent sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
                      <div className="min-w-0">
                        <p className="truncate text-[14px] leading-5 font-semibold text-ink">{p.name}</p>
                        {p.notes && (
                          <p title={p.notes} className="truncate text-[13px] leading-[18px] text-ink-3">
                            {p.notes}
                          </p>
                        )}
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] leading-4 text-ink-3">
                        {projects.map((slug) => (
                          <span key={slug} className="inline-flex min-w-0 items-center gap-1.5">
                            <ProjectDot slug={slug} />
                            <span className="truncate">{names[slug] || slug}</span>
                          </span>
                        ))}
                      </div>
                      <div className="flex items-baseline gap-3 text-[12px] leading-4 text-ink-3 tabular-nums sm:flex-col sm:items-end sm:gap-0.5">
                        <span>{relTime(p.last_seen)}</span>
                        <span>
                          {pluralForm(t("mentionCount"), p.items)}
                        </span>
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {topics.length > 0 && (
        <section data-filter-group="" className="mt-4 flex flex-col">
          <header className="flex min-h-8 items-baseline pb-2">
            <SectionTitle count={topics.length}>{t("topics")}</SectionTitle>
          </header>
          <div className="flex flex-wrap gap-2">
            {topics.map((tp) => (
              <Link
                key={tp.id}
                data-filter-text={[tp.name, tp.aliases, tp.notes].filter(Boolean).join(" ")}
                href={`/people/${tp.id}`}
                className="inline-flex h-7 items-center gap-1.5 rounded-full bg-panel-2 px-3 text-[13px] text-ink transition-colors hover:bg-panel-3 pointer-coarse:h-9"
              >
                <span>
                  <span className="text-ink-3" aria-hidden>
                    #
                  </span>
                  {tp.name}
                </span>
                <span className="text-[12px] text-ink-3 tabular-nums">{tp.items}</span>
                <span className="hidden gap-1 sm:flex">
                  {projectsOf(tp.projects)
                    .slice(0, 4)
                    .map((slug) => (
                      <span key={slug} title={names[slug] || slug} className="flex">
                        <ProjectDot slug={slug} className="size-1.5" />
                      </span>
                    ))}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
      </RowFilter>
      )}
    </div>
  );
}
