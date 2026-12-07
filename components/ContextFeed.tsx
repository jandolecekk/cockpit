import { Activity, ChevronRight } from "lucide-react";
import { resumeCommand, type ContextItem } from "@/lib/db";
import { t } from "@/lib/i18n";
import { CopyCommand } from "./CopyCommand";
import { localDate, localTime } from "@/lib/config";
import { dayHeading } from "@/lib/format";
import { KIND_ICON, Markdown, ProjectChip, ProjectDot } from "./ui";
import { EntityChip } from "./EntityBits";

// A session item's source_ref: "<session uuid>@<date>".
const SESSION_REF = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(@|$)/i;

export function ContextFeed({
  items,
  showProject = true,
  projectNames,
  entities,
  hideEntity,
}: {
  items: ContextItem[];
  showProject?: boolean;
  projectNames?: Record<string, string>;
  entities?: Record<number, { id: number; kind: string; name: string }[]>;
  hideEntity?: number;
}) {
  const groups = new Map<string, ContextItem[]>();
  for (const item of items) {
    const day = localDate(new Date(item.ts));
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day)!.push(item);
  }
  return (
    <div className="flex flex-col gap-5">
      {[...groups].map(([day, list]) => (
        <div key={day}>
          <h3 className="mb-1 text-[14px] font-semibold text-ink">{dayHeading(day)}</h3>
          <ul className="flex flex-col">
            {list.map((c) => {
              const Icon = KIND_ICON[c.kind] || Activity;
              const tags = (entities?.[c.id] || []).filter((e) => e.id !== hideEntity);
              const topics = tags.filter((e) => e.kind === "topic");
              return (
                <li key={c.id} className="border-b border-line last:border-0">
                  <details className="group py-2">
                    <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
                      <Icon className="size-4 shrink-0 text-ink-3" />
                      <span className="min-w-0 flex-1 truncate text-[14px]">{c.title}</span>
                      {topics.length > 0 && (
                        <span className="hidden shrink-0 text-[12px] text-accent xl:inline">
                          {topics
                            .slice(0, 2)
                            .map((tp) => `#${tp.name}`)
                            .join(" ")}
                        </span>
                      )}
                      {showProject && c.project && (
                        <>
                          {/* Narrow screens: just the project's colour, so the title keeps the room. */}
                          <span className="flex shrink-0 sm:hidden" title={projectNames?.[c.project] ?? c.project}>
                            <ProjectDot slug={c.project} />
                          </span>
                          <span className="hidden max-w-48 min-w-0 shrink sm:flex">
                            <ProjectChip slug={c.project} name={projectNames?.[c.project]} />
                          </span>
                        </>
                      )}
                      <span className="clock w-11 shrink-0 text-right text-[11.5px] text-ink-3">{localTime(c.ts)}</span>
                      <ChevronRight className="size-3.5 shrink-0 text-ink-3 transition group-open:rotate-90" />
                    </summary>
                    <div className="mt-2 mb-1 ml-7 flex flex-col gap-2">
                      {c.body && <Markdown className="text-[13px]">{c.body}</Markdown>}
                      {tags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {tags.map((e) => (
                            <EntityChip key={e.id} id={e.id} kind={e.kind} name={e.name} />
                          ))}
                        </div>
                      )}
                      {((!entities && c.people) || c.source_ref) && (
                        <p className="text-xs text-ink-3">
                          {!entities && c.people}
                          {!entities && c.people && c.source_ref ? " · " : ""}
                          {c.source_ref &&
                            (c.source_ref.startsWith("http") ? (
                              <a href={c.source_ref} target="_blank" className="underline underline-offset-2 hover:text-ink">
                                source
                              </a>
                            ) : c.kind === "session" && SESSION_REF.test(c.source_ref) ? (
                              <CopyCommand
                                command={resumeCommand(c.source_ref.match(SESSION_REF)![1], c.project)}
                                label={t("resume")}
                                copied={t("copied")}
                                className="align-middle"
                              />
                            ) : (
                              <span className="font-mono">{c.source_ref.slice(0, 40)}</span>
                            ))}
                        </p>
                      )}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
