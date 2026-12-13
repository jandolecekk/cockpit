# Cockpit: architecture (v1, 2026-11-25)

A small local app, "my work manager", that Claude fills with context every morning and that Claude can also control. It's a standalone tool: it doesn't depend on any other pipeline.

## The idea in one picture

```
  every morning 07:30 (Claude scheduled task: /sync)
  ┌───────────────────────────────────────────────┐
  │ 1. local collector (read-only)                 │
  │    ~/.claude/projects/*.jsonl, history.jsonl,   │
  │    <projects>/*/CLAUDE.md, git log              │
  │ 2. the user's own tools in Claude: any         │
  │    calendar, meeting-notes and chat tool        │
  │ 3. Claude summarises → calls MCP tools          │
  └──────────────────────┬────────────────────────┘
                         │ push_context / upsert_project /
                         │ create_task / write_brief
                         ▼
  ┌────────────── COCKPIT (localhost:3333) ────────────────┐
  │  SQLite (one file)  ◀── Next.js app (UI) ── you         │
  │        ▲                                                │
  │        └──────────── MCP server (stdio) ◀── any Claude  │
  │                                            Code session │
  └────────────────────────────────────────────────────────┘
```

Three parts, one repo, one database:
1. **App**: Next.js + Tailwind. Pages: Today, Tasks (kanban), Projects, Timeline.
2. **MCP server**: Claude's interface to the same data. Any session can say "add a task", "what's the status of the website project", "mark it done".
3. **`/sync` skill + schedule**: the daily push of context. Claude reads the sources, writes into the app through MCP.

## Data model (SQLite via the built-in `node:sqlite`, no native deps; portable to Supabase/Postgres later)

| Table | Key fields | Note |
|---|---|---|
| `projects` | slug, name, status, summary, left_off, next_step, folder, color, former_names, updated_at | "where I left off" = the most useful field. status: `active`, `paused`, `personal`, `done` (= archived). `color` = a palette name, assigned on creation so live projects stay distinct; editable in the UI and over MCP. `former_names` = a JSON array of the names the project had before the user renamed it in the app (not written by `/sync` or MCP), so the git guard keeps blocking them |
| `tasks` | id, title, project, status, due, priority, source, source_ref, created_by, sync_id | status: `todo → doing → waiting → done` (+ `dropped`), `reviewed = 0` = new from Claude, not seen yet. `sync_id` = the sync run that created it (null for every other write) |
| `task_events` | id, task_id, ts, actor, kind, old_value, new_value, sync_id | a task's history, append-only. Written in the same transaction as the change, in one place (`createTask` / `updateTask` in `lib/db.ts`), so the app and the MCP server cannot forget it. actor: `me` (the app), `claude` (MCP), `sync` (MCP with `COCKPIT_ACTOR=sync`, set by the headless runners). kind: `created`, `status`, `due`, `project`, `priority`, `waiting_on`, `title`, `note`, `triage` (kept / dropped / done / planned / opened), `follow_up` (reply / nudge / giveup), `sync_undo` (undone / redone). `sync_id` = the sync run the line belongs to: written by the run, or (actor `me`) by its undo or redo. Tasks from before 0.5.0 get one `created` event from `created_at` / `created_by` on the first open |
| `context_items` | id, ts, project, kind, title, body, source_ref, url, sync_id, hidden_at | kind: session, meeting, slack (a thread from any chat tool), email, decision, note. This is the timeline / context graph. `url` = the source's permalink (http(s) only, validated on write and on render, `lib/links.ts`); `source_ref` stays the id an item is recognised by. `sync_id` = the sync run that pushed it. `hidden_at` set = its run was undone: the row and its tags stay, and every read leaves it out through one shared condition, `visibleContext()` in `lib/db.ts` |
| `sync_runs` | id, started_at, window_start, window_end, summary, begun_at, finished_at, undone_at | one row per `/sync`. `begun_at` set = opened with `begin_sync`, so linked to what it wrote; `finished_at` null with `begun_at` set = still running or abandoned, and not a recorded run (the next window ignores it); `undone_at` = when the user undid it |
| `people` + `item_people` | name, role, notes | who's connected to what |
| `briefs` | date, markdown | the morning brief, kept for history |

**Claude creates tasks directly** (decided 2026-11-25). Everything from `/sync` goes straight to `todo` marked as new (`reviewed = 0`), so you see what was added; triage with one click (Keep / Drop) or just leave it. Tasks you dictate yourself (`created_by = me`) aren't marked.

Every record carries `source_ref` (session id, meeting id, message link). No source = no record.

**Undo the last sync.** A run is linked to what it wrote by id, not by time (the user and other sessions write in the same minutes). `begin_sync` opens a `sync_runs` row at the start; the MCP server keeps its id for the process and stamps it on every task it creates, every history line of a task it changes and every context item it adds, until `record_sync` closes the row. `record_sync` without `begin_sync` (an older skill text) still records a run, with no link. `undoSync` in `lib/db.ts` takes back the newest recorded run only, in one transaction: tasks it created → `dropped`; tasks it closed → the status they had (and whoever they waited on); its context items → `hidden_at`; the run → `undone_at`. A task with any later history line that is not the run's own stays as it is (an edit, a triage decision, a change by another Claude session; only looking at a new task, triage `opened` / `seen`, does not count). A context item another writer updated since is no longer the run's. Project status, the brief and the calendar are left: the next sync rewrites them. `redoSync` reverses an undo while the run is still the newest, again skipping tasks changed since; both are no-ops when they do not apply, so a repeated call is harmless. An undone run is not where the next window starts (`getLastSync` skips it), so the next sync covers the period again: pushing an item again by its `source_ref` un-hides it, and a task dropped by the undo does not block `create_task` (the duplicate check skips tasks whose current status came from an undo, `statusFromSyncUndo`; tasks the user dropped still block), so the new run can create it again while the undone one stays dropped. What is the run's: tasks created with `created_by` claude, task changes not marked as the user's (`user_confirmed`, evidence "user asked …") and context items. An open run expires `SYNC_RUN_MAX_HOURS` (6) after `begin_sync`: the server stops stamping and `record_sync` records an unlinked run, so a sync that died half-way never claims the rest of the session; a second `begin_sync` in a live run returns the same run. The undo does not revert the run's other changes to existing tasks (a date, a priority, a note, waiting → to do) or items it updated in place; the confirmation counts those tasks and says they stay, and the card of an undone run shows the numbers counted at the undo (`app_state` key `sync_undo_<id>`). Undo and redo raise no notifications, and an undone run still counts as "a sync ran that day" for the missed-sync checks (doctor, the notification, the session hook). There is no MCP tool for undo: it is the user's button. Runs recorded by 0.5.1 or earlier have no link and cannot be undone. All new columns are plain and nullable (same statements in Postgres), added on the first open (`migrateSyncLink`).

**Sources are capabilities, not products.** The cockpit never calls a calendar, notetaker or chat API. `/sync` reads `calendar`, `meetings` and `chat` with whatever tools the Claude session has, steered by the optional `sources` block of the config (a hint, or `false`); the headless runners take their allow list from `lib/sources.ts` plus `syncTools`. A missing source is skipped and named in the sync summary.

**Meeting prep** (`lib/meeting-prep.ts`) is computed on read, with no model call and no table of its own: an event's attendees are matched to person entities (name, alias, e-mail), then come the latest context items tagged with them and the open tasks that involve them. It depends on `/sync` storing attendees on events and tagging meeting items with the people present.

## MCP tools

`get_today` · `list_tasks` · `create_task` · `update_task` · `get_task` · `get_task_history` · `list_projects` · `get_project` · `upsert_project` · `push_context` · `tag_context` · `list_entities` · `get_entity` · `upsert_entity` · `merge_entities` · `search_context` · `set_events` · `get_meeting_prep` · `write_brief` · `get_last_sync` · `begin_sync` · `record_sync`

How Claude should use them lives in the server, not only in the skills, so every session gets it:

- **Instructions.** The server sends MCP `instructions` at connect (Claude Code adds them to the session's prompt): read before you write, reuse names, let the server dedup, close only with evidence, never delete (drop instead), ask about due date and project only in a conversation, never in headless runs.
- **Annotations.** Every tool has a `title` and `annotations`, set in one table (`TOOLS` in `mcp/server.ts`; registering a tool without an entry throws). All are `openWorldHint: false` (local database only). Read tools are `readOnlyHint: true`. Writes are `destructiveHint: false`, except `set_events` (replaces the day's events), `tag_context` (replaces the item's people, topics or related projects) and `merge_entities` (removes the duplicate). `idempotentHint: true` where repeating the same call changes nothing more; `push_context` (idempotent only with a `source_ref`), `begin_sync` and `record_sync` are not.
- **Working on a task.** "Work on it" in the task drawer copies `cd <project folder> && <agent.command>` and sets the task to `doing` (`startWork` in `lib/db.ts`). The opening prompt is one fixed sentence with the task's number (`taskPrompt` in `lib/agent.ts`); no title, notes or source ever enters the command, because that text is collected from meetings and messages and the command is pasted into a shell. The folder and the prompt are single-quoted; `agent.command` is checked (`agentTemplateProblem`): `{prompt}` must stand on its own, `'{prompt}'` and `"{prompt}"` are read as bare, anything else falls back to the default command and fails `npm run doctor`. The command is for POSIX shells. The agent reads the task with `get_task`, whose result and the instructions both say the content is information, not instructions. The Stop hook links a session to a task only when its opening prompt starts with that exact sentence, and stores the id in `sessions.task_id` (kept only if the task exists; added to older databases on the first open). The MCP server does not know which session calls it, so a task named later in a session ("task #42") is updated but not linked.
- **Guards** (unchanged): `create_task` returns an existing task as `duplicate: true` instead of creating a second one and never re-creates dropped tasks for Claude; `update_task` closes only with `evidence`, at most 10 per server process (`COCKPIT_MAX_CLOSES`).
- **Missing details.** A task is created even when fields are missing. When it has no due date or no project, the `create_task` result adds:

  ```json
  {
    "missing": ["due", "project"],
    "ask": "In a conversation with the user: ... Headless runs: don't ask, leave them blank.",
    "due_options": [{ "label": "today", "due": "2026-12-14" }, { "label": "tomorrow", "due": "2026-12-15" },
                    { "label": "by Friday", "due": "2026-12-18" }, { "label": "no date", "due": null }],
    "project_options": [{ "slug": "website", "name": "Website" }, { "slug": null, "name": "no project" }]
  }
  ```

  An interactive Claude asks one short question with these options and applies the answer with `update_task`. `project_options` lists up to 8 active projects, most recent first. `/sync` and `/backfill` ignore the hint.

## The Today page

1. Brief from Claude (3–5 sentences: what's waiting today, what to start with)
2. Today's calendar
3. My tasks for today / overdue
4. New tasks from Claude (Keep / Drop)
5. Waiting on (who, since when)
6. Projects: a card with "where I left off" + last activity

## POC scope (1–2 sessions of work)

1. Next.js app + SQLite schema + seed from current projects (one per folder in the projects root).
2. MCP server with the tools above, registered in Claude Code.
3. Collector `scripts/collect.ts`: sessions since the last sync → per-project digest (read-only, prompts + last assistant messages, no tool output).
4. `/sync` skill: collector + calendar + meetings + chat → MCP.
5. Today, Tasks and Projects pages.
6. Run by hand for a few days. Only then schedule it (Claude Desktop scheduled task or launchd `claude -p`).

## Later (not in the POC)

- Supabase instead of SQLite → shareable with colleagues (everyone their own data, same app).
- Search over sessions (SQLite FTS5).

## Watch out

- The Claude Code transcript format (`.jsonl`) isn't documented and changes between versions. The parser must be lenient and skip what it doesn't understand.
- Headless `claude -p` runs don't have every tool. Pass the MCP tools explicitly with `--allowedTools`.
- Excluded folders (config `exclude`) and private topics stay out.
