import Link from "next/link";
import clsx from "clsx";
import { Search } from "lucide-react";
import { entitiesForContext, listContext, listProjects } from "@/lib/db";
import { t } from "@/lib/i18n";
import { ContextFeed } from "@/components/ContextFeed";
import { Empty, KIND_ICON, PageTitle } from "@/components/ui";
import { capitalize } from "@/lib/format";

const KINDS = ["session", "meeting", "slack", "email", "decision", "note", "commit"];

export default async function TimelinePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; kind?: string; project?: string }>;
}) {
  const { q, kind, project } = await searchParams;
  const items = listContext({ q, kind, project, limit: 200 });
  const names = Object.fromEntries(listProjects({ includeDone: true }).map((p) => [p.slug, p.name]));
  const href = (k?: string) => {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (k) sp.set("kind", k);
    if (project) sp.set("project", project);
    const s = sp.toString();
    return s ? `/timeline?${s}` : "/timeline";
  };

  const chip = (on: boolean) =>
    clsx(
      "inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors pointer-coarse:h-9",
      on ? "bg-accent-fill text-accent-ink" : "bg-panel-2 text-ink-2 hover:bg-panel-3 hover:text-ink",
    );

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-4">
        <PageTitle>{t("timeline")}</PageTitle>
        <form className="relative max-w-xl">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
          <input
            name="q"
            type="search"
            defaultValue={q}
            placeholder={t("search")}
            aria-label={t("search")}
            className="h-8 w-full rounded-lg bg-panel-2 pr-3 pl-8 text-[14px] text-ink placeholder:text-ink-3 pointer-coarse:h-10"
          />
          {kind && <input type="hidden" name="kind" value={kind} />}
          {project && <input type="hidden" name="project" value={project} />}
        </form>
        {/* Filter by kind: one selected capsule, as the filter bar in Mail. */}
        <nav aria-label={t("timeline")} className="flex flex-wrap gap-1.5">
          <Link href={href()} aria-current={!kind ? "page" : undefined} className={chip(!kind)}>
            {t("all")}
          </Link>
          {KINDS.map((k) => {
            const Icon = KIND_ICON[k];
            return (
              <Link key={k} href={href(k)} aria-current={kind === k ? "page" : undefined} className={chip(kind === k)}>
                <Icon className={clsx("size-3.5", kind === k ? "" : "text-ink-3")} aria-hidden />
                {capitalize(k)}
              </Link>
            );
          })}
        </nav>
      </header>
      {items.length ? (
        <ContextFeed items={items} projectNames={names} entities={entitiesForContext(items.map((i) => i.id))} />
      ) : (
        <Empty>{q || kind || project ? t("nothing") : t("noContext")}</Empty>
      )}
    </div>
  );
}
