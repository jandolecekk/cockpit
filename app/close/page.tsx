import type { Metadata } from "next";
import Link from "next/link";
import { Check, ChevronLeft } from "lucide-react";
import { carryAll, closeTheDay } from "@/app/actions";
import { CarryRow, DoneList } from "@/components/CloseDay";
import { quietButton } from "@/components/styles";
import { TriageKeys } from "@/components/TriageKeys";
import { Card, Empty, PageTitle } from "@/components/ui";
import { localTime } from "@/lib/config";
import { addDays, fmtDate } from "@/lib/dates";
import { CLOSE_NOTE_MAX } from "@/lib/day-close";
import { carryTarget, closeDate, closeNote, dayClosed, doneToday, leftToday } from "@/lib/day-close-db";
import { listProjects } from "@/lib/db";
import { capitalize } from "@/lib/format";
import { locale, t } from "@/lib/i18n";
import { shortcutHint } from "@/lib/shortcuts";

export function generateMetadata(): Metadata {
  return { title: t("closeDay") };
}

/**
 * Close the day, in the order of an evening: what got done (read-only), what is left over (move
 * it or let it go), an optional line about the day. One page, every button saves at once, so
 * leaving half-way keeps what was done. See docs/design.md, "Close the day".
 */
export default function CloseDayPage() {
  // The day being closed: before 04:00 that is still yesterday (lib/day-close.ts).
  const today = closeDate();
  // "Tomorrow" skips the weekend when weekends are off; then the button names the day it means.
  const target = carryTarget(today);
  const weekday = fmtDate(target, locale(), { weekday: "long" });
  const isTomorrow = target === addDays(today, 1);
  const tomorrowLabel = isTomorrow ? t("snooze") : capitalize(weekday);
  const allLabel = isTomorrow ? t("closeAllTomorrow") : t("closeAllTo").replace("{day}", locale().startsWith("cs") ? weekday : capitalize(weekday));
  const done = doneToday(today);
  const left = leftToday(today);
  const closed = dayClosed(today);
  const note = closeNote(today);
  const names = Object.fromEntries(listProjects({ includeDone: true }).map((p) => [p.slug, p.name]));

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <header className="max-w-[72ch]">
        <p className="text-[13px] text-ink-3">
          <Link href="/" className="inline-flex items-center gap-0.5 rounded text-accent hover:underline pointer-coarse:py-2">
            <ChevronLeft className="size-3.5" aria-hidden />
            {t("today")}
          </Link>
          <span aria-hidden> · </span>
          {capitalize(fmtDate(today, locale(), { weekday: "long", day: "numeric", month: "long" }))}
        </p>
        <PageTitle className="mt-0.5">{t("closeDay")}</PageTitle>
        <p className="mt-2 text-[15px] leading-[22px] text-ink-2">{t("closeDayLead")}</p>
        {closed && (
          <p className="mt-2 flex items-center gap-1.5 text-[13px] text-ink-3">
            <Check className="size-3.5 text-ok" strokeWidth={2.5} aria-hidden />
            {t("dayClosed")}
            <span aria-hidden>·</span>
            <span className="tabular-nums">{localTime(closed.at)}</span>
          </p>
        )}
      </header>

      <Card title={`1. ${t("closeDone")}`} count={done.length}>
        {done.length ? <DoneList tasks={done} projectNames={names} /> : <Empty>{t("closeDoneNone")}</Empty>}
      </Card>

      <Card
        title={`2. ${t("closeLeft")}`}
        count={left.length}
        action={
          left.length > 1 ? (
            <form action={carryAll}>
              <button className={quietButton}>{allLabel}</button>
            </form>
          ) : undefined
        }
      >
        {left.length ? (
          <>
            <TriageKeys>
              <ul className="flex flex-col">
                {left.map((task) => (
                  <CarryRow key={task.id} task={task} today={today} tomorrowLabel={tomorrowLabel} projectNames={names} />
                ))}
              </ul>
            </TriageKeys>
            <p className="hidden pt-1.5 text-[11px] text-ink-3 pointer-fine:block">{shortcutHint("close", t)}</p>
          </>
        ) : (
          <Empty>{t("closeLeftNone")}</Empty>
        )}
      </Card>

      <Card title={`3. ${t("closeNote")}`}>
        <form action={closeTheDay} className="flex flex-col gap-3 pt-1">
          <input
            name="note"
            type="text"
            maxLength={CLOSE_NOTE_MAX}
            defaultValue={note?.title ?? ""}
            placeholder={t("closeNotePlaceholder")}
            aria-label={t("closeNote")}
            aria-describedby="close-note-hint"
            autoComplete="off"
            className="h-8 w-full rounded-lg bg-panel-2 px-3 text-[14px] text-ink placeholder:text-ink-3 pointer-coarse:h-10"
          />
          <p id="close-note-hint" className="text-[12px] leading-4 text-ink-3">
            {t("closeNoteHint")}
          </p>
          <div>
            <button className="inline-flex h-7 items-center rounded-md bg-accent-fill px-3 text-[13px] font-medium text-accent-ink transition hover:brightness-110 pointer-coarse:h-9">
              {closed ? t("closeSave") : t("closeDay")}
            </button>
          </div>
        </form>
      </Card>
    </div>
  );
}
