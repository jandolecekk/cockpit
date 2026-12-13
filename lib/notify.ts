// Which macOS notifications are due now. Plans over the database only; scripts/notify.ts delivers them
// and then saves the plan's state, so every notification shows once.
//
// Kinds (each can be turned off in cockpit.config.json → "notifications"):
//   sync         a /sync finished: new tasks to triage, tasks it closed, the brief
//   tasks        Claude added tasks outside a sync (batched, one notification per burst)
//   closed       Claude closed tasks with evidence outside a sync
//   morning      due today and overdue, new to triage, meetings
//   followups    waiting tasks whose follow-up date has come
//   due          Claude's tasks that became due today after the morning summary
//   afternoon    what is still due today
//   sync-missing working days: the morning /sync has not run
//   weekly       Fridays: the week in numbers, opens the weekly review
//   close-day    evening nudge to close the day (off by default; skipped once the day is closed)
import { getConfig, localDate, localHm, notifyConfig, type NotifyConfig } from "./config.ts";
import { addDays, mondayOf } from "./dates.ts";
import * as db from "./db.ts";
import type { Task } from "./db.ts";
import { closeDate, dayClosed, doneToday, leftToday } from "./day-close-db.ts";

export type NotifyKind =
  | "sync"
  | "tasks"
  | "closed"
  | "morning"
  | "followups"
  | "due"
  | "afternoon"
  | "sync-missing"
  | "weekly"
  | "close-day";

export type Note = { kind: NotifyKind; title: string; subtitle?: string; body: string; path: string };
export type Plan = { notes: Note[]; state: Record<string, string> };

const KEY = {
  task: "notify.task_cursor", // highest task id already looked at
  closed: "notify.closed_cursor", // ISO time closes were last looked at
  sync: "notify.sync_cursor", // last sync run already announced
  due: "notify.due_seen", // {"date": "YYYY-MM-DD", "ids": [..]}: due tasks already announced today
  sent: (kind: NotifyKind) => `notify.sent.${kind}`, // date a scheduled notification last went out
};

/** New tasks wait until Claude has been quiet this long, so a burst becomes one notification (checked every 30 s, they come 1–1.5 minutes after the last one). */
export const SETTLE_MS = 60 * 1000;
/** A scheduled notification still goes out this long after its time (the Mac was asleep). */
const CATCH_UP_MIN = 180;
const MAX_LINES = 4;

// ---------- texts ----------

const pl = (n: number, one: string, few: string, many: string) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many);

const TEXT = {
  en: {
    tasks: (n: number) => `${n} ${n === 1 ? "task" : "tasks"}`,
    newTask: "New task from Claude",
    newTasks: (n: number) => `Claude added ${n} tasks`,
    syncDone: "Sync done",
    toTriage: (n: number) => `${n} new to triage`,
    closedN: (n: number) => `${n} closed`,
    briefReady: "the morning brief is ready",
    nothingNew: "Nothing new to triage",
    closedOne: "Claude closed a task",
    closedMany: (n: number) => `Claude closed ${n} tasks`,
    today: (n: number) => `Today: ${n} ${n === 1 ? "task" : "tasks"}`,
    todayNone: "Nothing due today",
    overdue: (n: number) => `${n} overdue`,
    meetings: (n: number) => `${n} ${n === 1 ? "meeting" : "meetings"}`,
    followups: (n: number) => (n === 1 ? "Time to follow up" : `Time to follow up on ${n} things`),
    days: (n: number) => (n === 1 ? "1 day" : `${n} days`),
    dueNew: (n: number) => (n === 1 ? "Now due today" : `Now due today: ${n} tasks`),
    afternoon: (n: number) => `Still due today: ${n} ${n === 1 ? "task" : "tasks"}`,
    syncMissing: "The morning sync has not run",
    syncLast: (d: string) => `Last sync ${d}. Run /sync in Claude Code or scripts/run_sync.sh.`,
    syncNever: "No sync yet. Run /sync in Claude Code inside the cockpit folder.",
    weekly: "Your week in the cockpit",
    weeklyBody: (done: number, added: number, open: number) =>
      `${done} done · ${added} added · ${open} open. Open the weekly review.`,
    closeDay: "Close the day",
    closeDayBody: (done: number, left: number) =>
      `${done} done today${left ? ` · ${left} still due: move ${left === 1 ? "it" : "them"} or let ${left === 1 ? "it" : "them"} go` : ""}. Two minutes.`,
    more: (n: number) => `and ${n} more`,
  },
  cs: {
    tasks: (n: number) => `${n} ${pl(n, "task", "tasky", "tasků")}`,
    newTask: "Nový task od Clauda",
    newTasks: (n: number) => `Claude přidal ${n} ${pl(n, "task", "tasky", "tasků")}`,
    syncDone: "Sync hotový",
    toTriage: (n: number) => `${n} ${pl(n, "nový", "nové", "nových")} k roztřídění`,
    closedN: (n: number) => `${n} ${pl(n, "uzavřený", "uzavřené", "uzavřených")}`,
    briefReady: "ranní brief je připravený",
    nothingNew: "Nic nového k roztřídění",
    closedOne: "Claude uzavřel task",
    closedMany: (n: number) => `Claude uzavřel ${n} ${pl(n, "task", "tasky", "tasků")}`,
    today: (n: number) => `Dnes: ${n} ${pl(n, "task", "tasky", "tasků")}`,
    todayNone: "Dnes nic s termínem",
    overdue: (n: number) => `${n} po termínu`,
    meetings: (n: number) => `${n} ${pl(n, "meeting", "meetingy", "meetingů")}`,
    followups: (n: number) => (n === 1 ? "Čas připomenout se" : `Čas připomenout se: ${n} ${pl(n, "věc", "věci", "věcí")}`),
    days: (n: number) => `${n} ${pl(n, "den", "dny", "dní")}`,
    dueNew: (n: number) => (n === 1 ? "Nově na dnes" : `Nově na dnes: ${n} ${pl(n, "task", "tasky", "tasků")}`),
    afternoon: (n: number) => `Ještě na dnes: ${n} ${pl(n, "task", "tasky", "tasků")}`,
    syncMissing: "Ranní sync dnes neproběhl",
    syncLast: (d: string) => `Poslední sync ${d} Spusť /sync v Claude Code nebo scripts/run_sync.sh.`,
    syncNever: "Zatím žádný sync. Spusť /sync v Claude Code ve složce cockpitu.",
    weekly: "Tvůj týden v cockpitu",
    weeklyBody: (done: number, added: number, open: number) =>
      `Hotovo ${done} · přidáno ${added} · otevřeno ${open}. Otevři týdenní přehled.`,
    closeDay: "Uzavři den",
    closeDayBody: (done: number, left: number) => `Dnes hotovo ${done}${left ? ` · zbývá ${left}: přesuň, nebo pusť` : ""}. Dvě minuty.`,
    more: (n: number) => `a ${n} ${pl(n, "další", "další", "dalších")}`,
  },
};

const text = () => TEXT[getConfig().language === "cs" ? "cs" : "en"];

function bullets(lines: string[]): string {
  const shown = lines.slice(0, MAX_LINES).map((l) => `• ${l}`);
  if (lines.length > MAX_LINES) shown.push(text().more(lines.length - MAX_LINES));
  return shown.join("\n");
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  const cs = getConfig().language === "cs";
  return d.toLocaleDateString(cs ? "cs-CZ" : "en-GB", {
    timeZone: getConfig().timezone,
    day: "numeric",
    month: cs ? "numeric" : "short",
  });
}

// ---------- time helpers ----------

const toMin = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + (m || 0);
};

/** Inside [from, to), wrapping over midnight when from > to. */
export function inQuiet(hm: string, quiet: NotifyConfig["quietHours"]): boolean {
  if (!quiet) return false;
  const [from, to, t] = [toMin(quiet[0]), toMin(quiet[1]), toMin(hm)];
  return from <= to ? t >= from && t < to : t >= from || t < to;
}

const weekday = (date: string) => new Date(date + "T00:00:00Z").getUTCDay(); // 0 Sunday … 6 Saturday
const isWeekend = (date: string) => weekday(date) === 0 || weekday(date) === 6;

// ---------- the plan ----------

const OPEN = "status IN ('todo','doing','waiting')";

export function planNotifications(now: Date = new Date(), cfg: NotifyConfig = notifyConfig()): Plan {
  const conn = db.getDb();
  const L = text();
  const today = localDate(now);
  const hm = localHm(now);
  const notes: Note[] = [];
  const state: Record<string, string> = {};

  const maxId = Number((conn.prepare("SELECT COALESCE(MAX(id), 0) AS m FROM tasks").get() as { m: number }).m);
  const lastSync = db.getLastSync();

  // First run: start from here, never announce the whole backlog.
  const firstRun = db.getState(KEY.task) === null;
  // Closes are tracked by the tasks' own updated_at, never by this clock.
  const lastUpdate = (conn.prepare("SELECT COALESCE(MAX(updated_at), '') AS u FROM tasks").get() as { u: string }).u;
  if (firstRun) {
    state[KEY.task] = String(maxId);
    state[KEY.closed] = lastUpdate;
    state[KEY.sync] = String(lastSync?.id ?? 0);
  }
  if (inQuiet(hm, cfg.quietHours)) return { notes, state }; // held until the quiet hours end

  const dueSeen = (() => {
    try {
      const v = JSON.parse(db.getState(KEY.due) || "null") as { date: string; ids: number[] } | null;
      return v && v.date === today ? new Set(v.ids) : new Set<number>();
    } catch {
      return new Set<number>();
    }
  })();
  let dueChanged = false;
  const markDue = (ids: number[]) => {
    for (const id of ids) dueSeen.add(id);
    dueChanged = true;
  };

  // ----- events: tasks Claude added or closed, a finished sync -----
  if (!firstRun) {
    const taskCursor = Number(db.getState(KEY.task) || 0);
    const closedCursor = db.getState(KEY.closed) || lastUpdate;
    const syncCursor = Number(db.getState(KEY.sync) || 0);
    const added = conn
      // A next occurrence of a recurring task is no new task from Claude (recurs_from).
      .prepare(`SELECT * FROM tasks WHERE id > ? AND created_by = 'claude' AND recurs_from IS NULL AND ${OPEN} ORDER BY priority, id`)
      .all(taskCursor) as unknown as Task[];
    const closed = conn
      .prepare(
        // A status that came from undoing or redoing a sync is the user's own click, not a close by Claude.
        `SELECT * FROM tasks WHERE status IN ('done','dropped') AND updated_at > ? AND notes LIKE '%by Claude]%' AND NOT ${db.statusFromSyncUndo()} ORDER BY updated_at`,
      )
      .all(closedCursor) as unknown as Task[];
    const synced = lastSync && lastSync.id > syncCursor ? lastSync : null;
    const newest = [...added.map((t) => t.created_at), ...closed.map((t) => t.updated_at)].sort().at(-1);
    const settling = !synced && newest && now.getTime() - Date.parse(newest) < SETTLE_MS;

    if (!settling) {
      if (cfg.newTasks) {
        const evidence = (t: Task) =>
          (t.notes || "")
            .split("\n")
            .filter((l) => /^\[(done|dropped) \S+ by Claude\]/.test(l))
            .at(-1)
            ?.replace(/^\[[^\]]*\]\s*/, "") || "";
        if (synced) {
          // The whole sync, also what an earlier notification already showed while it ran.
          const activity = db.getSyncActivity(synced);
          const byId = <T extends { id: number }>(rows: T[]) => [...new Map(rows.map((r) => [r.id, r])).values()];
          const isOpen = (t: Task) => t.status === "todo" || t.status === "doing" || t.status === "waiting";
          const syncAdded = byId([...(activity?.created ?? []).filter(isOpen), ...added]);
          const syncClosed = byId([...(activity?.closed ?? []), ...closed]);
          const parts = [
            syncAdded.length ? L.toTriage(syncAdded.length) : L.nothingNew,
            ...(syncClosed.length ? [L.closedN(syncClosed.length)] : []),
            ...(db.getBrief(today) ? [L.briefReady] : []),
          ];
          notes.push({ kind: "sync", title: L.syncDone, subtitle: parts.join(" · "), body: bullets(syncAdded.map((t) => t.title)), path: "/" });
        } else {
          if (added.length === 1) {
            const t = added[0];
            notes.push({ kind: "tasks", title: L.newTask, subtitle: projectName(t.project), body: t.title, path: `/?task=${t.id}` });
          } else if (added.length > 1) {
            notes.push({ kind: "tasks", title: L.newTasks(added.length), body: bullets(added.map((t) => t.title)), path: "/" });
          }
          if (closed.length === 1) {
            const t = closed[0];
            notes.push({ kind: "closed", title: L.closedOne, subtitle: t.title, body: evidence(t), path: `/?task=${t.id}` });
          } else if (closed.length > 1) {
            notes.push({ kind: "closed", title: L.closedMany(closed.length), body: bullets(closed.map((t) => t.title)), path: "/" });
          }
        }
        markDue(added.filter((t) => t.due && t.due <= today).map((t) => t.id));
      }
      // Advance even when turned off, so turning it on later does not replay the backlog.
      state[KEY.task] = String(maxId);
      if (closed.length) state[KEY.closed] = closed.at(-1)!.updated_at;
      // Never backwards: after an undo the sync in effect is an older one, and a redo must not announce the run again.
      if (lastSync && lastSync.id > syncCursor) state[KEY.sync] = String(lastSync.id);
    }
  }

  // ----- scheduled summaries -----
  const isDue = (kind: NotifyKind, at: string | null, opts: { weekdaysOnly?: boolean; day?: number } = {}) => {
    if (!at) return false;
    if (opts.day !== undefined ? weekday(today) !== opts.day : (opts.weekdaysOnly || !cfg.weekends) && isWeekend(today)) return false;
    if (db.getState(KEY.sent(kind)) === today) return false;
    const t = toMin(hm);
    return t >= toMin(at) && t < toMin(at) + CATCH_UP_MIN;
  };
  const sent = (kind: NotifyKind) => (state[KEY.sent(kind)] = today);
  const dueOpen = () => db.getToday(today).dueToday;

  if (isDue("morning", cfg.morningAt)) {
    sent("morning");
    const t = db.getToday(today);
    const overdue = t.dueToday.filter((x) => x.due! < today).length;
    const sub = [
      ...(overdue ? [L.overdue(overdue)] : []),
      ...(t.fresh.length ? [L.toTriage(t.fresh.length)] : []),
      ...(t.events.length ? [L.meetings(t.events.length)] : []),
    ];
    if (t.dueToday.length || sub.length)
      notes.push({
        kind: "morning",
        title: t.dueToday.length ? L.today(t.dueToday.length) : L.todayNone,
        subtitle: sub.join(" · ") || undefined,
        body: bullets(t.dueToday.map((x) => x.title)),
        path: "/",
      });
    markDue(t.dueToday.map((x) => x.id));
    const follow = t.waiting.filter((w) => w.due && w.due <= today);
    if (follow.length) {
      const days = (w: Task) => Math.max(0, Math.round((now.getTime() - Date.parse(w.updated_at)) / 864e5));
      notes.push({
        kind: "followups",
        title: L.followups(follow.length),
        body: bullets(follow.map((w) => `${w.waiting_on ? `${w.waiting_on}: ` : ""}${w.title} (${L.days(days(w))})`)),
        path: follow.length === 1 ? `/?task=${follow[0].id}` : "/",
      });
    }
  }

  // Claude's tasks that became due today after the morning summary went out.
  const morningDone = !cfg.morningAt || state[KEY.sent("morning")] === today || db.getState(KEY.sent("morning")) === today;
  if (cfg.dueChanges && morningDone) {
    const fresh = dueOpen().filter((t) => t.created_by === "claude" && !dueSeen.has(t.id));
    if (fresh.length)
      notes.push({
        kind: "due",
        title: L.dueNew(fresh.length),
        body: bullets(fresh.map((t) => t.title)),
        path: fresh.length === 1 ? `/?task=${fresh[0].id}` : "/",
      });
    markDue(fresh.map((t) => t.id));
  }

  if (isDue("afternoon", cfg.afternoonAt)) {
    sent("afternoon");
    const left = dueOpen();
    if (left.length) notes.push({ kind: "afternoon", title: L.afternoon(left.length), body: bullets(left.map((t) => t.title)), path: "/" });
  }

  if (isDue("sync-missing", cfg.syncCheckAt, { weekdaysOnly: true })) {
    sent("sync-missing");
    // A sync the user undid still ran that day: only the next sync's window ignores it.
    const lastRun = db.getLastSyncRun();
    const lastDay = lastRun ? localDate(new Date(lastRun.started_at)) : null;
    if (lastDay !== today)
      notes.push({
        kind: "sync-missing",
        title: L.syncMissing,
        body: lastRun ? L.syncLast(shortDate(lastRun.started_at)) : L.syncNever,
        path: "/",
      });
  }

  if (isDue("weekly", cfg.weeklyReviewAt, { day: 5 })) {
    sent("weekly");
    const monday = mondayOf(today);
    const since = `${monday}T00:00:00.000Z`;
    const count = (sql: string, ...p: string[]) => Number((conn.prepare(sql).get(...p) as { c: number }).c);
    const done = count("SELECT COUNT(*) AS c FROM tasks WHERE status = 'done' AND done_at >= ?", since);
    const added = count("SELECT COUNT(*) AS c FROM tasks WHERE recurs_from IS NULL AND created_at >= ? AND created_at < ?", since, `${addDays(monday, 7)}T00:00:00.000Z`);
    const open = count(`SELECT COUNT(*) AS c FROM tasks WHERE ${OPEN}`);
    notes.push({ kind: "weekly", title: L.weekly, body: L.weeklyBody(done, added, open), path: "/review" });
  }

  if (isDue("close-day", cfg.closeDayAt)) {
    sent("close-day");
    // The day being closed: before 04:00 that is still yesterday, as on the page.
    const day = closeDate(now);
    if (!dayClosed(day))
      notes.push({ kind: "close-day", title: L.closeDay, body: L.closeDayBody(doneToday(day).length, leftToday(day).length), path: "/close" });
  }

  if (dueChanged) state[KEY.due] = JSON.stringify({ date: today, ids: [...dueSeen] });
  return { notes, state };
}

function projectName(slug: string | null): string | undefined {
  if (!slug) return undefined;
  return db.getProject(slug)?.name || slug;
}

/** Save what a plan sent; call after delivering its notes. */
export function commitPlan(plan: Plan) {
  for (const [k, v] of Object.entries(plan.state)) db.setState(k, v);
}

/** One example of every kind, with made-up content, to see how they look. */
export function sampleNotes(): Note[] {
  const L = text();
  const cs = getConfig().language === "cs";
  const titles = cs
    ? ["Poslat nabídku do pátku", "Projít feedback z pilotu", "Odpovědět na review", "Nachystat demo"]
    : ["Send the proposal by Friday", "Go through the pilot feedback", "Answer the review", "Prepare the demo"];
  return [
    { kind: "sync", title: L.syncDone, subtitle: [L.toTriage(3), L.closedN(2), L.briefReady].join(" · "), body: bullets(titles.slice(0, 3)), path: "/" },
    { kind: "tasks", title: L.newTask, subtitle: "Website", body: titles[0], path: "/" },
    { kind: "closed", title: L.closedOne, subtitle: titles[2], body: cs ? "Commit a1b2c3 v repu website" : "Commit a1b2c3 in the website repo", path: "/" },
    { kind: "morning", title: L.today(3), subtitle: [L.overdue(1), L.toTriage(3), L.meetings(4)].join(" · "), body: bullets(titles.slice(0, 3)), path: "/" },
    { kind: "followups", title: L.followups(1), body: bullets([`Alex: ${titles[1]} (${L.days(4)})`]), path: "/" },
    { kind: "due", title: L.dueNew(1), body: bullets([titles[3]]), path: "/" },
    { kind: "afternoon", title: L.afternoon(2), body: bullets(titles.slice(0, 2)), path: "/" },
    { kind: "sync-missing", title: L.syncMissing, body: L.syncLast(shortDate(new Date(Date.now() - 864e5).toISOString())), path: "/" },
    { kind: "weekly", title: L.weekly, body: L.weeklyBody(12, 9, 23), path: "/review" },
    { kind: "close-day", title: L.closeDay, body: L.closeDayBody(5, 2), path: "/close" },
  ];
}
