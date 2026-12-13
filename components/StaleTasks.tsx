import Link from "next/link";
import { fridayAhead } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { shortcutHint } from "@/lib/shortcuts";
import { DROP_ALL_DAYS, groupStale, staleHintCount } from "@/lib/stale";
import type { StaleTask } from "@/lib/stale-tasks";
import { DropAllStale } from "./StaleDrop";
import { TaskRow } from "./TaskRow";
import { TriageKeys } from "./TriageKeys";
import { ProjectDot, SectionTitle } from "./ui";

const fill = (text: string, n: number) => text.replace("{n}", String(n));

/**
 * Weekly review, "Old and undated": open tasks with no due date that nobody touched for more
 * than a week, longest untouched first under their project. Each row plans (Today / Tomorrow / By Friday) or drops; "Drop all
 * older than 30 days" asks first, with the count. Renders nothing when there are none.
 */
export function StaleTasks({ tasks, today, projectNames }: { tasks: StaleTask[]; today: string; projectNames: Record<string, string> }) {
  if (!tasks.length) return null;
  const veryOld = tasks.filter((x) => x.age > DROP_ALL_DAYS);
  const plan = { week: fridayAhead(today) !== null, drop: true };
  return (
    <section id="stale" className="scroll-mt-20" aria-labelledby="stale-title">
      <header className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2 pb-1">
        <SectionTitle count={tasks.length}>
          <span id="stale-title">{t("staleTitle")}</span>
        </SectionTitle>
        {veryOld.length > 0 && (
          <div className="sm:ml-auto">
            <DropAllStale
              ids={veryOld.map((x) => x.id)}
              label={`${t("staleDropAll")} (${veryOld.length})`}
              question={fill(t("staleDropAllConfirm"), veryOld.length)}
              confirm={fill(t("staleDropAllYes"), veryOld.length)}
              cancel={t("cancel")}
            />
          </div>
        )}
      </header>
      <p className="max-w-[72ch] pb-3 text-[13px] leading-[18px] text-ink-3">{t("staleLead")}</p>
      <TriageKeys>
        <div className="flex flex-col gap-4">
          {groupStale(tasks).map((g) => {
            const name = g.slug ? projectNames[g.slug] || g.slug : t("noProject");
            return (
              <section key={g.slug ?? "-"} aria-label={name}>
                <h3 className="flex min-h-7 items-center gap-2 text-[13px] leading-[18px] font-semibold text-ink-2">
                  {g.slug ? (
                    <Link href={`/projects/${g.slug}`} className="flex min-w-0 items-center gap-3 rounded hover:text-accent">
                      <span aria-hidden className="grid w-[18px] shrink-0 place-items-center">
                        <ProjectDot slug={g.slug} className="size-2.5" />
                      </span>
                      <span className="truncate">{name}</span>
                    </Link>
                  ) : (
                    <span className="pl-[30px]">{name}</span>
                  )}
                  <span className="font-normal text-ink-3 tabular-nums">{g.tasks.length}</span>
                </h3>
                <ul className="flex flex-col">
                  {g.tasks.map((task) => (
                    <TaskRow key={task.id} task={task} showProject={false} plan={plan} age="idle" />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </TriageKeys>
      <p className="hidden pt-1.5 text-[11px] text-ink-3 pointer-fine:block">{shortcutHint("stale", t)}</p>
    </section>
  );
}

/** Today: one quiet line when enough undated tasks have sat for over a week, linking to the review. */
export function StaleHint({ count }: { count: number }) {
  const n = staleHintCount(count);
  if (!n) return null;
  return (
    <p className="-mt-4 text-[13px] leading-[18px] text-ink-3">
      {fill(t("staleHint"), n)}
      <span aria-hidden> · </span>
      <Link href="/review#stale" className="text-accent hover:underline pointer-coarse:py-2.5">
        {t("staleReview")}
      </Link>
    </p>
  );
}
