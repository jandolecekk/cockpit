# Changelog

What changed for people who use cockpit. `npm run update` brings your copy up to date and lists what is new.
Versions follow [semantic versioning](https://semver.org): a new minor version adds features, a patch fixes bugs.

## 0.10.0 — 2026-12-15

**New**
- Where the time went (`/time`, "Time" in the sidebar, `G` `M`, or the ⌘K palette): your week as a time line per day, with the hours per project, in meetings and in your own work, and a bar for the whole week. It is an estimate with no timer to start: it is read from the prompts you type in Claude Code (prompts at most 20 minutes apart make one block, plus 5 minutes to read the answer) and from the meetings with others in your calendar. When two things run at once, their time is shared, so the parts add up to the total. The weekly review shows the week's total with a link to it.
- The Stop hook stores each session's blocks of work after every turn; `/sync` runs `npm run worktime` for the rest. Run `npm run worktime -- --days 30` once to fill in the last 30 days.
- MCP: `get_time` (read-only) answers "how much time went into X this week", as an estimate.
- The JSON export includes the time blocks.

## 0.9.0 — 2026-12-14

**New**
- The cockpit on your phone, over your home Wi-Fi, free and without any outside service. Off until you turn it on in Settings → Phone. Pair a phone by scanning a QR code (or typing its code), unpair it there too. Only paired phones get in; Settings and the export stay on the Mac. The connection is not encrypted, so use it on your home network only. See "On your phone" in the README.

**Improved**
- Settings is laid out like macOS System Settings: categories with coloured icons on the left (General, Projects, Day, Notifications, Sync and sources, Work on it, Phone, Data and backups), one category at a time on the right in rounded groups with switches, and a search that finds a category by any setting in it. Each category has its own address (`/settings/notifications`). On a phone it works like the iPhone's Settings: the list, then a category with a way back.
- Each change in Settings is saved at once, so there is no Save button any more: switches and choices right away, times a moment after typing, texts when you leave the field or press Enter (Escape undoes the typing). A value that cannot be saved stays in its field with the reason under it. Removing a name from Excluded still asks first.

## 0.8.0 — 2026-12-14

**New**
- Tasks can repeat: daily, on weekdays, weekly, monthly or yearly. Choose it under "Repeat" in the task drawer; a quiet line under it says when the next one would be due. When a repeating task is done, the next one is created with the next due date, always after today. A small repeat icon before the date, in task rows and on board cards, shows which tasks come back. Dropping a repeating task stops the series. Reopening a done one takes back the next occurrence if you haven't changed it yet, and marking it done again brings that same task back. "Undo this sync" also takes back the next occurrence of a task the sync closed, and Redo brings both back; if you already changed or finished that occurrence, the closed task stays done, so you never get two open copies. A next occurrence never counts as a new task from Claude: no notification, not in the sync counts, not in the triage feedback.
- Today shows how full the day is, in one quiet line under the day strip: time in meetings, free time in your working day (counted from now once the day has started) and tasks for today. When the working day has less than an hour free and there are tasks for today, it adds a calm hint.
- New setting: your working day (Settings → Day, or `workday` in `cockpit.config.json`, default 09:00–17:00). The end must come after the start; `npm run doctor` reports a value it cannot use.
- Export your data: Settings → Export downloads everything as JSON, your tasks as CSV for a spreadsheet, or a readable Markdown snapshot of each project with its open and recently done tasks. `npm run export -- --format json|csv|md --out <file>` writes the same from the command line, into the folder you run it from, readable only by you; `--no-done` and `--dropped` choose which tasks the CSV and Markdown include. Exports read only the database: nothing from `cockpit.config.json`, no context hidden by an undone sync. The download is answered only under the names the app answers (loopback plus `allowedHosts`). The JSON holds local paths such as project folders: read it before you share it.
- `/audit`: Claude checks your cockpit for clutter and walks you through it: the same person or topic under two spellings, people and topics nobody mentions any more, active projects you stopped working on, tasks undated for months, waiting tasks nobody followed up, tasks or context pointing at a project that no longer exists, and context without a source. It proposes a fix for each and applies one only after you say yes (a merge of two similar names needs its own yes). It never runs fixes headless and never deletes anything.
- `npm run audit:data` prints the same report in your language without Claude, or as JSON with `-- --json`. It opens the database read-only.
- MCP: `get_audit` (read-only) returns the audit's findings; `get_today` includes `dayLoad`; `create_task` and `update_task` take `recurrence` (null stops it), `get_task` returns it, and impossible dates such as 2026-02-30 are refused.

**Improved**
- One filled button per view. Keep in triage, Tomorrow when closing the day and Got a reply on follow-ups have an accent label and fill only on the row the keyboard is on.
- Keyboard hints under lists stay on one line (the whole line in the tooltip). The follow-up explanation in Waiting on moved behind an ⓘ button.
- Command palette: results are grouped under Projects, Tasks, People & topics, Timeline and Commands, and the selected result is announced to screen readers. Tab stays in the search field, and a search with no match says "No results."
- Tasks: the list keeps a reading width on a wide window, and the dates keep one column, so project names line up from row to row. On a phone the project chips are one sideways-scrolling row, and the filter field is as wide as "Add a task".
- Settings: while notifications are off, the choices under the switch (which ones, the times, quiet hours) are dimmed and disabled, and keep their values.
- Weekly review: "Tasks done" and "Tasks added" show five rows and "Show N more".
- Project page: Activity and Timeline sit in the main column with the task sections, so widths and right-hand labels line up.
- Projects list: the description takes up to two lines. People: "6 mentions" / "6 zmínek" instead of "mentions: 6".
- Every page is smoke-tested on the production build: `npm run test:pages` (after `npm run build`) serves the demo data and an empty cockpit in English and Czech and checks each page's status, title, heading and that nothing failed to render. CI runs it too.

**Fixed**
- The Today page's browser title reads "Today · Cockpit" like every other page (it was plain "Today").

## 0.7.1 — 2026-12-13

**Improved**
- Settings: leaving the page with unsaved changes asks first. Closing or reloading the tab shows the browser's warning; a click in the sidebar, a page picked in the ⌘K palette or a `G` key shows "Stay / Leave without saving" in the save bar. Nothing asks after a save or when nothing changed. The browser's Back button is not held.
- Tasks: the page is lighter. The filter now gets one short line of text per task (title, who you wait on and the first 300 characters of the notes) instead of up to 2,000 characters of notes, and the board no longer carries the notes at all. The filter finds the same tasks unless the word is only deep in long notes; the ⌘K search still reads all of them.
- Tasks: "Show dropped" opens faster with a long list: what "Restore" brings each task back to is read for all rows at once.

**Fixed**
- ⌘K no longer opens the search behind an open dialog (the shortcuts sheet, the project and people editors), where it could not be used; over the task drawer it works as before.
- `?` no longer opens the shortcuts sheet on top of another dialog or the ⌘K palette.

## 0.7.0 — 2026-12-13

**New**
- Settings page. Everything you used to change in `cockpit.config.json` by hand now has a form: your name, e-mail addresses, language and timezone (with your browser's zone as one click), the projects folder and the exclude list, when Today offers "Close the day", notifications (which ones, their times, quiet hours, weekends), the tool behind each source (automatic, a named tool, or off) and the tools for headless runs, the "Work on it" command, backups and the update check. Open it from the foot of the sidebar, with `G` then `S`, or as "Settings" in the ⌘K palette; on a phone from the palette or the link at the foot of the page. A change applies right away, the language included, and nothing needs a restart: the app, the MCP server and the notifier read the file again when it changes. The page writes the same file, touches only what you changed, keeps every other key, leaves the previous content in `cockpit.config.json.bak`, and refuses to save over a file that is not valid JSON. The host allowlist and the git guard's lists stay in the file on purpose: the page shows only how many entries they have.

**Improved**
- The config is read again when the file changes (looked at once a second at most). Before, a running MCP server kept the config it started with. A file that is broken for a moment (a hand edit in progress) does not reset anything: the last good config stays, with one line on stderr.
- `npm run notify -- --enable` / `--disable` (and so `notify:install` / `notify:uninstall`) write the config atomically, change only that one key, and leave a file that is not valid JSON alone.
- The git guard treats `cockpit.config.json.bak` as a private file, and `.gitignore` covers it.

## 0.6.0 — 2026-12-13

**New**
- Undo the last sync. When a `/sync` goes wrong (a catch-up that creates a pile of tasks for work you already finished), "Undo this sync" on Today's Last sync card takes it back in one step: the tasks Claude created in that run are dropped, the tasks it closed are open again, and the context it added disappears from the timeline, projects, people, the graph, search and meeting prep. It tells you the counts and asks first. Nothing is deleted, and a task you already edited, triaged or finished stays as it is. Where projects left off, the brief and the calendar stay too, and so do other changes the sync made to tasks you already had (a moved date, a priority); the confirmation tells you how many. The next sync covers the undone period again and may create those tasks afresh. "Redo" in the toast, and on the card until the next sync, puts everything back and tells you if a task you changed in between was left alone. Tasks you dictate to Claude while a sync runs are yours and are never undone with it. It works for syncs run after this update with the current `/sync` skill; earlier syncs show no button. Claude cannot undo a sync on its own.
- From the last meeting. For a recurring meeting, or one you hold again with the same people, meeting prep (the day strip's panel and the "Next meeting" card) now starts with what came out of the previous occurrence: the link to its notes with the date, the tasks from it that are still open, split into "You owe" and "They owe", and, folded, what was done since. A click on a task opens it. The previous occurrence is found by the calendar's series id when there is one (the notes taken at that earlier event, not another meeting of the same day), else by the same title with mostly the same people, else by exactly the same people; "Sync" or "1:1" with other people is not taken for the same meeting, and when in doubt nothing is shown. Every line is a task that came from that meeting's notes; nothing is summarised.
- MCP: `get_meeting_prep` returns the same as `from_last_time` (the previous notes' id, date and link, `you_owe`, `they_owe`, `done_since`), so Claude can remind you what you promised before you walk in.
- `/sync` links every task it creates from a meeting, yours and the ones you wait on, to that meeting's notes, and stores a recurring event's series id when the calendar gives one. Tasks from meetings synced before this keep working when they already carry the notes' reference.
- Triage that learns. When you drop a task (at triage, in the task drawer, when closing the day, in the weekly review's "Old and undated" or by giving up on a waiting task), the note at the foot of the window asks why: already done, not mine, duplicate or not relevant. One click or the keys 1–4; it is optional and the task is dropped at once either way, and "Drop all older than 30 days" takes one reason for all. The reason shows in the task's history ("Dropped: duplicate"), the weekly review counts the week's dropped tasks from Claude by reason, and the next `/sync` reads what you dropped in the app in the last 30 days before it creates tasks: nothing that resembles a duplicate, someone else's task or one you found not relevant, and a harder look for proof that work is finished after "already done". Claude can record a reason too (`update_task` with `reason`) and read them with the new `get_triage_feedback` tool. Task titles are now cut to 200 characters when a task is created or renamed. No change to the database: your 0.5.1 data works as it is.
- Tasks: dropped tasks are no longer out of sight. "Show dropped" at the bottom of the Tasks page (list and board) lists them with the day each was dropped; "Restore" puts a task back where it was before the drop: to do, in progress or waiting on the same person.
- Tasks: a filter field narrows the list or the board as you type, by title, notes or who you wait on. It says how many tasks match, Esc clears it.
- People & topics: "Edit" on a person's or topic's page changes the name, the description and the kind (person or topic). "Merge into…" joins a duplicate with the entry you pick: it says how many mentions move, keeps the old name as another name of the target and opens the target's page.
- People & topics: a filter box narrows people and topics as you type.
- Projects: "New project" creates a project in the app: name, description, colour and, if you like, its folder. A name on your `exclude` list, or one that a project has or had before, is refused with the reason.
- Keyboard shortcuts: press `?` (or choose "Keyboard shortcuts" in the ⌘K palette) to see every key, grouped by where it works.

**Improved**
- Search is full-text. It ignores diacritics and case ("schuzka" finds "Schůzka", and the other way round), matches words as you type them ("sch" is enough), and stays fast as the timeline grows. Every word you type must match, in any order. This covers the command palette (`⌘K`), the Timeline search and Claude's `search_context`. Note the one difference from before: a word is matched from its beginning, no longer from its middle.
- The command palette also searches project summaries and "where I left off", and lists up to five matching timeline items, each with the line of text around the match; choosing one opens the Timeline on that search. The best match comes first, with a match in the title above one in the text.
- The index is built on the first start after the update, nothing to do. `npm run doctor` checks it and tells you how to rebuild it if it ever falls out of step.
- Every page has its own browser title ("Tasks · Cockpit", "Week 50 · Cockpit", a project's or person's name), so tabs, history and the window list tell pages apart.
- Graph on a phone: with many nodes only projects are named. Tap a node to see its name and what it is linked to, tap again to open it; names return as you zoom in.

**Fixed**
- Pressing C, / or G in a sheet (for example on a colour in the project editor) no longer opens the palette or leaves the page behind it.

## 0.5.1 — 2026-12-13

**Improved**
- Timeline loads 50 items at a time, newest first, with an "Older" link at the end and "Back to the newest" once you are further down. The page used to draw the latest 200 at once and grew with every sync; search and the kind filter page the same way.
- `npm run doctor` checks the close-of-day times: a `closeDayFrom` or `notifications.closeDayAt` that is not a time of day (HH:MM) is named with what cockpit does instead, and a nudge set inside the quiet hours is pointed out.

**Fixed**
- A `closeDayFrom` such as `"25:00"` no longer hides the "Close the day" button for most of the day; it falls back to 16:00 like any other value that is not a time.

## 0.5.0 — 2026-12-13

**New**
- `git config cockpit.requireDatabase true` makes the guard refuse a commit or push when it finds no usable database, instead of warning. `npm run setup` sets it when it enables the guard (re-run setup to get it in an existing clone); `npm run doctor` shows it. Clones that never ran setup and CI keep the warning.
- Today: a "List / By project" switch for the Today and Up next lists. By project puts the tasks under their project (colour, name, count), projects with the most urgent task first and "No project" last; a long group in Today shows its first five tasks and "Show N more", and Up next shows up to three tasks of each project (twelve in all), the rest in All tasks. The choice is remembered in the browser, and the keys (J/K, T, S, W) work across the groups.
- Weekly review: "Old and undated" lists open tasks with no due date that nobody touched for more than a week, longest untouched first under their project. Plan each one for today, tomorrow or by Friday, or drop it (it is kept as dropped, with a note); "Drop all older than 30 days" asks first and says how many. Every drop can be undone right after. Today shows one quiet line linking there once five or more such tasks have piled up.
- Close the day: an evening page (`/close`) in three short steps. See what got done today; for each task that was due and is still open choose Tomorrow (Monday on a Friday, unless notifications run on weekends), a date, no date or Drop (keys S, P, U, X, or "All to tomorrow"); add an optional line about the day, which is kept on the timeline and in the weekly review. From 16:00 Today offers it (`"closeDayFrom"` in `cockpit.config.json` changes the hour, `null` hides it), the command palette always has it, and Today shows "Day closed" afterwards. Nothing is required and every change is saved at once. A close after midnight, before 04:00, still counts for the day before.
- Notifications: an optional evening nudge to close the day. It is off by default; set `"closeDayAt": "17:30"` under `notifications` to turn it on. It keeps to the quiet hours and stays silent once the day is closed.
- Task history: every task keeps a record of what happened to it (created, status, due date, project, priority, waiting on, triage, follow-ups, notes) and who did it: you, Claude or the sync. The task detail shows it at the bottom, newest first. Existing tasks start with a single "Created" line; the database is updated on the first start, nothing to do.
- Weekly review: how you triaged the week's new tasks (kept, planned, already done, dropped) and what share of the tasks Claude created you dropped, a signal that `/sync` creates tasks you don't want.
- Work on a task with Claude: the task detail has "Work on it with Claude". It copies (and shows) a command that opens Claude Code in the task's project folder and moves the task to in progress. The command holds only the task's number: Claude reads the task over MCP (new read-only tool `get_task`), keeps its status in the cockpit and closes it with evidence when the work is finished. For bash and zsh.
- A session opened this way is linked to its task: the task detail lists "Sessions on this task", and Today starts with an "In progress" group showing each task's last session line and its resume command.
- Another coding agent instead of Claude Code: set `"agent": { "command": "<cli> {prompt}", "name": "<name>" }` in `cockpit.config.json` (`{prompt}` on its own, without quotes; `npm run doctor` checks it).
- MCP: `get_task_history` (read-only), for one task or across tasks. `/sync` may read what you dropped last week to avoid creating the same kind of task again.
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

**Fixed**
- Git guard in a git worktree: it looked for your database and config inside the worktree, found none and checked no names or projects, with only a faint note. It now reads both from the main checkout on its own, so commits from a worktree (for example a Claude Code session working in one) are checked like any other. The repo's own name is no longer flagged there.
- Git guard after you rename a project in the app: the former name stays blocked. Renames made before this update, and names changed by `/sync` or over MCP, are not recorded; add such a name to `guard.block` in `cockpit.config.json`.
- A commit or push that could not check names because no usable database was found now says so in a clear warning. A database file without cockpit's tables counts as none. `npm run doctor` shows which databases the guard reads, or that it finds none.
- `COCKPIT_DB` and `COCKPIT_CONFIG` no longer replace the guard's own database and config: it reads them in addition, so an empty database named there cannot hide your real names. Every config found is read.
- The guard's own-project exception follows the main checkout only, so a worktree folder named after one of your projects no longer lets that project's name through.
- A `cockpit.config.json` that is not valid JSON now refuses the commit or push instead of being ignored (its `exclude` and `guard.block` would not be checked); `npm run guard` reports it loudly.
- The guard never reads a database or config that git tracks, and takes `guard.allow` only from the main checkout's config and `COCKPIT_CONFIG`: a branch or a worktree cannot bring its own list of names to let through. A database that only a worktree has does not count as your cockpit database.
- The guard no longer finds `cockpit.config.json` through `COCKPIT_HOME`. To point it at a config elsewhere, set `COCKPIT_CONFIG`.
- Today no longer says "All clear. All new tasks triaged." before the first sync has run: it says that nothing has been synced yet.
- Graph on a phone: long names wrap onto two lines, the first view fits every label inside the frame, and the layout is taller than wide on a narrow screen.
- Person and topic chips are 36px tall on a touch screen, and the back link on a project or person page has a larger tap area.
- A zero count next to a project on the Week page was too faint to read; it now has the same contrast as other secondary text.
- Two navigation labels read by screen readers were English in the Czech interface.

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
