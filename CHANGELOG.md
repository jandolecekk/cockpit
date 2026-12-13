# Changelog

What changed for people who use cockpit. `npm run update` brings your copy up to date and lists what is new.
Versions follow [semantic versioning](https://semver.org): a new minor version adds features, a patch fixes bugs.

## Unreleased

**New**
- Meeting prep. Click a meeting in the day strip to see who it is with (people linked to their pages), what you last discussed with them (up to three items with date and source) and what is open on both sides: your tasks that involve them and the tasks where you wait on them. A meeting that starts within two hours also gets a "Next meeting" card on Today. It is computed from what the cockpit already holds, without a model call; with nothing to show, nothing is shown.
- MCP: `get_meeting_prep` (an event id or "next") returns the same prep, so "prep me for my next meeting" works in any Claude Code session.
- Bring your own calendar, meeting-notes and chat tools. `/sync` and `/backfill` no longer name specific products: they look at the tools connected in your Claude and use what fits. The new optional `"sources"` block in `cockpit.config.json` names the tool to use for `calendar`, `meetings` or `chat`, or switches one off with `false`. A source that is not connected is skipped and named in the sync summary. See README, "Sources".
- `/setup` asks which tools you use for calendar, meeting notes and chat and writes them to the config; `npm run setup` takes `--calendar`, `--meetings` and `--chat`; `npm run doctor` shows the sources and how many connector tools a headless sync may call.
- Source links. Context items can carry a link to where they came from: the meeting's notes or recording page, the chat message, the pull request, the commit. The timeline, the weekly review, a task's "Why it's here" and meeting prep show "Open source"; until now only chat items whose reference happened to be a link had one. `/sync` and `/backfill` store the permalink when the source tool gives one (MCP: `push_context` takes `url`). Only `http(s)` links without a user name or password are stored and shown; the site a link opens is written next to it ("Open source · example.com") and it opens without a referrer.
- A session's `claude --resume` command is now also in the task detail (for a task that came from a session), in the weekly review and in meeting prep, not only in the timeline and on the project page.
- Your database gets the new `url` column on the first start after the update; nothing to do, and no existing item changes.
- `"userEmails"` in the config: your own e-mail addresses, so a calendar event that lists them never counts you as an attendee. `npm run setup` takes `--emails`.

**Changed**
- `/sync` stores each meeting's attendees by full name (or e-mail address) instead of first names, and tags meeting notes with everyone who was present, so meeting prep can match them. Existing data keeps working: first names match when only one person has that name.
- Attendees are stored one per line, so a name such as "Novak, Anna" stays one person. Events stored earlier are still read.
- `"syncTools"` accepts only MCP names (`mcp__<server>` or `mcp__<server>__<tool>`) and a few built-in read tools; anything else is ignored and `npm run doctor` lists it. A hint in `"sources"` that names another product leaves the built-in connectors of that source off the headless allow list, and doctor warns when a hinted source has no tool a headless run may call.
- The headless runners stop with a message when they cannot work out their tool list, instead of running without connectors.
- The headless runners (`scripts/run_sync.sh`, `scripts/run_backfill.sh`) take their list of connector tools from `lib/sources.ts` and your `"syncTools"`. Nothing to do when you update: the same connectors as before are allowed, minus any source you switch off.

## 0.4.0 — 2026-12-13

**New**
- "Create a task ..." in a Claude Code session: Claude fills in what the conversation makes clear, says what it filled, and asks one short question only when the due date or the project is unclear (today / tomorrow / by Friday / no date; an active project / none). `/sync`, `/backfill` and scheduled runs never ask and leave unproven fields blank.
- The MCP server tells Claude how to use the cockpit (MCP `instructions`: read before writing, no duplicates, close only with evidence, never delete) and marks every tool with a title and MCP annotations (read-only, destructive, idempotent), so clients that honour them can ask for fewer permissions. The server reports the cockpit's version.
- The app shows its version at the foot of the sidebar (at the bottom of the page on a phone). Once a day it checks GitHub for a newer release and links to it; it fails silently offline, is off in the demo, and `"updateCheck": false` in `cockpit.config.json` turns it off.
- The open app updates on its own: a task Claude adds over MCP, a finished `/sync` or a new session shows up within 30 seconds, or as soon as you switch back to the window, without losing an open task, what you are typing or your scroll position.
- Waiting-on follow-ups: when a waiting task's follow-up date comes, Today and Tasks show "Follow up" with three quick actions, also on keys: Got a reply (R, back to todo for today), Nudge again (N, next follow-up in 3 working days) and Give up (Q, dropped, with Undo). Each is noted on the task.
- Every project has its own colour. Colours came from the project's name and often repeated, so two projects in the sidebar, the filters and the graph could look the same. Now each project keeps one of ten colours and active projects never share one while there are colours left. Existing projects get theirs on the first start after the update, nothing to do.
- Edit a project on its page: name, description, colour, status (active, paused, personal, archived), where you left off and the next step. Until now this went only through Claude.
- Archive and Unarchive on the project page. An archived project leaves the sidebar and keeps its tasks and history.
- MCP: `upsert_project` takes an optional `color`; without it the colour stays automatic.

**Security**
- The app answers only requests addressed to `localhost`, `127.0.0.1` or `[::1]` on its own port, and accepts changes from a browser page only when they come from the app itself. A web page can no longer read or change your cockpit through DNS rebinding. Other names can be allowed with `allowedHosts` in the config file.

**Changed**
- Dates read the same everywhere: "1 Dec" (Czech "1. 12."), with ages spelled out ("waiting 8 days", "3 days overdue") instead of "8 d", "since Mon" or "16/12".
- High priority is a small red flag instead of "!!!"; the blue dot on a task Claude created now says what it means, and the Tasks page has a short legend.
- Task detail opens at once. Its Due field shows the date in the app's format, with Today / Tomorrow / Friday shortcuts and a clear button.
- Day strip: titles get the room they need, and a click or tap on a meeting shows its full title, time and attendees.
- The activity heatmap starts at the first week with data instead of always showing 26 weeks.

**Fixed**
- Triage buttons no longer run out of the card on a phone; several controls were too small to tap.
- Keys typed right after ⌘K are no longer lost; search results show dates in the app's format.
- "g" then a letter (go to a page) and the single-letter row shortcuts no longer both fire on one key press.
- The git guard lets a rebased branch through: it checks only the commits the remote does not have yet.

## 0.3.0 — 2026-12-07

**New**
- Plan your day on Today: tasks without a date are listed by priority and age, and one key (T, S, W) or button plans one for today, tomorrow or by Friday.
- Waiting-on comes back on its own: parking a task without a date sets a follow-up date 3 working days ahead.
- "Already done" in triage (D) closes a task Claude created for work that was already finished, with a note, so these can be counted.
- `/sync` sets due dates the sources give ("by Friday", "next week") and dates open tasks when a later source names a date; it no longer creates tasks for work finished later in the same window; it moves a waiting task back to todo when the person answered, and dates waiting tasks for follow-up; the brief suggests up to 2 undated tasks for today.
- A missed sync morning is flagged on Today, by `npm run doctor` and at the start of every Claude Code session, with how to catch up. A Friday sync no longer counts as stale on Monday.
- Where you left off is saved when Claude stops, not at the next sync: a Stop hook (async, no model call) keeps each session's last reply, branch, uncommitted files and unpushed commits. A new session in the project is told how the previous one ended; projects show their last sessions, and every session in the timeline has a one-click `claude --resume` command; Today flags projects with uncommitted work. Existing installs: run `npm run setup` (step 4) to add the hook.
- macOS notifications (`npm run notify:install`, or setup step 7): a summary when a sync finishes, tasks Claude added or closed (batched), the morning summary with follow-ups, tasks that became due today, what is still due in the afternoon, a missed morning sync, and the weekly review on Fridays. They show under the cockpit's name and icon and a click opens the cockpit. Quiet hours and every kind are set in `cockpit.config.json` → `notifications`.

**Fixed**
- Git guard: files that hold your own data (anything under `data/`, `private/` or `logs/`, database files, `cockpit.config.json`, `CLAUDE.local.md`) are blocked whatever their content, binary files included.

**For contributors**
- CI checks every commit's author and committer e-mail and file names (`node scripts/guard.ts history`), so merges made on github.com are covered too.

## 0.2.0 — 2026-12-07

**New**
- `npm run update`: pulls the latest version, installs dependencies if they changed, rebuilds and restarts the app, shows what is new and runs the doctor. Your data is never touched.
- Daily database backup after every `/sync` in `data/backups/` (the newest 14 kept), `npm run backup` to save one by hand, and how to restore in the README. (#8)
- `/setup`: paste one prompt into Claude and it installs cockpit end to end, from cloning to the morning sync. (#2)
- Git guard: commits and pushes that contain names from your cockpit, home paths, e-mail addresses or secrets are blocked. (#1)
- Before the first sync, the Today page shows how to get started, and empty pages say what fills them. (#5)
- `npm run demo:empty` serves an empty cockpit for UI work. (#5)

**Fixed**
- A person first seen by first name and later by full name was created twice. (#7)
- Graph labels no longer overlap other nodes and labels. (#6)
- Narrow windows and phones: task titles in triage and the Timeline keep their room. (#6)
- The heatmap's last month label, the hour under the "now" badge, card headers in narrow columns, and two Czech strings that were still in English. (#6)
- Unknown pages show a 404 in the app's look; "Good morning" lasts until noon. (#5)

**For contributors**
- CI runs typecheck, tests, build and the guard scan on every pull request. (#3)
- Tests for quick add, task rules, the MCP server, the collector and the guard (`npm test`). (#4)

## 0.1.0 — 2026-12-07

First public version: the app (Today, Tasks, Projects, Week, People, Graph, Timeline; English and Czech), the MCP server for Claude Code, `/sync` and `/backfill`, the SessionStart hook, the always-on macOS app, `npm run setup`, `npm run doctor` and demo data.
