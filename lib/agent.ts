// "Work on it": the shell command that opens a coding agent on a task, and the link back from
// a session to its task. Pure functions on plain data (no database), shared by the app, the
// Stop hook and the tests.

/** The command that starts the agent. {prompt} is replaced by the task's prompt, quoted for the shell. */
export const DEFAULT_AGENT_COMMAND = "claude {prompt}";
export const DEFAULT_AGENT_NAME = "Claude";

/**
 * One shell word, whatever the text holds: inside single quotes the shell expands nothing
 * (no $(), no backticks, no variables), and a single quote itself is closed, escaped and reopened.
 */
export function shellQuote(x: string): string {
  return `'${x.replace(/'/g, `'\\''`)}'`;
}

/** A folder as an argument for cd: quoted, with a leading ~ left outside the quotes so it still expands. */
export function shellDir(dir: string): string {
  if (dir === "~") return "~";
  if (dir.startsWith("~/")) return `~/${shellQuote(dir.slice(2))}`;
  // A name that starts with a dash would be read as an option.
  return shellQuote(dir.startsWith("-") ? `./${dir}` : dir);
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
/** Control characters have no place in a prompt pasted into a terminal; line breaks stay. */
const clean = (s: string | null | undefined) =>
  (s || "")
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]/g, "")
    .trim();

export type PromptTask = { id: number; title: string; notes: string | null; source: string | null; source_ref: string | null; created_by: string };
export type PromptProject = { name: string; left_off: string | null; next_step: string | null } | null;

/** The opening prompt for a session on a task: the task, why it exists, where the project stands, and its cockpit id. */
export function taskPrompt(task: PromptTask, project: PromptProject = null): string {
  const lines = [`Work with me on this task: ${clean(task.title).replace(/\n+/g, " ")}`];
  const notes = clean(task.notes);
  if (notes) lines.push("", `Notes:\n${clip(notes, 1500)}`);
  const source = clean(task.source).replace(/\n+/g, " ");
  const ref = clean(task.source_ref).replace(/\n+/g, " ");
  if (source || ref)
    lines.push("", `Why it is here: ${task.created_by === "claude" ? "created by Claude" : "created by me"}${source ? ` from ${source}` : ""}${ref ? ` (${ref})` : ""}`);
  if (project) {
    const left = clean(project.left_off);
    const next = clean(project.next_step);
    if (left || next) {
      lines.push("", `Project ${clean(project.name)}:`);
      if (left) lines.push(`Where I left off: ${clip(left, 600)}`);
      if (next) lines.push(`Next step: ${clip(next, 300)}`);
    }
  }
  lines.push(
    "",
    `This is cockpit task #${task.id}. If the cockpit tools are available, set it to doing now, and when the work is finished close it with evidence.`,
  );
  return lines.join("\n");
}

/**
 * The whole command: cd into the project's folder (when it has one), then the agent with the prompt.
 * The template comes from the user's own config and is used as written; only the prompt and the
 * folder, which hold text from tasks and sources, are quoted. A template without {prompt} gets
 * the prompt appended.
 */
export function agentCommand(template: string | null | undefined, prompt: string, folder?: string | null): string {
  const tpl = typeof template === "string" && template.trim() ? template.trim() : DEFAULT_AGENT_COMMAND;
  const quoted = shellQuote(prompt);
  // split/join, not replace: a prompt may hold "$&" or "$'", which replace() would expand.
  const run = tpl.includes("{prompt}") ? tpl.split("{prompt}").join(quoted) : `${tpl} ${quoted}`;
  return `${folder ? `cd ${shellDir(folder)} && ` : ""}${run}`;
}

/** The cockpit task a session was opened for, from its opening prompt ("This is cockpit task #42"). */
export function taskIdOfPrompt(prompt: string | null | undefined): number | null {
  const m = (prompt || "").match(/\bcockpit task #(\d{1,9})\b/i);
  return m ? Number(m[1]) : null;
}
