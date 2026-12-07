// Cockpit MCP server: lets any Claude session read and control the cockpit.
// Run: node mcp/server.ts (stdio). Shares data/cockpit.db with the web app.
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

process.env.COCKPIT_HOME ||= path.resolve(import.meta.dirname, "..");

const db = await import("../lib/db.ts");
const { localDate } = await import("../lib/config.ts");

const server = new McpServer({ name: "cockpit", version: "0.1.0" });

const ok = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] });
const fail = (msg: string) => ({ content: [{ type: "text" as const, text: msg }], isError: true });

const status = z.enum(["todo", "doing", "waiting", "done", "dropped"]);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");

server.registerTool(
  "get_today",
  {
    description:
      "The user's day at a glance: morning brief, calendar, tasks due today or overdue, tasks in progress, new tasks Claude created that the user hasn't reviewed, waiting-on items, active projects with where the user left off, and recent context. Call this first when the user asks what's on today or what to do next.",
    inputSchema: { date: date.optional().describe("Defaults to today (local)") },
  },
  async ({ date: d }) => ok(db.getToday(d || localDate())),
);

server.registerTool(
  "list_tasks",
  {
    description: "List tasks. Defaults to open tasks (todo, doing, waiting).",
    inputSchema: {
      status: z.array(status).optional(),
      project: z.string().optional().describe("Project slug"),
      new_only: z.boolean().optional().describe("Only tasks Claude created that the user hasn't reviewed"),
      due_by: date.optional(),
      limit: z.number().int().optional(),
    },
  },
  async (a) => ok(db.listTasks({ status: a.status, project: a.project, newOnly: a.new_only, dueBy: a.due_by, limit: a.limit })),
);

server.registerTool(
  "create_task",
  {
    description:
      "Create a task. If the project already has the same task, returns it with duplicate=true and match=<why> instead of creating a second one. Same task = same title, the same words in another order, or the same source_ref with mostly the same words; for created_by='claude' it also matches tasks the user dropped (ever) or finished (last 30 days), so never re-create those. If you are sure a flagged task is genuinely different, retry with allow_similar=true (exact titles are always refused). Set created_by='me' when the user dictates the task, 'claude' when you derived it from a source (it then shows as new for the user to triage). Always pass source and source_ref when the task comes from a meeting, session, message or email.",
    inputSchema: {
      title: z.string().min(3).describe("Short imperative, e.g. 'Review Anna's website fields'"),
      notes: z.string().optional(),
      project: z.string().optional().describe("Project slug (folder name), e.g. 'website'"),
      status: status.optional(),
      priority: z.number().int().min(1).max(3).optional().describe("1 high, 2 normal (default), 3 low"),
      due: date.optional(),
      waiting_on: z.string().optional().describe("Who we wait on; sets status to waiting"),
      source: z.string().optional().describe("e.g. 'meeting 2026-11-24 Website sync', 'session website', 'slack #atlas-pilot'"),
      source_ref: z.string().optional().describe("Link or id of the source"),
      created_by: z.enum(["claude", "me"]).optional(),
      allow_similar: z.boolean().optional().describe("Only after a duplicate=true answer, when you are sure the tasks differ"),
    },
  },
  async (a) => ok(db.createTask(a)),
);

// Guard on closing: Claude closes a task only with evidence, and at most MAX_CLOSES per server
// process (one process = one session or one headless /sync), so one bad run can't empty the board.
const MAX_CLOSES = Number(process.env.COCKPIT_MAX_CLOSES) || 10;
let closes = 0;

server.registerTool(
  "update_task",
  {
    description:
      `Update a task: change status, due date, priority, project, title, notes or waiting_on. Set reviewed=true to mark a new task as seen. Closing (status done or dropped) requires evidence: the source that proves it finished (session, commit, message link) or "user asked in this session". The evidence is added to the task's notes. At most ${MAX_CLOSES} closes per session; past that, list the remaining ones for the user instead (or pass user_confirmed=true when the user explicitly asked to close them).`,
    inputSchema: {
      id: z.number().int(),
      evidence: z.string().optional().describe("Required when closing: what proves it is done/dropped, with a link or ref"),
      user_confirmed: z.boolean().optional().describe("The user explicitly asked to close these; lifts the per-session limit"),
      title: z.string().optional(),
      notes: z.string().optional(),
      project: z.string().optional(),
      status: status.optional(),
      priority: z.number().int().min(1).max(3).optional(),
      due: date.nullable().optional(),
      waiting_on: z.string().nullable().optional(),
      reviewed: z.boolean().optional(),
    },
  },
  async ({ id, reviewed, evidence, user_confirmed, ...rest }) => {
    const current = db.getTask(id);
    if (!current) return fail(`No task ${id}`);
    const closing = (rest.status === "done" || rest.status === "dropped") && current.status !== rest.status;
    if (closing) {
      if (!evidence?.trim())
        return fail(`Not closed: pass evidence (the source proving task ${id} is ${rest.status}, or "user asked in this session").`);
      if (closes >= MAX_CLOSES && !user_confirmed)
        return fail(
          `Not closed: this session already closed ${closes} tasks (limit ${MAX_CLOSES}). List task ${id} and the rest for the user to close, or pass user_confirmed=true if the user explicitly asked.`,
        );
      const line = `[${rest.status} ${localDate()} by Claude] ${evidence.trim()}`;
      const notes = rest.notes ?? current.notes;
      rest.notes = notes ? `${notes}\n${line}` : line;
    }
    const t = db.updateTask(id, { ...rest, ...(reviewed === undefined ? {} : { reviewed: reviewed ? 1 : 0 }) });
    if (t && closing) closes++;
    return t ? ok(t) : fail(`No task ${id}`);
  },
);

server.registerTool(
  "list_projects",
  {
    description: "Projects with status, summary, where the user left off, next step, last activity and open task count.",
    inputSchema: { include_done: z.boolean().optional() },
  },
  async ({ include_done }) => ok(db.listProjects({ includeDone: include_done })),
);

server.registerTool(
  "get_project",
  {
    description: "One project with its open tasks, the people and topics around it (and which other projects they appear in), and recent context (timeline).",
    inputSchema: { slug: z.string(), context_limit: z.number().int().optional() },
  },
  async ({ slug, context_limit }) => {
    const p = db.getProject(slug);
    if (!p) return fail(`No project '${slug}'. Use list_projects.`);
    return ok({
      ...p,
      tasks: db.listTasks({ project: slug, status: ["todo", "doing", "waiting"] }),
      people_and_topics: db
        .listEntities({ project: slug })
        .slice(0, 20)
        .map((e) => ({ kind: e.kind, name: e.name, items: e.items, also_in: e.projects })),
      context: db.listContext({ project: slug, limit: context_limit ?? 20 }),
    });
  },
);

server.registerTool(
  "upsert_project",
  {
    description:
      "Create or update a project. Only the fields you pass change. left_off = where the user stopped (1-3 sentences, concrete). next_step = the single next action.",
    inputSchema: {
      slug: z.string(),
      name: z.string().optional(),
      status: z.enum(["active", "paused", "done", "personal"]).optional(),
      summary: z.string().optional(),
      left_off: z.string().optional(),
      next_step: z.string().optional(),
      folder: z.string().optional(),
      last_activity: z.string().optional().describe("ISO timestamp"),
    },
  },
  async (a) => ok(db.upsertProject(a)),
);

server.registerTool(
  "push_context",
  {
    description:
      "Store one piece of context on the timeline: a session summary, meeting, Slack thread, email, decision or note. If source_ref matches an existing item of the same kind it is updated, so re-running a sync is safe. Write the body as concise markdown that a future session can act on.",
    inputSchema: {
      kind: z.enum(["session", "meeting", "slack", "email", "decision", "note", "commit"]),
      title: z.string(),
      body: z.string().optional(),
      project: z.string().optional(),
      ts: z.string().optional().describe("ISO timestamp of when it happened"),
      people: z
        .array(z.string())
        .optional()
        .describe("People involved, as named in existing entities (list_entities) - full name the first time, then the same name"),
      topics: z
        .array(z.string())
        .optional()
        .describe("1-4 short topic tags that recur across projects (e.g. 'Supabase', 'pilot feedback', 'pricing benchmarks'); reuse existing topic names"),
      related_projects: z
        .array(z.string())
        .optional()
        .describe("Other project slugs this item touches (mentions of project names in the body are detected automatically)"),
      source_ref: z.string().optional(),
    },
  },
  async (a) => ok(db.pushContext(a)),
);

server.registerTool(
  "tag_context",
  {
    description:
      "Set the people, topics and related projects of an existing context item (each list you pass replaces that kind of link). Use to fix or enrich tags.",
    inputSchema: {
      id: z.number().int(),
      people: z.array(z.string()).optional(),
      topics: z.array(z.string()).optional(),
      related_projects: z.array(z.string()).optional(),
    },
  },
  async ({ id, ...t }) => ok(db.tagContext(id, t)),
);

server.registerTool(
  "list_entities",
  {
    description:
      "People and topics in the context graph with how often they appear, when last, and in which projects. Call before tagging so names stay consistent.",
    inputSchema: { kind: z.enum(["person", "topic"]).optional(), project: z.string().optional() },
  },
  async (a) => ok(db.listEntities(a)),
);

server.registerTool(
  "get_entity",
  {
    description:
      "Everything about one person or topic across projects: notes, projects, related people/topics, open tasks that mention them, and their timeline. Use for 'what's going on with Anna', 'where does Supabase come up'.",
    inputSchema: { kind: z.enum(["person", "topic"]), name: z.string().describe("Name, first name or alias") },
  },
  async ({ kind, name }) => {
    const e = db.findEntity(kind, name);
    if (!e) return fail(`No ${kind} '${name}'. Use list_entities.`);
    return ok(db.entityDetail(e.id));
  },
);

server.registerTool(
  "upsert_entity",
  {
    description:
      "Create or update a person or topic: notes = who they are / role / what to remember (work facts only, nothing personal), aliases = other spellings.",
    inputSchema: {
      kind: z.enum(["person", "topic"]),
      name: z.string(),
      notes: z.string().optional(),
      aliases: z.array(z.string()).optional(),
    },
  },
  async (a) => ok(db.upsertEntity(a)),
);

server.registerTool(
  "merge_entities",
  {
    description: "Merge a duplicate person or topic into another (links and aliases move over, the duplicate is removed).",
    inputSchema: { from_id: z.number().int(), into_id: z.number().int() },
  },
  async ({ from_id, into_id }) => {
    const e = db.mergeEntities(from_id, into_id);
    return e ? ok(e) : fail("Merge failed: both ids must exist, differ and be the same kind.");
  },
);

server.registerTool(
  "search_context",
  {
    description: "Search the timeline (all words must match title, body or people). Use for 'what did I promise X', 'why did we decide Y'.",
    inputSchema: {
      q: z.string().optional(),
      project: z.string().optional(),
      kind: z.string().optional(),
      since: z.string().optional().describe("ISO date or timestamp"),
      limit: z.number().int().optional(),
    },
  },
  async (a) => ok(db.listContext(a)),
);

server.registerTool(
  "set_events",
  {
    description: "Replace the calendar for one day with these events (times HH:MM local).",
    inputSchema: {
      date,
      events: z.array(
        z.object({
          start: z.string().regex(/^\d{1,2}:\d{2}$/, "HH:MM").optional(),
          end: z.string().regex(/^\d{1,2}:\d{2}$/, "HH:MM").optional(),
          title: z.string(),
          attendees: z.array(z.string()).optional(),
          location: z.string().optional(),
          source_ref: z.string().optional(),
        }),
      ),
    },
  },
  async ({ date: d, events }) => ok(db.setEvents(d, events)),
);

server.registerTool(
  "write_brief",
  {
    description: "Write the morning brief for a day (markdown, short: what matters today and what to start with).",
    inputSchema: { date: date.optional(), markdown: z.string() },
  },
  async ({ date: d, markdown }) => ok(db.writeBrief(d || localDate(), markdown)),
);

server.registerTool(
  "get_last_sync",
  { description: "The last completed sync run (its window_end is where the next sync starts).", inputSchema: {} },
  async () => ok(db.getLastSync()),
);

server.registerTool(
  "record_sync",
  {
    description: "Record a finished sync run. Call it last in /sync. Also saves the day's database backup.",
    inputSchema: { window_start: z.string().optional(), window_end: z.string().optional(), summary: z.string().optional() },
  },
  async (a) => {
    const run = db.recordSync(a);
    // A failed backup never fails the sync; it is reported back instead.
    let backup: string | null = null;
    let backup_error: string | undefined;
    try {
      backup = db.backupDb();
    } catch (e) {
      backup_error = e instanceof Error ? e.message : String(e);
    }
    return ok({ ...run, backup, ...(backup_error ? { backup_error } : {}) });
  },
);

await server.connect(new StdioServerTransport());
