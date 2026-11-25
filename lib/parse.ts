// Quick-add parsing: "Napsat Anně #website zítra !1 @Anna"
//   #project   project by slug or name prefix
//   !1 !2 !3   priority
//   @name      waiting on (status becomes waiting)
//   dnes | zítra | pozítří | po/út/st/čt/pá/so/ne | today | tomorrow | mon..sun | 27.11. | 2026-11-27   due date

const DAY = 86400000;
const WEEKDAYS: Record<string, number> = {
  ne: 0, po: 1, "út": 2, ut: 2, st: 3, "čt": 4, ct: 4, "pá": 5, pa: 5, so: 6,
  sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6,
};

function addDays(iso: string, n: number) {
  return new Date(Date.parse(iso + "T12:00:00Z") + n * DAY).toISOString().slice(0, 10);
}

export type ParsedTask = { title: string; project?: string; priority?: number; due?: string; waiting_on?: string };

export function parseQuickAdd(input: string, projects: { slug: string; name: string }[], today: string): ParsedTask {
  const out: ParsedTask = { title: "" };
  const words: string[] = [];
  for (const raw of input.trim().split(/\s+/)) {
    const w = raw.toLowerCase();
    if (raw.startsWith("#") && raw.length > 1) {
      const q = w.slice(1);
      const p =
        projects.find((x) => x.slug.toLowerCase() === q) ||
        projects.find((x) => x.slug.toLowerCase().startsWith(q) || x.name.toLowerCase().startsWith(q));
      if (p) {
        out.project = p.slug;
        continue;
      }
    }
    if (/^![123]$/.test(w)) {
      out.priority = Number(w[1]);
      continue;
    }
    if (raw.startsWith("@") && raw.length > 1) {
      out.waiting_on = raw.slice(1);
      continue;
    }
    if (!out.due) {
      if (w === "dnes" || w === "today") { out.due = today; continue; }
      if (w === "zítra" || w === "zitra" || w === "tomorrow") { out.due = addDays(today, 1); continue; }
      if (w === "pozítří" || w === "pozitri") { out.due = addDays(today, 2); continue; }
      if (w in WEEKDAYS) {
        const now = new Date(today + "T12:00:00Z").getUTCDay();
        const diff = (WEEKDAYS[w] - now + 7) % 7 || 7;
        out.due = addDays(today, diff);
        continue;
      }
      const dm = w.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})?$/);
      if (dm) {
        const year = dm[3] ? Number(dm[3]) : Number(today.slice(0, 4));
        let iso = `${year}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}`;
        if (!dm[3] && iso < today) iso = `${year + 1}${iso.slice(4)}`;
        out.due = iso;
        continue;
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(w)) { out.due = w; continue; }
    }
    words.push(raw);
  }
  out.title = words.join(" ");
  return out;
}
