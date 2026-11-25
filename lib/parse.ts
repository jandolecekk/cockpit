// Quick-add parsing: "Napsat Anně #website !1 @Anna zítra"
//   #project   project by slug or name prefix (anywhere)
//   !1 !2 !3   priority (anywhere)
//   @name      waiting on (anywhere; not @channel/@here/@everyone)
//   due date   only at the END of the input, so words in the title stay words:
//              dnes | zítra | pozítří | pondělí..neděle (pon, úte, stř, čtv, pát, sob, ned)
//              today | tomorrow | monday..sunday (mon..sun) | 27.11. | 27.11.2026 | 2026-11-27
// Pure function (no config access) so client components can show a live preview.

const DAY = 86400000;
const WEEKDAYS: Record<string, number> = {
  "neděle": 0, nedele: 0, ned: 0, "pondělí": 1, pondeli: 1, pon: 1, "úterý": 2, utery: 2, "úte": 2,
  "středa": 3, streda: 3, "stř": 3, "čtvrtek": 4, ctvrtek: 4, "čtv": 4, "pátek": 5, patek: 5, "pát": 5,
  sobota: 6, sob: 6,
  // "do pátku", "do čtvrtka" …
  "pondělka": 1, "úterka": 2, "středy": 3, stredy: 3, "čtvrtka": 4, ctvrtka: 4, "pátku": 5, patku: 5, soboty: 6,
  // Short forms are safe here because a date is only read from the last word.
  po: 1, "út": 2, ut: 2, st: 3, "čt": 4, ct: 4, "pá": 5, pa: 5, so: 6, ne: 0,
  sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, wednesday: 3, wed: 3, thursday: 4, thu: 4,
  friday: 5, fri: 5, saturday: 6, sat: 6,
};
const NOT_PEOPLE = new Set(["channel", "here", "everyone"]);

function addDays(iso: string, n: number) {
  return new Date(Date.parse(iso + "T12:00:00Z") + n * DAY).toISOString().slice(0, 10);
}

function validDate(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/** A due date from one token, or null. */
function dateToken(w: string, today: string): string | null {
  // "do" / "by" before the date is allowed by the caller.
  if (w === "dnes" || w === "today") return today;
  if (w === "zítra" || w === "zitra" || w === "tomorrow") return addDays(today, 1);
  if (w === "pozítří" || w === "pozitri") return addDays(today, 2);
  if (w in WEEKDAYS) {
    const now = new Date(today + "T12:00:00Z").getUTCDay();
    return addDays(today, (WEEKDAYS[w] - now + 7) % 7 || 7);
  }
  const dm = w.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})?$/);
  if (dm) {
    const y = dm[3] ? Number(dm[3]) : Number(today.slice(0, 4));
    let iso = validDate(y, Number(dm[2]), Number(dm[1]));
    if (iso && !dm[3] && iso < today) iso = validDate(y + 1, Number(dm[2]), Number(dm[1]));
    return iso;
  }
  const ymd = w.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd) return validDate(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
  return null;
}

export type ParsedTask = { title: string; project?: string; priority?: number; due?: string; waiting_on?: string };

export function parseQuickAdd(input: string, projects: { slug: string; name: string }[], today: string): ParsedTask {
  const out: ParsedTask = { title: "" };
  const words: string[] = [];
  for (const raw of input.trim().split(/\s+/).filter(Boolean)) {
    const w = raw.toLowerCase();
    if (raw.startsWith("#") && raw.length > 1 && !out.project) {
      const q = w.slice(1);
      const p =
        projects.find((x) => x.slug.toLowerCase() === q) ||
        projects.find((x) => x.slug.toLowerCase().startsWith(q) || x.name.toLowerCase().startsWith(q));
      if (p) {
        out.project = p.slug;
        continue;
      }
    }
    if (/^![123]$/.test(w) && !out.priority) {
      out.priority = Number(w[1]);
      continue;
    }
    if (/^@[\p{L}][\p{L}\p{N}._-]*$/u.test(raw) && !NOT_PEOPLE.has(w.slice(1)) && !out.waiting_on) {
      out.waiting_on = raw.slice(1);
      continue;
    }
    words.push(raw);
  }
  // Due date: the last word (optionally preceded by "do"/"by"/"v"/"on").
  if (words.length > 1) {
    const due = dateToken(words[words.length - 1].toLowerCase(), today);
    if (due) {
      out.due = due;
      words.pop();
      if (words.length > 1 && /^(do|by|v|ve|on)$/i.test(words[words.length - 1])) words.pop();
    }
  }
  out.title = words.join(" ");
  return out;
}
