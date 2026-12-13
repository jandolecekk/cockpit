// The text filter on the Tasks page: what of a task is searched, and the match itself. Pure, so
// the server (which builds the index of the rows it renders) and the board (a client component)
// agree. It narrows what the page already shows; searching the database is the palette's job.
import { matchesQuery } from "./entity-edit.ts";

/** Notes are searched up to this many characters, so the index sent with the page stays small. */
export const FILTER_NOTES_CHARS = 2000;

type Searchable = { title: string; notes?: string | null; waiting_on?: string | null };

/** The searched text of a task: its title, its notes and who it waits on. */
export function taskFilterText(task: Searchable): string {
  return [task.title, (task.notes || "").slice(0, FILTER_NOTES_CHARS), task.waiting_on || ""].filter(Boolean).join("\n");
}

/** id → searched text, for the rows a page renders. */
export function taskFilterIndex(tasks: (Searchable & { id: number })[]): Record<number, string> {
  return Object.fromEntries(tasks.map((x) => [x.id, taskFilterText(x)]));
}

/** Every typed word must be in the text, case and accents ignored; an empty filter matches all. */
export function taskMatches(query: string, text: string): boolean {
  return matchesQuery(query, text);
}
