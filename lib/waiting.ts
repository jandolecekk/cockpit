// Quick actions for a waiting task whose follow-up date has come: got a reply, nudge again, give up.
// Pure functions on plain data (no database), so the app, the MCP server and the tests share them.
import { addWorkdays } from "./dates.ts";

/** Working days until the next follow-up after a nudge (as for a newly parked task). */
export const NUDGE_WORKDAYS = 3;

export type FollowUpAction = "reply" | "nudge" | "giveup";
export const FOLLOW_UP_ACTIONS: FollowUpAction[] = ["reply", "nudge", "giveup"];

type WaitingTask = { status: string; due: string | null; waiting_on: string | null; notes: string | null };

export type FollowUpPatch = {
  status?: "todo" | "dropped";
  due?: string;
  waiting_on?: null;
  notes: string;
  reviewed: 1;
};

/** A waiting task is due for a follow-up on its follow-up date (its due date) and after it. */
export function followUpDue(task: Pick<WaitingTask, "status" | "due">, today: string): boolean {
  return task.status === "waiting" && !!task.due && task.due <= today;
}

const append = (notes: string | null, line: string) => (notes ? `${notes}\n${line}` : line);

/**
 * The change one quick action makes. Every action leaves a dated line in the notes, so the
 * history of the follow-up stays with the task:
 * - reply: back to todo and due today (the answer is there, act on it); who we waited on is cleared.
 * - nudge: still waiting, next follow-up NUDGE_WORKDAYS working days from today.
 * - giveup: dropped (tasks are never deleted).
 */
export function followUpPatch(task: WaitingTask, action: FollowUpAction, today: string): FollowUpPatch {
  const who = task.waiting_on ? ` ${task.waiting_on}` : "";
  if (action === "reply") {
    return {
      status: "todo",
      due: today,
      waiting_on: null,
      notes: append(task.notes, `[reply ${today}] got a reply${who ? ` from${who}` : ""}`),
      reviewed: 1,
    };
  }
  if (action === "nudge") {
    const next = addWorkdays(today, NUDGE_WORKDAYS);
    return { due: next, notes: append(task.notes, `[nudged ${today}] next follow-up ${next}`), reviewed: 1 };
  }
  return {
    status: "dropped",
    notes: append(task.notes, `[dropped ${today}] gave up: no reply${who ? ` from${who}` : ""}`),
    reviewed: 1,
  };
}
