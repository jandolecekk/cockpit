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
    | "sync_undo";
  value: string | null;
  old: string | null;
  /** For "triage planned": the date; for "status waiting": who. */
  detail: string | null;
};

/**
 * Events written by one change share a timestamp and an actor. Such a group reads as one thing:
 * - a follow-up action (got a reply, nudged, gave up) stands for its status, date and note lines;
 * - a triage decision stands for the status or date it set ("opened" and "seen" are no decision: left out);
 * - parking a task says who it waits on, instead of a second "waiting on" line;
 * - a note written with another change (Claude's evidence when it closes a task) is not listed apart;
 * - an undone sync (or the undo taken back) stands for the status it set.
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
    });
    const followUp = find("follow_up");
    if (followUp) {
      rows.push(row(followUp, followUp.new_value === "nudge" ? (find("due")?.new_value ?? null) : null));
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
  return rows;
}
