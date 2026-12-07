import Link from "next/link";
import clsx from "clsx";
import { Search } from "lucide-react";
import { entitiesForContext, listContext, listProjects } from "@/lib/db";
import { t } from "@/lib/i18n";
import { ContextFeed } from "@/components/ContextFeed";
import { Card, Empty, KIND_ICON } from "@/components/ui";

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

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-4 pt-1">
        <h1 className="text-[24px] leading-tight font-semibold">{t("timeline")}</h1>
        <form className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-3" />
          <input
            name="q"
            defaultValue={q}
            placeholder={t("search")}
            className="h-9 w-full rounded-md border border-line bg-panel-2 pr-4 pl-10 focus:bg-panel text-sm outline-none placeholder:text-ink-3 focus:border-line-strong"
          />
          {kind && <input type="hidden" name="kind" value={kind} />}
          {project && <input type="hidden" name="project" value={project} />}
        </form>
        <div className="flex flex-wrap gap-2">
          <Link
            href={href()}
            className={clsx(
              "rounded-full border px-2.5 py-0.5 text-[12px] font-medium transition-colors",
              !kind ? "border-accent bg-accent-soft text-accent" : "border-line text-ink-2 hover:border-line-strong hover:text-ink",
            )}
          >
            {t("all")}
          </Link>
          {KINDS.map((k) => {
            const Icon = KIND_ICON[k];
            return (
              <Link
                key={k}
                href={href(k)}
                className={clsx(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-medium transition-colors",
                  kind === k ? "border-accent bg-accent-soft text-accent" : "border-line text-ink-2 hover:border-line-strong hover:text-ink",
                )}
              >
                <Icon className="size-3.5" />
                {k}
              </Link>
            );
          })}
        </div>
      </header>
      <Card>
        {items.length ? <ContextFeed items={items} projectNames={names} entities={entitiesForContext(items.map((i) => i.id))} /> : <Empty>{q || kind || project ? t("nothing") : t("noContext")}</Empty>}
      </Card>
    </div>
  );
}
