// The text filter on the Tasks page: what of a task is searched, and the match itself. Pure, so
// the server (which builds the index of the rows it renders) and the board (a client component)
// agree. It narrows what the page already shows; searching the database is the palette's job.
import type { Task } from "./db.ts";
import { foldText } from "./entity-edit.ts";

/**
 * Notes are searched up to this many characters. The index goes to the browser with the page and
 * again with every live refresh, so it holds the start of the notes, not the notes.
 */
export const FILTER_NOTES_CHARS = 300;

type Searchable = { title: string; notes?: string | null; waiting_on?: string | null };

/**
 * The searched text of a task, already folded (lower case, no accents): its title, who it waits
 * on and the start of its notes. Short fields first, so long notes never push them out.
 */
export function taskFilterText(task: Searchable): string {
  return foldText([task.title, task.waiting_on || "", (task.notes || "").slice(0, FILTER_NOTES_CHARS)].filter(Boolean).join("\n"));
}

/** id → searched text, for the rows a page renders. */
export function taskFilterIndex(tasks: (Searchable & { id: number })[]): Record<number, string> {
  return Object.fromEntries(tasks.map((x) => [x.id, taskFilterText(x)]));
}

/**
 * Every typed word must be in the text, case and accents ignored; an empty filter matches all.
 * `text` is what `taskFilterText` made: folded once on the server, not again on every key press.
 */
export function taskMatches(query: string, text: string): boolean {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  return words.every((w) => text.includes(w));
}

/** What a board card shows. The notes stay on the server: a card only marks that there are some. */
export type BoardTask = Pick<Task, "id" | "title" | "status" | "priority" | "reviewed" | "waiting_on" | "project" | "due" | "recurrence"> & { has_notes: boolean };

export function boardTasks(tasks: Task[]): BoardTask[] {
  return tasks.map((x) => ({
    id: x.id,
    title: x.title,
    status: x.status,
    priority: x.priority,
    reviewed: x.reviewed,
    waiting_on: x.waiting_on,
    project: x.project,
    due: x.due,
    recurrence: x.recurrence ?? null,
    has_notes: !!x.notes,
  }));
}
