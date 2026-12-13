import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { ArrowDown, ArrowUp, Search } from "lucide-react";
import { entitiesForContext, listContextPage, listProjects } from "@/lib/db";
import { t } from "@/lib/i18n";
import { ContextFeed } from "@/components/ContextFeed";
import { Empty, KIND_ICON, PageTitle } from "@/components/ui";
import { capitalize } from "@/lib/format";

const KINDS = ["session", "meeting", "slack", "email", "decision", "note", "commit"];
// One page: enough to scroll a few days, small enough that the page stays light as the context grows.
const PAGE = 50;

export function generateMetadata(): Metadata {
  return { title: t("timeline") };
}

export default async function TimelinePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; kind?: string; project?: string; before?: string }>;
}) {
  const { q, kind, project, before } = await searchParams;
  const { items, older } = listContextPage({ q, kind, project, before }, PAGE);
  const names = Object.fromEntries(listProjects({ includeDone: true }).map((p) => [p.slug, p.name]));
  // Filter links start again from the newest; only the "Older" link carries a cursor.
  const href = (k?: string, cursor?: string) => {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (k) sp.set("kind", k);
    if (project) sp.set("project", project);
    if (cursor) sp.set("before", cursor);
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
      {before && (
        <Link href={href(kind)} className={clsx(chip(false), "self-start")}>
          <ArrowUp className="size-3.5 text-ink-3" aria-hidden />
          {t("timelineNewest")}
        </Link>
      )}
      {items.length ? (
        <>
          <ContextFeed items={items} projectNames={names} entities={entitiesForContext(items.map((i) => i.id))} />
          {older && (
            <Link href={href(kind, older)} className={clsx(chip(false), "self-center")}>
              <ArrowDown className="size-3.5 text-ink-3" aria-hidden />
              {t("timelineOlder")}
            </Link>
          )}
        </>
      ) : (
        <Empty>{q || kind || project ? t("nothing") : t("noContext")}</Empty>
      )}
    </div>
  );
}
