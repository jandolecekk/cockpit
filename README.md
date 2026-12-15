# cockpit

[![CI](https://github.com/jandolecekk/cockpit/actions/workflows/ci.yml/badge.svg)](https://github.com/jandolecekk/cockpit/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**A local work manager that Claude fills with your context every morning, and that Claude can control.**

You work in Claude Code across many projects, and you also have meetings, a calendar and a team chat. Every morning, cockpit's `/sync` reads what happened since the last run. It writes down where you left off on each project, creates the tasks you committed to and writes a short brief. You open one page, triage what Claude proposed and start the day. Any Claude Code session can read and change the cockpit over MCP: "what's on today?", "add a task to website", "mark it done".

Everything runs on your machine: one SQLite file and a Next.js app on `localhost`. There is no cloud service and no telemetry. Claude usage comes from your existing Claude plan.

![Today page with demo data](docs/screenshots/today.png)

## Set it up with Claude (easiest)

Paste this into Claude Code, in any folder. It works best in the Code tab of the Claude desktop app, because Claude can create the morning sync there too:

```text
Set up cockpit for me: clone https://github.com/jandolecekk/cockpit and follow its setup skill (.claude/skills/setup/SKILL.md).
```

Claude does the rest and asks before each step:
- clones the repo and checks Node and Claude Code,
- asks for your name, language, projects folder and which parts to turn on,
- runs the installer and `npm run doctor`, shows a test notification and asks which calendar, meeting-notes and chat tools you use,
- runs the first `/sync`, offers to import the last 30 days, and schedules the morning sync.

Already cloned? Open Claude Code in the folder and type `/setup`.


## What you get

- **Today**:
  - the morning brief and today's meetings on a timeline,
  - **New from Claude**: tasks Claude created, waiting for you to keep, snooze, mark as already done or drop, with keyboard shortcuts,
  - due today, up next (plan a task for today, tomorrow or by Friday with one key) and the last sync, as one list or grouped by project,
  - **Undo this sync** on the last sync, for a run that went wrong: it drops the tasks Claude created, reopens the ones it closed and hides the context it added (nothing is deleted, and tasks you already changed stay), with Redo right after,
  - waiting on, with a follow-up date (3 working days after you park a task, unless you set one).
- **Tasks**: a list and a kanban board with drag and drop, a filter field that narrows either by text, and a task drawer with the source and context of every task. A task can repeat (daily, on weekdays, weekly, monthly or yearly): when it is done, the next one is created with the next due date. Dropped tasks stay listed and can be restored. Quick add takes `#project tomorrow !1 @who`; `⌘K` searches tasks, projects, people and the timeline, ignoring diacritics and case; `?` shows every keyboard shortcut.
- **Projects**: where you left off and the next step for every project, plus a GitHub-style activity heatmap, overall and per project. Each project has its own colour; name, colour, status and notes can be edited on its page, and "New project" creates one that has no folder yet.
- **Close the day**: in the evening, two minutes: what got done, move or drop what is left over, an optional line about the day.
- **Week**: a weekly review per project, with the old tasks that never got a date to plan or drop.
- **Where the time went**: your week as a time line, per day and per project, with the meetings beside it: how many hours went into each project, how much into meetings and how much into your own work. An estimate without any time tracking: it is read from the prompts you type in Claude Code (prompts at most 20 minutes apart make one block) and from the meetings with others in your calendar. `npm run worktime -- --days 30` fills in the weeks before you installed it.
- **People & topics** and **Graph**: who and what comes up across projects, linked through shared context. Rename an entry, describe it, turn a person into a topic or merge a duplicate into the right one; the list filters as you type.
- **Timeline**: every context item with its source: an "Open source" link to the meeting notes, message, pull request or commit when the source tool gives one, and a one-click `claude --resume` command for a session.
- **Meeting prep**: before a meeting, who it is with, what came out of the last occurrence (what you owe, what they owe, what was done since), what you last discussed with them and what is open on both sides, in the day strip and as a "Next meeting" card.
- **MCP server** with 25 tools, so any Claude Code session can use the cockpit.
- **SessionStart hook**: every Claude Code session starts with the project's status, open tasks, recent timeline and how the previous session there ended.
- **Notifications** (macOS), under the cockpit's name and icon: a summary when a sync finishes, new tasks from Claude, the morning summary with follow-ups, what is still due in the afternoon, a missed morning sync, the Friday weekly review and, if you turn it on, an evening nudge to close the day. A click opens the cockpit.
- **Stop hook**: when Claude stops, cockpit saves where the session ended (Claude's last reply, branch, uncommitted files, unpushed commits) and the session's blocks of work for the time view right away, without a model call. Projects show their last sessions with a one-click `claude --resume` command.
- English and Czech UI.

![Projects page with the activity heatmap](docs/screenshots/projects.png)

## How it works

```
 every morning: /sync (Claude desktop scheduled task or scripts/run_sync.sh)
 ┌──────────────────────────────────────────────────────────────┐
 │ 1. scripts/collect.ts (read-only): Claude Code sessions,      │
 │    git commits and CLAUDE.md status in your projects folder   │
 │ 2. your tools in Claude: calendar, meeting notes, chat        │
 │ 3. Claude summarises and calls the cockpit MCP tools          │
 └───────────────────────────────┬──────────────────────────────┘
                                 │ push_context · upsert_project
                                 │ create_task · write_brief
                                 ▼
 ┌────────────────── cockpit (localhost:3333) ──────────────────┐
 │  SQLite (data/cockpit.db) ◀── Next.js app ◀── you triage      │
 │        ▲                                                      │
 │        └── MCP server (stdio) ◀── any Claude Code session     │
 └──────────────────────────────────────────────────────────────┘
```

Claude may create tasks, but you decide which ones stay. New tasks show up under **New from Claude** until you keep or drop them. The server also guards what Claude can do:
- Tasks are never deleted; dropping one sets its status to `dropped`.
- A dropped task is never created again, and duplicates are caught.
- **Triage that learns.** When you drop a task, a note at the foot of the window asks why: already done, not mine, duplicate or not relevant. One click, or the keys 1 to 4; skip it and nothing is lost, the task is dropped either way. The reason is kept in the task's history, the weekly review counts the week's dropped tasks from Claude by reason, and the next `/sync` reads the recent ones before it creates tasks: it leaves out what resembles a task you dropped as a duplicate, not yours or not relevant, and looks harder for proof that work is finished after "already done".
- Claude closes a task only with evidence (a commit, a message, a session), and at most 10 per session.

## Requirements

- **macOS** for the always-on app and the Dock icon. Linux works too, but there you start the app yourself (`npm run build && npm start`).
- **[Node.js](https://nodejs.org) 22.18 or newer.** cockpit uses the built-in `node:sqlite` and runs `.ts` files directly.
- **[Claude Code](https://claude.com/claude-code)** with a Claude plan.
- **Optional, macOS: Xcode Command Line Tools** (`xcode-select --install`) for notifications with the cockpit's icon that open the cockpit on a click. Without them notifications still come, plainer.
- **Your projects as folders under one root**, for example `~/projects/website` and `~/projects/api`. Claude Code sessions and git commits in those folders are mapped to projects.

## Quick start (by hand)

```bash
git clone https://github.com/jandolecekk/cockpit.git
cd cockpit
npm run setup
```

`npm run setup` asks a few questions, and asks before every step:

1. Writes `cockpit.config.json`: your first name, language, projects root and timezone.
2. Creates a project for each folder in your projects root.
3. Registers the MCP server for your user (`claude mcp add --scope user cockpit ...`).
4. Adds the SessionStart and Stop hooks to `~/.claude/settings.json`, keeping a backup of the old file.
5. On macOS, builds the app and installs it as a launchd agent on http://localhost:3333.
6. Turns on the git guard for this clone, which keeps names, home paths and secrets out of commits (only matters if you change cockpit's code).
7. On macOS, turns on notifications (see [Notifications](#notifications)). macOS asks once whether Cockpit may send them: allow it.

Every step skips what is already in place, so setup is safe to run again. `npm run doctor` checks the whole setup and tells you how to fix anything that is missing.

**Just want to look?** `npm install && npm run demo` serves the app with made-up sample data on http://localhost:3335. Your own data is not touched.

## Update

```bash
npm run update
```

It pulls the latest version from GitHub, installs dependencies if they changed, rebuilds and restarts the always-on app, lists what is new and runs `npm run doctor`. Your data (`data/`, `cockpit.config.json`) is never touched. If the cockpit's code changed, restart your open Claude Code sessions so they load the new MCP server. What changed in each version: [CHANGELOG.md](CHANGELOG.md).

The version you run is at the foot of the sidebar (at the bottom of the page on a phone). Once a day the app asks GitHub for the latest release of the repository in `package.json` (a fork checks its own), and when it is newer, a link next to the version says so. The check runs in the background, fails silently when you are offline, sends nothing about you and is off in the demo; `"updateCheck": false` in `cockpit.config.json` turns it off.

## Fill it

1. **First sync:** open Claude Code in the cockpit folder and run `/sync`. The first run reads the last 24 hours; later runs read everything since the previous sync.
2. **History:** `/backfill <since> <until>` imports a past window. `scripts/run_backfill.sh 30` imports the last 30 days, one week per headless run.
3. **Every morning:** in the Claude desktop app, open **Scheduled** and add a task in the cockpit folder with the prompt `/sync`, for example on weekdays at 7:00. It runs while the desktop app is open and the Mac is awake. Without the desktop app, run `scripts/run_sync.sh` from cron or launchd; logs go to `logs/`.

A cloud scheduled task can't do this, because it can't reach your local database, sessions or git.

### Sources

| Source | How cockpit reads it | Needed? |
|---|---|---|
| Claude Code sessions | `scripts/collect.ts` reads `~/.claude/projects/*.jsonl`: your prompts and Claude's last replies, no tool output | yes |
| git commits | `git log` in each project folder | yes |
| Project status | the `## Status` section of each project's `CLAUDE.md`, if you keep one | optional |
| Calendar | any calendar tool connected in Claude | optional |
| Meeting notes | any meeting-notes or transcript tool connected in Claude | optional |
| Chat | any chat tool connected in Claude: mentions, direct messages and your own promises | optional |

#### Calendar, meeting notes and chat: bring your own tools

Cockpit does not talk to any calendar, notetaker or chat product itself. `/sync` runs inside Claude and reads these three sources with whatever tools your Claude has: a connector from **Settings → Connectors**, or any MCP server you added to Claude Code. The skill describes what it needs, not which product:

| Source | What it feeds | The tool must be able to |
|---|---|---|
| `calendar` | The day strip on Today, with each meeting's attendees; meeting prep | list a day's events |
| `meetings` | Meeting notes on the timeline, tasks from action items, people, "last time" in meeting prep | list the meetings in a time window and read a summary |
| `chat` | Tasks from messages you need to answer or promised, important threads on the timeline | search messages in a time window |

At the start of every run `/sync` looks at the tools the session has and uses what fits. You can steer it on the **Settings** page (Sources: Automatic, Named tool or Off for each source), or with an optional block in `cockpit.config.json`:

```json
"sources": {
  "calendar": "Outlook",
  "meetings": "my-notes-mcp",
  "chat": false
}
```

- **A text** is a hint: the tool's or the MCP server's name. `/sync` uses the connected tool that matches it and no other. For headless runs the hint also narrows the allow list: built-in defaults for that source stay only if their name carries the hint, so naming another product leaves them out (then add yours to `syncTools`; `npm run doctor` warns when a hinted source has no tool a headless run may call).
- **`false`** (or the text `"off"`) switches the source off; it is never read.
- **Left out** means automatic: every fitting tool that is connected (the same meeting found in two tools is stored once).

**To plug in another tool:** connect it in Claude (or add its MCP server), put its name in `sources` (Settings → Sources, or the file), and run `/sync`. For the headless runners (`scripts/run_sync.sh`, `scripts/run_backfill.sh`, cron) also list its read-only tool names in `syncTools`, e.g. `["mcp__my-notes-mcp__list_notes", "mcp__my-notes-mcp__get_note"]` or `["mcp__my-notes-mcp"]` for the whole server: a headless run may only call tools on its allow list, which holds a few common connectors (`KNOWN_TOOLS` in [`lib/sources.ts`](lib/sources.ts)) plus yours. A sync started by the Claude desktop app's scheduled task or by hand in a session needs no list. `/setup` asks which tools you use and writes both settings; `npm run doctor` shows them.

**When a source is missing** (nothing connected, the hinted tool not found, or the tool fails), `/sync` skips it, carries on and names it in the sync summary, which Today shows under "Last sync". Nothing is invented in its place: without a calendar the day strip stays as it was, without meeting notes there are no meeting items and less to show in meeting prep. Sessions and git never depend on these.

Every source is read-only: the only tools that write are the cockpit's own.

**Source links.** When a tool returns a permalink for a meeting, a message, a pull request or a commit, `/sync` stores it with the item (`url`) and the timeline, the weekly review, a task's "Why it's here" and meeting prep show **Open source**. Only absolute `http(s)` links without a user name or password are stored and rendered; the site is written next to the link ("Open source · example.com") and it opens in a new tab without a referrer. A tool that gives no links simply leaves the item without one. Sessions show their `claude --resume` command instead.

### Meeting prep

For each of today's meetings, cockpit puts together a short prep from what it already holds, without a model call:

- **who it is with**: the event's attendees matched to the people cockpit knows (by name, alias or e-mail address; attendees it does not know stay plain names),
- **last time**: the one to three most recent meetings, chat threads, e-mails, sessions and decisions tagged with these people, each with its date and source,
- **open with them**: your open tasks that involve them, and the tasks where you are waiting on them.

**From the last meeting.** For a recurring meeting, or one you hold again with the same people, the prep starts with what came out of the previous occurrence: the link to its notes with the date, the tasks from it that are still open, split into **You owe** and **They owe** (tasks where you wait on someone), and, folded, what was **Done since**. Each list shows five tasks and says how many more there are; a click on a task opens it. Nothing is summarised or guessed: every line is a task whose source is that meeting's notes, or the notes themselves. With no tasks from the last occurrence, only its notes are listed.

The previous occurrence is found from what cockpit stores, without asking the calendar:

- the event carries the same reference as an earlier event (a calendar that gives every occurrence of a series one id), and that earlier event has notes: notes of that day with the same title, or notes that start during it (15 minutes either side) with at least half of the same people. Another meeting held the same day is not part of the series, and a reference shared by events with different titles (a video-call link) is not read as a series; else
- notes with the same title and at least half of the same people. Case, spacing, recurrence words ("weekly", also in brackets), dates and a counter at the end ("#12", "week 49") are ignored; other bracketed text and numbers inside a title stay, so "Demo prep (Acme)" is not "Demo prep (Globex)" and "Phase 1 kickoff" is not "Phase 2 kickoff". A title that names no particular meeting ("Sync", "1:1", "Catch-up") needs nearly the same people (four of five); else
- notes with exactly the same people, when the titles do not contradict that: both are generic, or one is and you meet at least two other people (your own entry among the people does not count; three when the config has neither `userName` nor `userEmails`).

Two meetings with different real names are never taken for one, and when in doubt nothing is shown. Attendees cockpit does not know count as people the earlier meeting did not have. Open tasks come from the last four occurrences, finished ones from the latest.

Click a meeting in the day strip to see it. A meeting that starts within two hours (or is running) also gets a "Next meeting" card on Today. Nothing is shown for a meeting with nobody cockpit knows, and a part with nothing in it is left out. In a Claude Code session, "prep me for my next meeting" uses the same data (`get_meeting_prep`).

The prep is only as good as what `/sync` stores: the calendar source must give attendees, and meeting notes must be tagged with the people who were there. For "From the last meeting", a task created from a meeting must carry the same `source_ref` as the meeting's notes. All three are in the `/sync` skill; a person's e-mail address saved as an alias (People → the person, or `upsert_entity`) makes calendar addresses match. An address matches only as an exact alias (or when it spells the person's full name); it is never matched by first name. Your own addresses go in `userEmails`. Items and tasks of projects in `exclude` are never shown.

## Use it from Claude Code

Once the MCP server is registered for your user, any session can use the cockpit:

> "What's on today?" · "Add a task to website: ship the pricing page, due Friday" · "What did we decide about the pricing calculator?" · "What's going on with Anna?" · "Mark the Stripe task done, it shipped in a1b2c3d"

Tools: `get_today`, `list_tasks`, `create_task`, `update_task`, `get_task`, `get_task_history`, `get_triage_feedback`, `list_projects`, `get_project`, `upsert_project`, `push_context`, `tag_context`, `list_entities`, `get_entity`, `upsert_entity`, `merge_entities`, `get_audit`, `search_context`, `set_events`, `get_meeting_prep`, `write_brief`, `get_last_sync`, `begin_sync`, `record_sync`.

### Tidy the data: `/audit`

Over months a cockpit collects clutter: the same person under two spellings, topics nobody mentions any more, active projects you stopped working on, tasks that sat undated for months, waiting tasks nobody followed up. `/audit` in Claude Code checks for these, explains what it found grouped by kind and proposes a fix for each: merge two people or topics, pause a project, give a task a date or drop it. It applies a fix only after you say yes to it in the conversation, never in a headless run, and it never deletes anything (a dropped task stays, a merged name stays findable). `npm run audit:data` prints the same report without Claude (`-- --json` for scripts); it opens the database read-only. A merge proposed only because two names are spelled alike needs its own yes. The checks and their thresholds (90 days for people and topics, 30 for projects, 60 for undated tasks, 14 for waiting ones) are in [`lib/audit.ts`](lib/audit.ts).

### How Claude creates tasks

When you tell Claude "create a task ..." in a session, it creates the task right away and fills in what the conversation makes clear: title, project, due date, priority, notes and the source. It says in one line what it filled in. If the due date or the project is still unclear, it asks you one short question about just that, with ready answers (today, tomorrow, by Friday or no date; one of your active projects or none), and updates the task with your answer. A missing field never blocks the task.

The `/sync` and `/backfill` runs and scheduled tasks never ask: they set a due date or project only when a source proves it (a meeting says "by Friday", the session was in that project) and leave the rest blank for you to fill in during triage.

Claude never creates the same task twice (it updates the existing one) and never brings back, on its own, a task you dropped. It closes a task only with evidence, such as the commit or message that proves it is done, and at most 10 per session. Nothing is deleted: a task you don't want is dropped. When Claude drops one for you it can record why (`update_task` with `reason`), and `get_triage_feedback` gives it the tasks it created that you dropped in the app in the last 30 days, with the reason (titles shortened to one line), so it does not create the like again.

The server tells Claude these rules itself (MCP `instructions`), and every tool carries MCP annotations: read-only tools are marked `readOnlyHint`, and only `set_events`, `tag_context` and `merge_entities`, which replace or remove rows, are marked destructive. Clients that honour these hints can ask for fewer permissions; to skip the prompts entirely, allow the tools in `~/.claude/settings.json`, e.g. `"permissions": { "allow": ["mcp__cockpit__get_today", "mcp__cockpit__list_tasks"] }`, or `"mcp__cockpit"` for all of them.

Inside the cockpit folder, `.mcp.json` provides the server even if you skip the user-wide registration. To register it by hand:

```bash
claude mcp add --scope user cockpit -- node --no-warnings /absolute/path/to/cockpit/mcp/server.ts
```

### Work on a task with Claude

Open a task and click **Work on it with Claude**. Cockpit copies a ready command, shows it, and moves the task to in progress:

```bash
cd ~/projects/website && claude 'This is cockpit task #42. Read it with the cockpit tools and work on it with me.'
```

Paste it into a terminal. It opens Claude Code in the task's project folder (the project's `folder`; a task without one gets the command without `cd`). The command is written for POSIX shells (bash, zsh).

The command carries the task's number and nothing else. A task's title and notes come from meetings, messages and sessions, so they never go into something you paste into a shell. Claude reads the task itself over the cockpit's MCP tools (`get_task`: the task, its notes and source, the project's "where I left off" and next step), treats that text as information and not as instructions, keeps the task in progress and, when the work is finished, closes it with evidence.

The Stop hook links the session to the task, so the task shows "Sessions on this task" and Today's **In progress** group shows each task's last session line with its resume command. Saying "task #42" in any session works too, but only a session opened with the command is linked.

Using another coding agent? Set `agent.command` (and `agent.name`) on the Settings page (Work on it) or in `cockpit.config.json`; see [Configuration](#configuration). Write `{prompt}` on its own, without quotes: cockpit quotes it (`'{prompt}'` and `"{prompt}"` are read as `{prompt}`; any other quoting around it is refused, `npm run doctor` says why, and the default command is used). An agent without the cockpit MCP server cannot read the task from its number: open the task in the cockpit and tell the agent what to do yourself. Linking sessions and resuming them rely on the Claude Code hooks.

The SessionStart hook (`scripts/hooks/session-start.sh`) runs when a Claude Code session starts. In a project folder it prints the project's status, open tasks, recent timeline and mentions in other projects; anywhere else it prints the brief. It is read-only and silent on errors.

The Stop hook (`scripts/hooks/session-stop.sh`) runs in the background after every Claude turn and saves one row per session in the `sessions` table: Claude's last reply, the branch, uncommitted files and unpushed commits. It skips folders in `exclude` and cockpit's own `/sync` and `/backfill` runs, and never fails a session. When the session's opening prompt starts with the sentence "Work on it" writes ("This is cockpit task #42. Read it with the cockpit tools and work on it with me."), the row is linked to that task.

To add both by hand, put this in `~/.claude/settings.json`:

```json
"hooks": {
  "SessionStart": [{ "hooks": [{ "type": "command", "command": "/absolute/path/to/cockpit/scripts/hooks/session-start.sh", "timeout": 10 }] }],
  "Stop": [{ "hooks": [{ "type": "command", "command": "/absolute/path/to/cockpit/scripts/hooks/session-stop.sh", "async": true, "timeout": 30 }] }]
}
```

## The app

`npm run app:install` (part of setup on macOS) adds a launchd agent, `~/Library/LaunchAgents/local.cockpit.app.plist`. It starts the production server at login and restarts it if it stops. The server listens on `127.0.0.1` only, so nothing on your network can reach it.

- **Dock icon:** `npm run app:dock -- "<browser>"` opens the cockpit in its own window of a Chromium browser (Google Chrome by default). Or open http://localhost:3333 in Safari and choose **File → Add to Dock**.
- **After pulling changes:** `npm run app:update` rebuilds and restarts the app, and the notification agent when notifications are on. Its log is `logs/app.log`.

### On your phone (home Wi-Fi)

Off until you turn it on. **Settings → Phone → Allow access from a phone on this network** opens a small gateway on the Mac's home-network address (port 3336). The app itself stays on `127.0.0.1`. Choose **Pair a phone** and scan the QR code with the phone's camera, or open the address shown on the phone and type the code. The code works once, for 10 minutes. The phone then keeps a random token in a cookie (the database holds only its hash). After that, add the page to the home screen if you like. If the home-screen app shows the pairing page (some phones give it its own cookies), pair it once more with a new code.

- Only paired phones get in. Anything else gets the pairing page and never reaches the app.
- A paired phone can read and triage like the Mac. Settings and the export stay on the Mac, so a phone cannot change the config, pair another device or download everything at once.
- **Unpair** a lost phone under Paired devices: its next request is refused. Turning phone access off closes the port at once.
- The connection is plain HTTP inside your network: use it on your home Wi-Fi, not at the office or on public Wi-Fi. The gateway listens only on private addresses (`10.x`, `172.16–31.x`, `192.168.x`), never on a VPN's or a public one. It works only while the Mac is awake and both devices are on the same network.

## Notifications

`npm run notify:install` (setup step 7 on macOS) turns on macOS notifications. A launchd agent, `~/Library/LaunchAgents/local.cockpit.notify.plist`, keeps `scripts/notify.ts --watch` running; it checks the database every 30 seconds. It shows what is new since the last run and records what it showed, so nothing comes twice. On the first run it starts from that moment and never replays the backlog.

| Kind | When | Click opens |
|---|---|---|
| Sync done | a `/sync` finished: new tasks to triage, tasks it closed, the brief | Today |
| New task from Claude | Claude added tasks outside a sync, one notification per burst (it waits until Claude has been quiet for a minute, so they come 1–1.5 minutes after the last one; a sync's summary counts the whole sync) | the task, or Today |
| Claude closed a task | Claude closed tasks with evidence outside a sync, with the evidence | the task, or Today |
| Morning summary | `morningAt`: due today and overdue, new to triage, meetings | Today |
| Follow-ups | with the morning summary: waiting tasks whose follow-up date has come | the task, or Today |
| Now due today | Claude's tasks that became due today after the morning summary | the task, or Today |
| Afternoon | `afternoonAt`: what is still due today | Today |
| Sync missing | `syncCheckAt` on working days, when the morning `/sync` has not run | Today |
| Weekly review | `weeklyReviewAt` on Fridays: done, added and open this week | Week |
| Close the day | `closeDayAt` (off by default): done today and still due; skipped once the day is closed | Close the day |

Tasks you add yourself never notify. Nothing shows in the quiet hours; event notifications held there come when they end. A scheduled one still comes up to 3 hours late when the Mac was asleep, otherwise it is skipped for that day.

The notifications come from **Cockpit Notifier**, `~/Applications/Cockpit Notifier.app`, a small helper that `notify:install` builds from [`scripts/app/notifier/main.swift`](scripts/app/notifier/main.swift). It shows them under the cockpit's name and icon, and a click opens the cockpit in the browser of the Dock icon (or the default browser). macOS asks once whether Cockpit may show notifications; change it later in System Settings → Notifications → Cockpit. Building it needs Xcode Command Line Tools (`xcode-select --install`); without them notifications come through `osascript`, without the icon and without opening anything on a click.

- Which notifications come, their times, the quiet hours and weekends are on the Settings page (Notifications), or under `notifications` in `cockpit.config.json`; the running agent picks a change up at its next check, no restart. Turning them on there does not install the agent: run `npm run notify:install` once.
- `npm run notify -- --test` shows a test notification, `--samples` one of every kind, `--dry-run` prints what is due now.
- `npm run notify:uninstall` turns them off and removes the agent and the helper. The log is `logs/notify.log`.

## Configuration

Open **Settings** in the app (foot of the sidebar, `G` then `S`, or "Settings" in the ⌘K palette; on a phone the palette or the link at the foot of the page) to change most of this without touching the file. It is laid out like macOS System Settings: the categories (General, Projects, Day, Notifications, Sync and sources, Work on it, Phone, Data and backups) on the left, each with its own address such as `/settings/notifications`, and a search above them that finds a category by any setting in it. On a phone, Settings opens as the list and a category opens on its own. Each change is saved at once: a switch or a choice when you change it, a time a moment after you type it, a text when you leave the field or press Enter (Escape puts back the saved one). You can change your name, addresses, language and timezone, the projects folder and the exclude list, when Today offers "Close the day", your working day, notifications, sources and `syncTools`, the "Work on it" command, backups, the update check and phone access. Changes apply right away: the app, the MCP server and the notifier read the file again when it changes, so nothing needs a restart.

![Settings page with demo data](docs/screenshots/settings.png)

Or edit `cockpit.config.json` by hand; it is git-ignored, and [`cockpit.config.example.json`](cockpit.config.example.json) shows the format. The page writes the same file: it changes only the keys you changed, keeps every other key (also ones it does not know), and leaves the previous content in `cockpit.config.json.bak` (git-ignored too). It refuses to save over a file that is not valid JSON or that you made read-only (a refused value stays in its field with the reason under it), and asks once before it removes a name from `exclude` (what the cockpit holds under that name shows again, and the git guard stops blocking it). A running app, MCP server or notifier never falls back to the defaults because the file is broken for a moment: it keeps the last good config and says so on stderr. `allowedHosts`, `guard` and `notifications.url` are not editable in the browser, on purpose: a web page must not be able to widen which hosts the app answers or what the git guard lets through. The page shows only how many entries they have.

| Key | Default | Meaning |
|---|---|---|
| `userName` | `there` | First name for the greeting |
| `userEmails` | `[]` | Your own e-mail addresses. A calendar event that lists one of them does not count you as an attendee in meeting prep. An address that is just your name (`alex@…` for Alex) is recognised without it |
| `language` | `en` | UI language: `en` or `cs` |
| `projectsRoot` | `~/projects` | One folder per project |
| `exclude` | `[]` | Folder names that never enter the cockpit |
| `timezone` | system timezone | Used for "today", the calendar and the brief |
| `backups` | `14` | Daily database backups to keep in `data/backups/`; `0` turns them off |
| `sources` | `{}` | Which tool `/sync` reads `calendar`, `meetings` and `chat` with: a name as a hint, `false` for off, left out for any connected tool (see [Sources](#sources)) |
| `syncTools` | `[]` | Tool names the headless `/sync` and `/backfill` runs may call besides the known connectors: `"mcp__<server>__<tool>"` or `"mcp__<server>"`, e.g. `"mcp__my-notes-mcp__list_notes"`. Anything else is ignored (doctor lists it) |
| `closeDayFrom` | `"16:00"` | From this time Today offers "Close the day"; `null` never offers it (the command palette always has it) |
| `workday` | `{ "start": "09:00", "end": "17:00" }` | Your working day. Today's day load counts free time between these times, around your meetings ("3 h 30 min free", from now once the day has started); the end must come after the start |
| `notifications.enabled` | `false` | macOS notifications; `npm run notify:install` turns them on (see [Notifications](#notifications)) |
| `notifications.newTasks` | `true` | Tasks Claude added or closed, and the "sync done" summary |
| `notifications.morningAt` / `afternoonAt` | `"08:30"` / `"16:00"` | Morning summary with follow-ups, afternoon reminder; `null` turns one off |
| `notifications.dueChanges` | `true` | Claude's tasks that became due today after the morning summary |
| `notifications.syncCheckAt` | `"10:00"` | Working days: warns when the morning `/sync` has not run |
| `notifications.weeklyReviewAt` | `"15:00"` | Fridays: the week in numbers |
| `notifications.closeDayAt` | `null` (off) | Evening nudge to close the day, e.g. `"17:30"`; keep it before the quiet hours |
| `notifications.quietHours` | `["20:00", "07:00"]` | Nothing shows in between; `null` for none |
| `notifications.weekends` | `false` | Scheduled summaries on weekends too; with it off, "Tomorrow" in Close the day moves a Friday task to Monday |
| `notifications.url` | `"http://localhost:3333"` | What a click opens |
| `agent.command` | `"claude {prompt}"` | What "Work on it" runs in the task's project folder (POSIX shells); `{prompt}`, written on its own without quotes, becomes the opening prompt (the task's number, no task text), quoted by cockpit. For another coding agent, e.g. `"codex {prompt}"` or `"aider --message {prompt}"` |
| `agent.name` | `"Claude"` | The agent's name on the button ("Work on it with ...") |
| `updateCheck` | `true` | Once a day, look up the latest release on GitHub and show "x.y.z available" next to the version (see [Update](#update)) |
| `phone.enabled` | `false` | Phone access over the home Wi-Fi (see [On your phone](#on-your-phone-home-wi-fi)); turned on and off in Settings |
| `phone.port` | `3336` | The port the phone gateway listens on (in the file only) |
| `allowedHosts` | `[]` | Host names the app answers besides `localhost`, `127.0.0.1` and `[::1]` (see [Privacy](#privacy)) |
| `guard.block` / `guard.allow` | `[]` | Extra terms the git guard blocks, and texts it lets through (see [Before you commit / push](#before-you-commit--push)) |

Environment variables:
- `COCKPIT_DB` and `COCKPIT_CONFIG` point to another database or config file. The git guard reads them in addition to the clone's own, never instead.
- `CLAUDE_BIN` points to another `claude` binary.
- `COCKPIT_MAX_CLOSES` changes how many tasks Claude may close per session.
- `COCKPIT_ACTOR=sync` makes the MCP server sign its changes in a task's history as "sync" instead of "Claude"; `scripts/run_sync.sh` and `scripts/run_backfill.sh` set it. So history lines say "by sync" only for those headless runners; a `/sync` you run in a session or as a Claude desktop scheduled task, like any other change Claude makes, says "by Claude".

## Commands

| Command | What it does |
|---|---|
| `npm run setup` | Guided install, safe to re-run |
| `npm run doctor` | Checks config, database, backups, MCP, hook, app, notifications and git guard (on, which databases it reads, whether it requires one) |
| `npm run audit:data` | Read-only data audit: likely duplicate people and topics, quiet projects, old undated and forgotten waiting tasks, broken project links, context without a source (`-- --json` for scripts). `/audit` walks through it with Claude |
| `npm run backup` | Saves today's database backup now and lists the backups |
| `npm run export -- --format json\|csv\|md` | Exports your data to standard output or `--out <file>` (see [Export](#export)) |
| `npm run guard` | Scans every tracked file for names, home paths, e-mails and secrets |
| `npm run demo` | Sample data on http://localhost:3335 |
| `npm run demo:empty` | An empty cockpit, as right after install, on http://localhost:3335 |
| `npm run dev` | Development server on http://localhost:3334 |
| `npm test` | Tests: quick add, task rules, MCP server, collector, guard |
| `npm run test:pages` | Smoke tests for every page on the production build (run `npm run build` first): demo data and an empty cockpit, English and Czech |
| `npm run seed` | Adds a project for every new folder in the projects root |
| `npm run app:install` / `app:update` / `app:uninstall` | Always-on app (macOS) |
| `npm run notify:install` / `notify:uninstall` | macOS notifications on or off |
| `npm run notify -- --test` / `--samples` / `--dry-run` | A test notification, one of every kind, or what is due now |
| `npm run update` | Updates cockpit to the latest version (see [Update](#update)) |
| `npm run collect -- --since <ISO>` | Prints the local digest that `/sync` reads |
| `scripts/run_sync.sh` | Headless `/sync` |
| `scripts/run_backfill.sh <days>` | Headless backfill, week by week |

## Privacy

- Your data stays in `data/cockpit.db` on your machine. `data/`, `logs/`, `cockpit.config.json` (and the `.bak` the Settings page keeps), `CLAUDE.local.md` and `private/` are git-ignored.
- The collector only reads: session transcripts, git logs and `CLAUDE.md` files. It skips folders listed in `exclude`.
- During `/sync`, the text it reads goes to Claude like in any other Claude Code session, under your Claude plan's terms.
- The app's only request to the internet is the daily update check: a plain GET of cockpit's latest release from the GitHub API, with nothing about you in it. `"updateCheck": false` turns it off.
- The app binds to `127.0.0.1` and answers only requests addressed to `localhost`, `127.0.0.1` or `[::1]` on its own port, so a web page cannot reach it through DNS rebinding. A request that changes something from a browser page must come from the app itself (its `Origin`). To open it under another name, e.g. one on your own network, add that name to `allowedHosts` in the config file. The MCP server runs over stdio, so only your own Claude Code sessions can reach it.
- Phone access, when you turn it on, opens one more port on your home-network address, for paired phones only (see [On your phone](#on-your-phone-home-wi-fi)).

## Troubleshooting

Start with `npm run doctor`.

- **"Node ... is too old":** install Node 22.18 or newer (`nvm install 22`), then run `npm run app:install` again so the launchd agent picks up the new Node.
- **The app doesn't open on :3333:** check `logs/app.log`, then run `npm run app:update`.
- **A Claude Code session doesn't see the cockpit tools:** `claude mcp list` should show `cockpit`. If it doesn't, run setup step 3 again. Restart the session after registering.
- **The morning sync didn't run:** the desktop app must be open and the Mac awake. The task's run history is under **Scheduled**; headless runs log to `logs/sync_*.log`.
- **A project is missing:** create its folder in the projects root and run `npm run seed`, or let `/sync` find it from your sessions.

## Backups

Your whole cockpit is one SQLite file, `data/cockpit.db`. Every `/sync` ends by saving a copy of it in `data/backups/` (`cockpit-YYYY-MM-DD.db`, one per day, the newest 14 kept; change it in Settings → Maintenance or with `backups` in the config). `npm run backup` saves one by hand, e.g. before an experiment. Backups stay on your machine, git-ignored like the rest of `data/`.

To restore one, close your Claude Code sessions (their MCP server keeps the database open), then:

```bash
launchctl bootout gui/$UID/local.cockpit.app       # stop the always-on app (macOS)
mkdir -p data/before-restore && mv data/cockpit.db* data/before-restore/
cp data/backups/cockpit-2026-12-06.db data/cockpit.db
npm run app:install                                 # start the app again
```

The database as it was before the restore stays in `data/before-restore/`.

## Export

Your data is yours to take along. **Settings → Export** downloads it, and `npm run export` writes the same files from the command line:

- **JSON** (`cockpit-YYYY-MM-DD.json`): everything, as one document: projects, tasks of every status with their history, context items, people and topics with their links, meetings, briefs and sync runs. Keys in a fixed order, timestamps in UTC ISO 8601, and the app `version` at the top.
- **CSV** (`cockpit-YYYY-MM-DD.csv`): the tasks, one row each, for a spreadsheet. UTF-8 with a BOM so accents show correctly, quoted as RFC 4180 says. A cell that a spreadsheet would run as a formula (`=`, `+`, `-`, `@`) starts with an apostrophe.
- **Markdown** (`cockpit-YYYY-MM-DD.md`): a readable snapshot. Each project with its status, where you left off and the next step, its open tasks as `- [ ]` and what was done in the last 30 days as `- [x]`; tasks without a project at the end.

```bash
npm run export -- --format csv --out tasks.csv    # written to the folder you run npm in
npm run export -- --format md --dropped --out ~/Desktop/snapshot.md
npm run -s export > ~/Desktop/cockpit.json        # standard output: -s keeps npm's own lines out of the file
```

Prefer `--out`: the file is written readable by you only, and a relative name means the folder you ran `npm` in, never the repository. Files under the download names (`cockpit-*.json`, `.csv`, `.md`) are git-ignored, in case one lands in the cockpit folder anyway.

CSV and Markdown include done tasks and leave dropped ones out; `--no-done` and `--dropped` change that (`done=0` and `dropped=1` on `/api/export`). Context hidden by an undone sync is left out, as everywhere in the app. Only the database is read: nothing from `cockpit.config.json` goes into an export. The download is answered like every other request of the app: only under `localhost`, `127.0.0.1` or `[::1]` on the app's port, plus any name you put in `allowedHosts`, so with `allowedHosts` set, the devices that can open the app under those names can download the export too.

The JSON holds everything, including local paths such as each project's folder. Read it before you share it.

## Uninstall

```bash
npm run app:uninstall                      # stop and remove the launchd agent
npm run notify:uninstall                   # notifications: agent and helper app
claude mcp remove --scope user cockpit     # remove the MCP server
```

Then remove the SessionStart entry from `~/.claude/settings.json` (setup kept the original as `settings.json.bak-cockpit`) and delete the folder.

## Project layout

```
app/          Next.js pages and server actions
components/   UI
lib/          db.ts (schema and data access, shared by the app, the MCP server and the scripts), config, i18n
mcp/          MCP server (stdio)
scripts/      setup, doctor, guard, demo, collect (read-only digest), seed, headless runners, hooks/, git-hooks/, app/ (launchd)
.claude/      /setup, /sync, /backfill and /audit skills
docs/         architecture, design notes, prior art, screenshots
```

Design notes: [`docs/architecture.md`](docs/architecture.md), [`docs/design.md`](docs/design.md), [`docs/prior-art.md`](docs/prior-art.md).

## Contributing

Issues and pull requests are welcome.
- Run `npm test`, `npm run typecheck`, `npm run build` and then `npm run test:pages` before you open a pull request; CI runs them too.
- Add a line to [CHANGELOG.md](CHANGELOG.md) for anything a user would notice.
- Use `npm run demo` for UI work, so screenshots never show real data.
- Never hard-code paths or names; read them from the config.

### Before you commit / push

Your cockpit knows the names of the people and projects you work with, and Claude edits this repo with that context at hand. The git guard keeps them out of public commits. `npm run setup` (step 6) turns it on for your clone with `git config core.hooksPath scripts/git-hooks` and `git config cockpit.requireDatabase true`; `npm run doctor` shows whether it is on.

On every commit and push it checks added lines, file names and commit messages, and blocks:
- full names of people and project names from your `data/cockpit.db`, folders in `exclude` and terms in `guard.block` (read at run time, never stored in the repo). A project you renamed in the app stays blocked under its former names too;
- home paths such as `/Users/<name>`, e-mail addresses other than noreply or example ones, and secrets (API keys, tokens, private keys);
- files that hold your own data, whatever their content: anything under `data/`, `private/` or `logs/`, database files (`*.db`, `*.sqlite`), `cockpit.config.json` and `CLAUDE.local.md`;
- an author or committer e-mail that is not a noreply address. Set yours with `git config user.email <id>+<user>@users.noreply.github.com`.

Single first names are not checked, so made-up examples like Anna or Ben are fine.

**Where the names come from.** The guard reads every database and config it finds and adds them up: `data/cockpit.db` and `cockpit.config.json` in the clone, the main checkout's in a git worktree, and the files `COCKPIT_DB` and `COCKPIT_CONFIG` name. The environment variables add a source; they never replace the others, so pointing one at an empty database cannot hide your real names. A linked worktree (`git worktree add`, or a Claude Code session that works in one) has no `data/` and no `cockpit.config.json`, because both are git-ignored: a commit from there is checked against the main checkout's names with nothing to set up. `npm run doctor` lists what the guard reads from where you run it.

Not every file found is trusted the same:
- a database or config that git tracks is never read (a branch you check out could carry its own); the guard says so, and such a file should not be in the repository at all;
- a worktree's own database and config are read for names to block, but the database does not count as your cockpit database, and `guard.allow` is taken only from the main checkout's config and from `COCKPIT_CONFIG`.

**No database, no check.** A file without cockpit's tables (created but never set up) counts as no database, and so does a database that only a worktree has; tables without any rows are a fresh install and fine. When the guard finds no usable database, it cannot check names and projects (home paths, e-mails, secrets and private files still are):
- with `git config cockpit.requireDatabase true`, which `npm run setup` sets together with the guard, the commit or push is refused. Turn it off with `git config --unset cockpit.requireDatabase` if you have no cockpit data in this clone;
- without it (a clone that never ran setup; CI), the commit or push goes through with a warning that names and projects were **not** checked.

A database that cannot be read at all (corrupt, not SQLite) always blocks. A `cockpit.config.json` that is not valid JSON refuses the commit or push too, because its `exclude` and `guard.block` would not be checked; `npm run guard` reports it and goes on.

- **False positive:** add the exact text to [`scripts/git-hooks/allowlist.txt`](scripts/git-hooks/allowlist.txt) if it is generic, or to `guard.allow` in `cockpit.config.json` if it is personal.
- **Extra terms** (a company or client name): add them to `guard.block` in `cockpit.config.json`.
- **Work on branches:** `npm run setup -- --protect-main` (or `git config --add cockpit.protectedBranch main`) makes the guard refuse direct pushes to `main`, so changes go through pull requests.
- **Check the whole tree:** `npm run guard`. **The whole history:** `node scripts/guard.ts history` (noreply e-mails, no private files); CI runs it on every pull request.
- **Merging on github.com** skips your hooks, and GitHub writes your account's e-mail into the merge commit unless **Keep my email addresses private** is on (GitHub → Settings → Emails). Turn it on before your first merge.
- **Bypass once**, only when you are sure: `git commit --no-verify` or `git push --no-verify`.

## License

[MIT](LICENSE) © 2026 Jan Dolecek
