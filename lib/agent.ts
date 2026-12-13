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

/**
 * The opening prompt for a session on a task: one fixed sentence with the task's number and
 * nothing else. No text of the task (title, notes, source) goes into the command: that text
 * comes from meetings, messages and sessions, and a command is pasted into a shell. The agent
 * reads the task over the cockpit's MCP tools (get_task).
 */
export function taskPrompt(taskId: number): string {
  if (!Number.isSafeInteger(taskId) || taskId < 1) throw new Error(`Not a task id: ${taskId}`);
  return `This is cockpit task #${taskId}. Read it with the cockpit tools and work on it with me.`;
}

const PLACEHOLDER = "{prompt}";

/** '{prompt}' and "{prompt}" mean {prompt}: the prompt is quoted when it is filled in, so quotes around it would undo that. */
function normalizeTemplate(template: string): string {
  return template.trim().replace(/'\{prompt\}'|"\{prompt\}"/g, PLACEHOLDER);
}

/**
 * What is wrong with an agent.command template, or null. {prompt} must stand on its own as one
 * shell word: not inside quotes (other than exactly '{prompt}' or "{prompt}", which are read as
 * a bare {prompt}), not after a $, not misspelled; and quotes must be closed.
 */
export function agentTemplateProblem(template: unknown): string | null {
  if (template === undefined || template === null) return null;
  if (typeof template !== "string" || !template.trim()) return "is empty";
  if (/[\n\r]/.test(template)) return "has a line break";
  const tpl = normalizeTemplate(template);
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < tpl.length; i++) {
    const c = tpl[i];
    if (tpl.startsWith(PLACEHOLDER, i)) {
      if (quote) return "has {prompt} inside quotes with other text: write {prompt} on its own, cockpit quotes it";
      const before = tpl[i - 1];
      const after = tpl[i + PLACEHOLDER.length];
      if (before === "$") return "has ${prompt}: write {prompt}";
      if (before === "{" || after === "}") return "has a misspelled placeholder: write {prompt}";
      if (before === "'" || before === '"' || after === "'" || after === '"') return "has a quote next to {prompt}: write {prompt} on its own, cockpit quotes it";
      i += PLACEHOLDER.length - 1;
      continue;
    }
    if (quote === "'") {
      if (c === "'") quote = null;
    } else if (c === "\\") {
      if (tpl.startsWith(PLACEHOLDER, i + 1)) return "has a backslash before {prompt}";
      i++;
    }
    else if (quote === '"') {
      if (c === '"') quote = null;
    } else if (c === "'" || c === '"') quote = c;
  }
  if (quote) return "has a quote that is not closed";
  const loose = tpl.split(PLACEHOLDER).join("");
  if (/\{\s*prompt\s*\}|\{\{|\bprompt\}|\{prompt\b|<prompt>|%prompt%|\$prompt\b/i.test(loose)) return "has a misspelled placeholder: write {prompt}";
  return null;
}

/**
 * The whole command, for a POSIX shell (bash, zsh): cd into the project's folder (when it has
 * one), then the agent with the prompt. The template comes from the user's own config; the
 * prompt and the folder are quoted here. A template that is not usable (agentTemplateProblem)
 * is replaced by the default; one without {prompt} gets the prompt appended.
 */
export function agentCommand(template: string | null | undefined, prompt: string, folder?: string | null): string {
  const usable = typeof template === "string" && template.trim() && !agentTemplateProblem(template);
  const tpl = usable ? normalizeTemplate(template as string) : DEFAULT_AGENT_COMMAND;
  const quoted = shellQuote(prompt);
  // split/join, not replace: a prompt may hold "$&" or "$'", which replace() would expand.
  const run = tpl.includes("{prompt}") ? tpl.split("{prompt}").join(quoted) : `${tpl} ${quoted}`;
  return `${folder ? `cd ${shellDir(folder)} && ` : ""}${run}`;
}

/**
 * The cockpit task a session was opened for: only when its opening prompt starts with the exact
 * sentence taskPrompt writes. A task number mentioned anywhere else (in a title, in a question) is no link.
 */
export function taskIdOfPrompt(prompt: string | null | undefined): number | null {
  const m = (prompt || "").trimStart().match(/^This is cockpit task #([1-9]\d{0,8})\. Read it with the cockpit tools and work on it with me\./);
  return m ? Number(m[1]) : null;
}

/** "Work on it" on a task: an open task that is not in progress yet moves to doing (and counts as seen); anything else stays as it is. */
export function startWorkPatch(task: { status: string }): { status: "doing"; reviewed: 1 } | null {
  return task.status === "todo" || task.status === "waiting" ? { status: "doing", reviewed: 1 } : null;
}
