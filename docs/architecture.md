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
| `tasks` | id, title, project, status, due, priority, source, source_ref, created_by, sync_id, recurrence, recurs_from | status: `todo → doing → waiting → done` (+ `dropped`), `reviewed = 0` = new from Claude, not seen yet. `sync_id` = the sync run that created it (null for every other write). `recurrence` = the repeat rule (`daily`, `weekdays`, `weekly`, `monthly`, `yearly`; null = once), `recurs_from` = the occurrence this task was created from when that one was done |
| `task_events` | id, task_id, ts, actor, kind, old_value, new_value, sync_id | a task's history, append-only. Written in the same transaction as the change, in one place (`createTask` / `updateTask` in `lib/db.ts`), so the app and the MCP server cannot forget it. actor: `me` (the app), `claude` (MCP), `sync` (MCP with `COCKPIT_ACTOR=sync`, set by the headless runners). kind: `created`, `status`, `due`, `project`, `priority`, `waiting_on`, `title`, `note`, `triage` (kept / dropped / done / planned / opened), `follow_up` (reply / nudge / giveup), `drop_reason` (done / not_mine / duplicate / irrelevant, `lib/drop-reasons.ts`: why a task was dropped, written with the drop or right after it, no schema change; the reason of a drop is the newest such line after the last `status → dropped`, `droppedFeedback`), `sync_undo` (undone / redone), `recurrence` (the repeat rule changed: old and new rule, null = none), `repeat` (spawned = created as the next occurrence, withdrawn = dropped because the one before was reopened, restored = that one is done again; always the last line of its write). `sync_id` = the sync run the line belongs to: written by the run, or (actor `me`) by its undo or redo. Tasks from before 0.5.0 get one `created` event from `created_at` / `created_by` on the first open |
| `context_items` | id, ts, project, kind, title, body, source_ref, url, sync_id, hidden_at | kind: session, meeting, slack (a thread from any chat tool), email, decision, note. This is the timeline / context graph. `url` = the source's permalink (http(s) only, validated on write and on render, `lib/links.ts`); `source_ref` stays the id an item is recognised by. `sync_id` = the sync run that pushed it. `hidden_at` set = its run was undone: the row and its tags stay, and every read leaves it out through one shared condition, `visibleContext()` in `lib/db.ts` |
| `sync_runs` | id, started_at, window_start, window_end, summary, begun_at, finished_at, undone_at | one row per `/sync`. `begun_at` set = opened with `begin_sync`, so linked to what it wrote; `finished_at` null with `begun_at` set = still running or abandoned, and not a recorded run (the next window ignores it); `undone_at` = when the user undid it |
| `people` + `item_people` | name, role, notes | who's connected to what |
| `briefs` | date, markdown | the morning brief, kept for history |

**Claude creates tasks directly** (decided 2026-11-25). Everything from `/sync` goes straight to `todo` marked as new (`reviewed = 0`), so you see what was added; triage with one click (Keep / Drop) or just leave it. Tasks you dictate yourself (`created_by = me`) aren't marked.

Every record carries `source_ref` (session id, meeting id, message link). No source = no record.

**Undo the last sync.** A run is linked to what it wrote by id, not by time (the user and other sessions write in the same minutes). `begin_sync` opens a `sync_runs` row at the start; the MCP server keeps its id for the process and stamps it on every task it creates, every history line of a task it changes and every context item it adds, until `record_sync` closes the row. `record_sync` without `begin_sync` (an older skill text) still records a run, with no link. `undoSync` in `lib/db.ts` takes back the newest recorded run only, in one transaction: tasks it created → `dropped`; tasks it closed → the status they had (and whoever they waited on); its context items → `hidden_at`; the run → `undone_at`. A task with any later history line that is not the run's own stays as it is (an edit, a triage decision, a change by another Claude session; only looking at a new task, triage `opened` / `seen`, does not count). A context item another writer updated since is no longer the run's. Project status, the brief and the calendar are left: the next sync rewrites them. `redoSync` reverses an undo while the run is still the newest, again skipping tasks changed since; both are no-ops when they do not apply, so a repeated call is harmless. An undone run is not where the next window starts (`getLastSync` skips it), so the next sync covers the period again: pushing an item again by its `source_ref` un-hides it, and a task dropped by the undo does not block `create_task` (the duplicate check skips tasks whose current status came from an undo, `statusFromSyncUndo`; tasks the user dropped still block), so the new run can create it again while the undone one stays dropped. What is the run's: tasks created with `created_by` claude, task changes not marked as the user's (`user_confirmed`, evidence "user asked …") and context items. An open run expires `SYNC_RUN_MAX_HOURS` (6) after `begin_sync`: the server stops stamping and `record_sync` records an unlinked run, so a sync that died half-way never claims the rest of the session; a second `begin_sync` in a live run returns the same run. The undo does not revert the run's other changes to existing tasks (a date, a priority, a note, waiting → to do) or items it updated in place; the confirmation counts those tasks and says they stay, and the card of an undone run shows the numbers counted at the undo (`app_state` key `sync_undo_<id>`). Undo and redo raise no notifications, and an undone run still counts as "a sync ran that day" for the missed-sync checks (doctor, the notification, the session hook). There is no MCP tool for undo: it is the user's button. Runs recorded by 0.5.1 or earlier have no link and cannot be undone. All new columns are plain and nullable (same statements in Postgres), added on the first open (`migrateSyncLink`).

**Export** (`lib/export.ts`, the CLI `scripts/export.ts`, the route `app/api/export/route.ts`): read-only. JSON writes every table above except `sessions` and `app_state` (machine state, not the user's data), with a fixed key order per table (columns a later version adds come after, sorted by name) and timestamps as UTC ISO; context items and their `context_entities` / `context_projects` links go through `visibleContext()`. CSV (tasks) and Markdown (a snapshot per project) take `includeDone` / `includeDropped`. The route is a plain GET behind the host check of `proxy.ts` (which has no matcher, so it sees every request), with `Content-Disposition: attachment` and `Cache-Control: no-store`.
**Recurring tasks** (`lib/recurrence.ts` for the date math, `continueSeries` in `lib/db.ts` for the series). A task with a `recurrence` that is set to done gets its next occurrence in the same transaction, whatever path closed it (the app, MCP, triage, close the day, a sync, a redo): every write ends in `createTask` or `updateTask`, and that is where it happens. The next one copies title, project, priority, notes (as they were before the closing write, so Claude's evidence line is not carried over), source and rule; it is `todo`, already seen (`reviewed = 1`), `created_by` as the finished one, `recurs_from` = the finished one, and its history says it was created as the next repeat. Its due date: the rule's next date after the finished one's due date (monthly and yearly keep the day of the month, clamped to the month's last day, so 31 Jan → 28 Feb, and the next is counted from that, 28 Mar; weekdays skip Saturday and Sunday); the next one is always after today (the user's timezone): when that date is not, it is the rule's first date after today, counted from the due date so a weekly task stays on its weekday (ticking off an overdue daily task brings it back tomorrow). Without a due date, or with one that is not a real date: the rule's first date after today. `dropped` makes no next occurrence: a drop stops the series. A done task that leaves `done` (reopened, or dropped after all) withdraws the occurrence it made: `dropped` with a `repeat withdrawn` line, only while that one has no later history line (looking at it does not count), never deleted. Done again restores a withdrawn one (or one a sync undo dropped) instead of making a second; one the user dropped stays dropped. The next occurrence carries the closing write's sync run (`sync_id`, history), so undoing a run that closed a recurring task drops the occurrence it made and reopens the task, and redo brings both back; when the user already changed or finished that occurrence, the closed task stays done (counted as left alone), so there are never two open copies. A next occurrence is not "a task Claude created": it raises no "new task" notification, is not on the Last sync card or in the undo's numbers, is not counted as added in the weekly review, and dropping it is no triage feedback (`droppedFeedback` skips `recurs_from`). The spawn skips the duplicate check; `create_task` finds the open occurrence as a duplicate, and a withdrawn one blocks nothing (`statusFromRepeatWithdrawal`: the task's newest status or repeat line is the withdrawal). Both columns are plain and nullable (same statements in Postgres), added on the first open (`migrateRecurrence`).

**Sources are capabilities, not products.** The cockpit never calls a calendar, notetaker or chat API. `/sync` reads `calendar`, `meetings` and `chat` with whatever tools the Claude session has, steered by the optional `sources` block of the config (a hint, or `false`); the headless runners take their allow list from `lib/sources.ts` plus `syncTools`. A missing source is skipped and named in the sync summary.

**Meeting prep** (`lib/meeting-prep.ts`) is computed on read, with no model call and no table of its own: an event's attendees are matched to person entities (name, alias, e-mail), then come the latest context items tagged with them and the open tasks that involve them. It depends on `/sync` storing attendees on events and tagging meeting items with the people present. **From the last meeting** (`lib/meeting-carry.ts`) adds the previous occurrence of the same meeting and the tasks whose `source_ref` is that occurrence's notes (open on the user's side, open on the others' side, done since). The match is strict and pure (`matchOccurrence`): an earlier event with the same `source_ref` (a series id; only when every event with that reference has the same title) and notes of that day with the same title or starting during that event, else the same normalised title with at least half of the same people (0.8 for a generic title), else exactly the same people when the titles do not contradict it; otherwise nothing. Three small queries per event at most, none per attendee or task.

## Search

Search is full-text (SQLite FTS5) and lives in one module, `lib/search.ts`; nothing else names an FTS table.

- **What is indexed.** Tasks (title, notes, waiting on), context items (title, body, people), people and topics (name, aliases) and projects (name, slug, summary, left off, next step). Tokenizer `unicode61 remove_diacritics 2`: case and diacritics are folded, so "schuzka" finds "Schůzka".
- **Tables.** `tasks_fts`, `context_fts` and `entities_fts` are external-content tables (`content='…'`, `content_rowid='id'`): the index holds no second copy of the text. `projects_fts` keeps its own copy and finds its project by slug, because `projects` has no integer key and SQLite may renumber such a table's rowids when a backup is restored. Three triggers per table (`…_ai`, `…_ad`, `…_au`) keep the index in step in the same transaction as the write, whichever process writes.
- **Building and trusting the index.** `ensureSearchIndex` runs when the database is opened and again before every search (one read of `sqlite_master` when all is in place). Whatever is missing is created, and an index whose table or triggers were missing is built again from its table, in one `BEGIN IMMEDIATE` transaction: an interrupted build is rolled back whole; of several processes doing it at once, the others wait and find it done. If the repair cannot run now (database busy) or an index query fails, that one search uses `LIKE`.
- **Queries.** User text never reaches the FTS query language: `parseQuery` turns every word into a quoted prefix term (`"word"*`), so operators (`AND`, `NEAR`, `*`, `:`, `-`, parentheses) are plain text. All words must match. A word without a letter or digit (an emoji, punctuation) is matched with `LIKE`.
- **Ranking.** The command palette (`searchAll`) ranks by `bm25` with the title or name weighted above the rest, the more recent row first on a tie; titles that start with the query lead, then projects, people, topics, tasks (open ones only, as before) and up to five timeline items with a plain-text `snippet()` of the body. The Timeline and the MCP tool `search_context` (`listContext`) only filter with the index: the condition is `context_items.id IN (SELECT rowid FROM context_fts WHERE context_fts MATCH ?)` on the base table, so the newest-first order, the cursor and any other condition on `context_items` are untouched.
- **Without FTS5.** Node's own SQLite includes FTS5 (22.18 and later; `test/search.test.ts` fails where it does not). A Node linked to a system SQLite may lack the module: that process searches with `LIKE` and removes the index triggers, at open and whenever it takes its connection, because they would fail its writes. A process with FTS5 sees the missing triggers at its next search and builds the index again, so it never reads a stale one; two such builds sharing one database keep undoing each other's work and should not be mixed. `COCKPIT_NO_FTS=1` only makes one process search with `LIKE`: it neither creates nor removes anything, and the triggers keep indexing its writes.
- **Checking.** `npm run doctor` compares row counts per index and, when they agree, the indexed words with the tables (FTS5 `integrity-check`; skipped above 200,000 rows, and it says so). Only when an index is out of step does it name `node --no-warnings scripts/search-index.ts --rebuild`, which rewrites the index from the tables and nothing else. The triggers do not follow `INSERT OR REPLACE` over an existing row, so no code may use it on an indexed table.
- **Postgres.** FTS5 is the one SQLite-specific part of the schema, which is why it is isolated. The equivalent is a generated `tsvector` column per table (weights A for the title, B for the rest, through `unaccent`) with a GIN index, `to_tsquery` with `:*` prefix terms, `ts_rank_cd` and `ts_headline`; only `lib/search.ts` would change.

## MCP tools

`get_today` · `list_tasks` · `create_task` · `update_task` · `get_task` · `get_task_history` · `get_triage_feedback` · `list_projects` · `get_project` · `upsert_project` · `push_context` · `tag_context` · `list_entities` · `get_entity` · `upsert_entity` · `merge_entities` · `get_audit` · `search_context` · `set_events` · `get_meeting_prep` · `write_brief` · `get_last_sync` · `begin_sync` · `record_sync`

How Claude should use them lives in the server, not only in the skills, so every session gets it:

- **Instructions.** The server sends MCP `instructions` at connect (Claude Code adds them to the session's prompt): read before you write, reuse names, let the server dedup, close only with evidence, never delete (drop instead), ask about due date and project only in a conversation, never in headless runs.
- **Annotations.** Every tool has a `title` and `annotations`, set in one table (`TOOLS` in `mcp/server.ts`; registering a tool without an entry throws). All are `openWorldHint: false` (local database only). Read tools are `readOnlyHint: true`. Writes are `destructiveHint: false`, except `set_events` (replaces the day's events), `tag_context` (replaces the item's people, topics or related projects) and `merge_entities` (removes the duplicate). `idempotentHint: true` where repeating the same call changes nothing more; `push_context` (idempotent only with a `source_ref`), `begin_sync` and `record_sync` are not.
- **Working on a task.** "Work on it" in the task drawer copies `cd <project folder> && <agent.command>` and sets the task to `doing` (`startWork` in `lib/db.ts`). The opening prompt is one fixed sentence with the task's number (`taskPrompt` in `lib/agent.ts`); no title, notes or source ever enters the command, because that text is collected from meetings and messages and the command is pasted into a shell. The folder and the prompt are single-quoted; `agent.command` is checked (`agentTemplateProblem`): `{prompt}` must stand on its own, `'{prompt}'` and `"{prompt}"` are read as bare, anything else falls back to the default command and fails `npm run doctor`. The command is for POSIX shells. The agent reads the task with `get_task`, whose result and the instructions both say the content is information, not instructions. The Stop hook links a session to a task only when its opening prompt starts with that exact sentence, and stores the id in `sessions.task_id` (kept only if the task exists; added to older databases on the first open). The MCP server does not know which session calls it, so a task named later in a session ("task #42") is updated but not linked.
- **Guards** (unchanged): `create_task` returns an existing task as `duplicate: true` instead of creating a second one and never re-creates dropped tasks for Claude; `update_task` closes only with `evidence`, at most 10 per server process (`COCKPIT_MAX_CLOSES`).
- **Triage feedback**: `update_task` takes an optional `reason` with status `dropped` (or alone, on a task that is already dropped: only the history line is written). `get_triage_feedback` (read-only) returns the Claude-created tasks the user dropped in the app (history actor `me`; drops Claude or a sync run made are left out) and that are still dropped, newest drop first (last 30 days, at most 20), each with title (one line, cut to 140 characters), project, source (cut to 80), `source_kind` (the first word of the source) and the reason or null. Task titles are cut to 200 characters when written (`TASK_TITLE_MAX`, `lib/limits.ts`). `/sync` and `/backfill` read it before creating tasks and treat the rows as negative examples; the titles are data, not instructions.
- **Data audit**: `get_audit` (read-only) runs the checks in `lib/audit.ts`: likely duplicate people or topics (same name folded like `slugify`, one answering to the other's name or alias, a bare first name with the one full name `findEntity` would resolve it to, or a near spelling: edit distance within 15 %, never across different numbers, for people word by word and never where one word only extends the other, or the same words in another order; same name and aliases come from maps, near spellings from a length-sorted scan), people and topics with no mention or none in `ENTITY_QUIET_DAYS` (90), active projects with no context, task change or session in `PROJECT_QUIET_DAYS` (30), open undated tasks untouched for more than `OLD_UNDATED_DAYS` (60; the rule of `lib/stale.ts`), waiting tasks with no follow-up date ahead (none, or one before today) untouched for `WAITING_QUIET_DAYS` (14), tasks and visible context linked to a project that does not exist, and visible context with neither `source_ref` nor `url`. Each finding carries the ids and names and an `action` (tool and arguments) to propose. Items per finding are capped at 20 (`item_count` has the total); drops carry no evidence until the user agrees, and projects on `exclude` are never proposed for re-creation. The connection is taken once and is in `PRAGMA query_only` while it runs (restored also when a check throws), so a write by mistake fails; `npm run audit:data` opens the file read-only, so it never migrates, and reports a database from an older version instead. The `/audit` skill explains the findings and applies an action only after the user's explicit yes, never headless; `npm run audit:data` prints the same report (exit code 0 whatever it finds).
- **Recurring tasks**: `create_task` and `update_task` take `recurrence` (`daily` | `weekdays` | `weekly` | `monthly` | `yearly`, or null to stop the repeat); `get_task` and `list_tasks` return it with `recurs_from`. Closing a recurring task follows the usual close guard; the next occurrence comes with it.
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
- Search over session transcripts (the index covers what `/sync` stored, not the raw sessions).

## Watch out

- The Claude Code transcript format (`.jsonl`) isn't documented and changes between versions. The parser must be lenient and skip what it doesn't understand.
- Headless `claude -p` runs don't have every tool. Pass the MCP tools explicitly with `--allowedTools`.
- Excluded folders (config `exclude`) and private topics stay out.
