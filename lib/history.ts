// A task's history as the drawer shows it: one line per change, not one per column.
// Pure functions on plain data (no database), shared by the UI and the tests.
import type { TaskActor, TaskEvent } from "./db.ts";

export type HistoryRow = {
  id: number;
  ts: string;
  actor: TaskActor;
  /** What happened; the UI turns it into a sentence. */
  what:
    | "created"
    | "status"
    | "due"
    | "project"
    | "priority"
    | "waiting_on"
    | "title"
    | "note"
    | "triage"
    | "follow_up"
    | "drop_reason"
    | "sync_undo"
    | "recurrence"
    | "repeat";
  value: string | null;
  old: string | null;
  /** For "triage planned": the date; for "status waiting": who. */
  detail: string | null;
  /** On a line that dropped the task (dropped, dropped at triage, gave up): why, when a reason was given. */
  reason: string | null;
};

/**
 * Events written by one change share a timestamp and an actor. Such a group reads as one thing:
 * - a follow-up action (got a reply, nudged, gave up) stands for its status, date and note lines;
 * - a triage decision stands for the status or date it set ("opened" and "seen" are no decision: left out);
 * - parking a task says who it waits on, instead of a second "waiting on" line;
 * - a note written with another change (Claude's evidence when it closes a task) is not listed apart;
 * - an undone sync (or the undo taken back) stands for the status it set;
 * - a step of a series (created as the next occurrence, withdrawn, restored) stands for what it wrote.
 * The reason for a drop, given with it or picked right after, is no line of its own: it is shown
 * on the line that dropped the task ("Dropped: duplicate"), the newest reason when there are several.
 * Input and output are newest first.
 */
export function historyRows(events: TaskEvent[]): HistoryRow[] {
  const rows: HistoryRow[] = [];
  for (let i = 0; i < events.length; ) {
    let j = i + 1;
    while (j < events.length && events[j].ts === events[i].ts && events[j].actor === events[i].actor) j++;
    const group = events.slice(i, j);
    i = j;
    const find = (kind: TaskEvent["kind"]) => group.find((e) => e.kind === kind);
    const row = (e: TaskEvent, detail: string | null = null): HistoryRow => ({
      id: e.id,
      ts: e.ts,
      actor: e.actor,
      what: e.kind,
      value: e.new_value,
      old: e.old_value,
      detail,
      reason: null,
    });
    const followUp = find("follow_up");
    if (followUp) {
      rows.push(row(followUp, followUp.new_value === "nudge" ? (find("due")?.new_value ?? null) : null));
      for (const e of group) if (e.kind === "drop_reason") rows.push(row(e));
      continue;
    }
    const repeat = find("repeat");
    if (repeat) {
      rows.push(row(repeat, find("status")?.new_value ?? null));
      continue;
    }
    const syncUndo = find("sync_undo");
    if (syncUndo) {
      rows.push(row(syncUndo, find("status")?.new_value ?? null));
      continue;
    }
    const triage = find("triage");
    if (triage && triage.new_value !== "opened" && triage.new_value !== "seen") {
      rows.push(row(triage, triage.new_value === "planned" ? (find("due")?.new_value ?? null) : null));
      // Anything else changed in the same step (project, priority) is still listed.
      for (const e of group) if (!["triage", "status", "due", "note", "waiting_on"].includes(e.kind)) rows.push(row(e));
      continue;
    }
    const rest = group.filter((e) => e.kind !== "triage");
    const status = rest.find((e) => e.kind === "status");
    for (const e of rest) {
      if (e.kind === "note" && rest.length > 1) continue;
      if (e.kind === "waiting_on" && status) continue;
      if (e.kind === "status" && e.new_value === "waiting") rows.push(row(e, rest.find((x) => x.kind === "waiting_on")?.new_value ?? null));
      else rows.push(row(e));
    }
  }
  // Fold each reason into the drop it explains: the newest drop line written before it.
  const isDrop = (r: HistoryRow) =>
    (r.what === "status" && r.value === "dropped") || (r.what === "triage" && r.value === "dropped") || (r.what === "follow_up" && r.value === "giveup");
  const out: HistoryRow[] = [];
  const reasons = rows.filter((r) => r.what === "drop_reason").sort((a, b) => b.id - a.id);
  const folded = new Set<number>();
  for (const reason of reasons) {
    const drop = rows.filter((r) => isDrop(r) && r.id < reason.id).sort((a, b) => b.id - a.id)[0];
    // Reopened between the drop and the reason cannot happen (a reason needs a dropped task); a drop
    // beyond the loaded history leaves the reason as its own line.
    if (!drop) continue;
    if (drop.reason === null) drop.reason = reason.value;
    folded.add(reason.id);
  }
  for (const r of rows) if (!folded.has(r.id)) out.push(r);
  return out;
}
