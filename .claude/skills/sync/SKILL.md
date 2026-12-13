---
name: sync
description: Push the user's work context into the cockpit app - Claude Code sessions, git commits, calendar, meetings and Slack since the last sync - then create tasks, update project status ("where I left off"), close tasks a source proves done and write the morning brief. Use when the user says /sync, "sync cockpit", "naplň cockpit", or when the scheduled morning run starts.
---

# /sync

Fill the cockpit with everything that happened since the last sync. Run from the cockpit repo root. Work in silence and do not ask questions: this often runs headless on a schedule.

Read `cockpit.config.json` first: `userName`, `language` (write task titles, context and the brief in this language; keep names, products and technical terms as they are), `exclude` (projects that never enter the cockpit).

## 0. Tools

Load with ToolSearch in one call: the cockpit tools (`get_last_sync`, `list_tasks`, `create_task`, `update_task`, `get_task_history`, `list_projects`, `upsert_project`, `push_context`, `list_entities`, `upsert_entity`, `set_events`, `write_brief`, `record_sync`), the calendar `list_events`, the meeting tools of every connected notetaker (e.g. Claude Meetings `list_meetings` / `get_meeting`, Fyxer `search_meetings` / `get_meeting`, or any other meeting connector), and Slack search. If a connector is missing or fails, skip it, carry on, and name it in the sync summary.

## 1. Window and local work

1. `get_last_sync` → the window starts at its `window_end` (none → 24 hours ago). The window ends now.
2. Run `node --no-warnings scripts/collect.ts`. It uses the same window and prints, per project: Claude Code sessions (title, time, the user's prompts, Claude's last replies), git commits, and CLAUDE.md status sections that changed.
3. `list_projects`, `list_tasks` (open tasks) and `list_entities` (people and topics) so you know what already exists and reuse the same names.

## Tagging: the context graph

Every `push_context` call also carries the graph links:
- `people`: everyone involved, by the name already used in `list_entities` (full name the first time you see someone, e.g. "Anna Novak"; later "Anna" also resolves to her). Colleagues only by name; never tag the user themself.
- `topics`: 1–4 short tags for things that recur across projects: systems ("Supabase", "HubSpot", "Salesforce"), workstreams ("pilot feedback", "AI fields", "pricing benchmarks"), recurring problems. Reuse existing topic names exactly; create a new one only when nothing fits. No generic tags ("meeting", "work", "update").
- `related_projects`: other project slugs the item touches (e.g. a Atlas session that decides something for `pricing-calc`). Plain mentions of project names are detected automatically.
- When a source says who someone is (role, team, what they own) and the entity has no notes yet, call `upsert_entity` with short work-only notes ("Sales ops, owns the pricing page, leaving soon").

## 2. Calendar

`list_events` for today (local, whole day). Keep meetings with at least one other attendee that the user didn't decline; drop focus time, OOO and all-day blocks. `set_events(today, [...])` with start/end as `HH:MM`, title, attendees (first names). If you run after 16:00 local, also set tomorrow.

## 3. Meetings in the window

Search meetings that started inside the window (every connected notetaker; the same meeting may be in several, keep one). For each, read the summary and action items (not the full transcript).
- `push_context` kind `meeting`: title, 3–6 bullet body (decisions, what was agreed, numbers), people, `source_ref` = meeting id or link, `ts` = start, `project` when it clearly belongs to one.
- Action items the user owns → `create_task` (`created_by: "claude"`, `source: "meeting <date> <title>"`, `source_ref`, `due` by the date rule in step 6).
- Things someone else promised the user → `create_task` with `waiting_on: "<name>"`.

## 4. Slack

Search messages in the window that mention the user or are DMs to the user, plus the user's own messages that promise something ("I'll send", "pošlu", "udělám"). Ignore bots, channel joins, emoji-only replies and automated posts (bots, digests, status logs).
- Something the user needs to answer or do → `create_task` (`source: "slack #channel / DM <name>"`, `source_ref` = message link).
- An important thread (decision, new request, blocker) → `push_context` kind `slack`.

## 5. Sessions and commits, per project

For each project in the collect digest (skip `exclude`; skip `scratch`/`home` sessions that are clearly personal or throwaway):
- One `push_context` kind `session` per session: title = the session title (or a short one you write), body = 3–6 bullets of what was done, decided or found, `source_ref` = `<session id>@<local date of the session's activity>` (a session that continues on another day gets a new item instead of overwriting the earlier one), `ts` = session end. The user's prompts show intent; Claude's replies, commits and files show results. When only a prompt says it, keep the claim modest.
- Commits → mention them in the session body, or one `push_context` kind `commit` per project if there was no session.
- `upsert_project`: `left_off` = where the user stopped (1–3 concrete sentences: what state the work is in, what's open), `next_step` = the single next action, `last_activity` = the latest session/commit time. Set `summary` only if empty (one sentence: what the project is). Map folders to slugs as they are (`acme-web` stays `acme-web`); give `name` a readable form on first sight (e.g. `acme-web` → "Acme (website)" if the sources say so).
- Tasks: create one for every concrete plan or promise ("udělám", "pošlu", "next", "zítra", agreed follow-ups, TODOs in replies the user accepted). Short imperative titles. Before creating, check the open tasks for the same thing in other words; if it exists, update it instead (e.g. new due date). Apply step 6 (date, already done) to every task you create.
- Close tasks: if a session, commit or message proves an open task is finished, `update_task` → `status: "done"` with `evidence` = what proves it, with its link or ref (it goes into the task's notes). Never close a task on a promise alone. The server allows 10 closes per run; if it refuses more, list the remaining ones in the brief for the user to close. Never delete or rename tasks the user created (`created_by: "me"`) beyond marking them done.

## 6. Dates, finished work and waiting on

For every task you create in steps 3–5, and for the open tasks:
- **Date.** Set `due` whenever the source gives one: an exact date, a weekday, or a relative deadline ("tomorrow", "by Friday", "do pátku", "do konce týdne", "next week" → Monday of next week, "end of the month" → its last working day). Resolve it against the date of the source, not today, and add the phrase to the notes (`due from "by Friday", <source>`). No date words in the source → no `due`; never guess one. When a source in the window gives a date to an open task that has none, or moves it, `update_task` with the new `due` and the same kind of note.
- **Dropped last week?** Optional, once per run before creating tasks: `get_task_history` with `kind: "triage"`, `value: "dropped"` and `since` seven days ago lists the new tasks the user dropped at triage, each with its title, project and source. Use it as guidance only: when a candidate is the same kind of task from the same kind of source (e.g. housekeeping chores from sessions, or FYI messages from one channel), don't create it. It never overrides an explicit commitment or request in a source, and it is no reason to close or drop anything.
- **Already done?** Before `create_task`, check the rest of the window (later prompts and replies, other sessions, commits, Slack) for proof that the work was finished. If it was, don't create the task; the session's context item already says what was done.
- **Waiting on.** For each open task with `waiting_on`: if a message, meeting or session in the window shows that the person answered or delivered, `update_task` → `status: "todo"` and append a line to the notes (`[reply <date>] <name>: <one line> (<source ref>)`), keeping the existing notes. A waiting task with no `due` gets one: 3 working days after its last change (`updated_at`), or today if that has passed. That date is when the user follows up.

## 7. Brief

`write_brief` for today, in `language`, 4–8 short lines of markdown, addressed to `userName`:
1. One line: what today is about (main meetings, main project).
2. "Start with": the 1–3 tasks that matter most today (due, blocking others, or promised to someone), each with its project and `#id`. If fewer than 3 tasks are due today, suggest up to 2 open tasks without a date that fit today (priority, age, today's meetings), with `#id` and why, so the user can plan them on Today.
3. Waiting on with a follow-up date of today or earlier → suggest a nudge: who, about what.
4. Anything new and important from yesterday (a decision, a request, a risk).
No filler, no greetings beyond the first word, no emoji.

## 8. Finish

`record_sync` with `window_start`, `window_end` (the time you started) and a one-line `summary` (counts: context items, tasks created/closed/dated, waiting tasks answered; sources that failed or are not connected; a connected source with nothing in the window needs no mention). If the window covers more than one working morning, start the summary with "catch-up of N days". Print the same line. `record_sync` also saves the day's database backup; if its result has `backup_error`, add "backup failed: <error>" to the printed line.

## Rules

- Project names are short (1–3 words, e.g. "Atlas", "Website", "Pricing calculator"); the longer description goes in `summary`. Never rename a project the user already renamed.

- Never invent. Every task and context item has a `source` / `source_ref`. No source → leave it out.
- Never ask about a task's due date or project, even though `create_task` answers with `missing`, `due_options` and `project_options`: that hint is for conversations with the user. Here, set `due` and `project` only when the sources prove them and leave them blank otherwise; the user fills them in during triage.
- Personal topics (career, salary, health, private chats) never enter the cockpit, even if they appear in prompts.
- Customer data stays as it is in the sources; this is the user's private local database.
- Task history records who changed a task. Your changes read "by sync" only when this run was started by `scripts/run_sync.sh` or `scripts/run_backfill.sh` (they set `COCKPIT_ACTOR=sync`); in a session or a desktop scheduled task they read "by Claude". Nothing to do about it; don't describe it otherwise in the summary.
- Re-running is safe: `push_context` with the same `source_ref` updates, `create_task` returns `duplicate: true` for the same task worded differently or one the user dropped, so don't retry it unless you are sure it differs (`allow_similar`). Still check before creating.
