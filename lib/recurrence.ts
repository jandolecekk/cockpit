// Recurring tasks: the rules and their date math on plain YYYY-MM-DD strings. No database, safe in
// client components. lib/db.ts creates the next occurrence when a recurring task is done.
import { addDays, isDate } from "./dates.ts";

export const RECURRENCES = ["daily", "weekdays", "weekly", "monthly", "yearly"] as const;
export type Recurrence = (typeof RECURRENCES)[number];

export const isRecurrence = (v: unknown): v is Recurrence => typeof v === "string" && (RECURRENCES as readonly string[]).includes(v);

/** The i18n key of a rule's name ("Weekly"), for the drawer and the row glyph. */
export const RECURRENCE_LABEL = {
  daily: "repeatDaily",
  weekdays: "repeatWeekdays",
  weekly: "repeatWeekly",
  monthly: "repeatMonthly",
  yearly: "repeatYearly",
} as const satisfies Record<Recurrence, string>;

const isWeekend = (d: string) => {
  const dow = new Date(d + "T00:00:00Z").getUTCDay();
  return dow === 0 || dow === 6;
};

const lastDayOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate(); // month 0-based

/**
 * `months` months after `date`, on the given day of the month (default: the date's own), clamped
 * to the month's last day: 31 Jan + 1 month = 28 Feb (29 in a leap year).
 */
export function addMonths(date: string, months: number, day = Number(date.slice(8, 10))): string {
  const total = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + months;
  const year = Math.floor(total / 12);
  const month = total - year * 12;
  const d = Math.min(day, lastDayOfMonth(year, month));
  return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** The first date of the rule strictly after `date`. */
function stepAfter(rule: Recurrence, date: string): string {
  switch (rule) {
    case "daily":
      return addDays(date, 1);
    case "weekdays": {
      let d = addDays(date, 1);
      while (isWeekend(d)) d = addDays(d, 1);
      return d;
    }
    case "weekly":
      return addDays(date, 7);
    case "monthly":
      return addMonths(date, 1);
    case "yearly":
      return addMonths(date, 12);
  }
}

/** A real calendar date (isDate lets 2026-02-30 through: Date.parse rolls it over). */
const realDate = (d: string | null): d is string => isDate(d) && addDays(d, 0) === d;

/**
 * Due date of the next occurrence of a recurring task that is done now (`today` in the user's
 * timezone). Always after today: ticking off an overdue daily task brings it back tomorrow.
 * With a due date: the rule's next date after it (monthly and yearly keep its day of the month,
 * clamped to the month's last day; weekdays skip Saturday and Sunday); if that is not after today,
 * the rule's first date after today, counted from the due date (a weekly task due on Mondays stays
 * on Mondays). Without a due date, or with one that is not a real date: the rule's first date
 * after today.
 */
export function nextDue(rule: Recurrence, due: string | null, today: string): string {
  if (!realDate(due)) return stepAfter(rule, today);
  const next = stepAfter(rule, due);
  if (next > today) return next;
  switch (rule) {
    case "daily":
    case "weekdays":
      return stepAfter(rule, today);
    case "weekly": {
      const days = Math.round((Date.parse(today + "T00:00:00Z") - Date.parse(due + "T00:00:00Z")) / 86400000);
      return addDays(due, (Math.floor(days / 7) + 1) * 7);
    }
    case "monthly":
    case "yearly": {
      // Count from the due date with its own day of the month, so 31 Jan rolls to 30 Apr, not 28 Apr.
      const step = rule === "monthly" ? 1 : 12;
      const day = Number(due.slice(8, 10));
      let k = Math.max(1, Math.floor(((Number(today.slice(0, 4)) - Number(due.slice(0, 4))) * 12 + Number(today.slice(5, 7)) - Number(due.slice(5, 7))) / step) - 1);
      let d = addMonths(due, k * step, day);
      while (d <= today) d = addMonths(due, ++k * step, day);
      return d;
    }
  }
}
