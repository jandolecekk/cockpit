---
name: setup
description: Set up cockpit for the user end to end - clone the repo if needed, check Node and Claude Code, ask a few questions, run npm run setup, turn on notifications, ask which calendar, meeting-notes and chat tools to read, run the first /sync, offer a backfill and schedule the morning sync. The user only answers and approves. Use when the user says /setup, "set up cockpit", "nastav mi cockpit", or pastes the cockpit repo link and asks to install it.
---

# Set up cockpit

You install cockpit for the user so they only answer questions and approve steps. Speak the user's language (if they write Czech, reply in Czech). Keep each message short: say what you are about to do, do it, say what happened.

**Ground rules**
- Ask before anything that changes their machine outside the cockpit folder (Claude Code settings, MCP registration, launchd, cron, scheduled tasks). One clear yes/no per step, or one question with all the choices at once.
- Never invent values. Ask, or detect them and show what you detected.
- Never touch their credentials. Connectors are connected by the user in Claude's own settings; you only tell them where.
- If a step fails, show the error in one line, fix what you can (with their OK), otherwise skip it and say so at the end.
- Use `AskUserQuestion` for choices when the tool is available; otherwise ask in plain text and wait.

## 0. Get the code

- If the current folder is already a cockpit clone (it has `scripts/setup.ts` and `mcp/server.ts`), use it.
- Otherwise ask where to put it (default `~/cockpit`) and clone it there:
  `git clone https://github.com/jandolecekk/cockpit.git <folder>`
  If the folder exists and is a cockpit clone, run `cd <folder> && npm run update` there instead (it pulls, rebuilds and runs the doctor).
- From here on, run every command from the repo root (`cd <repo> && ...`). Call it `<repo>` below and always use its absolute path.

## 1. Check the basics

Run and report in one short list:
- `node -v`: must be 22.18 or newer. If it is missing or older, offer the fix that fits their machine (`nvm install 22` if `~/.nvm` exists, else `brew install node` on macOS if Homebrew exists, else the download page https://nodejs.org). Install only after they say yes. Continue only with a good Node.
- `git --version` and `claude --version` (or `command -v claude`). Without Claude Code, the MCP, hook and sync steps are skipped; say so.
- `uname`: macOS gets the always-on app, the Dock icon and notifications; elsewhere the app runs with `npm run build && npm start`.
- macOS: `xcode-select -p` tells whether Xcode Command Line Tools are there. Notifications need them for the cockpit icon and for a click to open the cockpit; without them they still come, plainer. Mention it only if they turn notifications on, and offer `xcode-select --install` (it opens Apple's installer, the user clicks through it).
- **An existing cockpit**: check for a user-scope `cockpit` MCP server in `~/.claude.json`, a `session-start.sh` SessionStart hook or `session-stop.sh` Stop hook in `~/.claude/settings.json`, and (macOS) a running app: `launchctl print gui/$(id -u)/local.cockpit.app` shows its `working directory`. If any of them belongs to another folder, say so and ask: update that install instead (stop here and run `npm run update` in that folder), or install this one side by side with MCP, hook and app turned off. Never remove or repoint the other install's MCP server, hook or app unless they explicitly ask.

## 2. Ask the questions (one message)

Detect first, then ask, showing your guesses as defaults:
- **First name** for the greeting (guess from `git config user.name` or the OS user name).
- **Their e-mail address(es)** as their calendar shows them (optional; guess from `git config user.email` only if it is not a noreply address). They go to `"userEmails"` in the config (`--emails`), so meeting prep never takes the user for an attendee of their own meetings.
- **Language**: English or Czech (`en` / `cs`). Guess from the language they write in.
- **Projects folder**: the folder with one subfolder per project. Look for likely candidates (`~/projects`, `~/code`, `~/dev`, `~/src`, `~/Developer`, `~/Projects`, `~/Claude`, `~/GitHub`) and for folders that hold many git repos or Claude Code sessions (`ls ~/.claude/projects` shows the folders where they used Claude Code, with `/` written as `-`). Offer the best 2–3 with how many subfolders each has. Tell them that Claude Code sessions in folders outside it still show up, as projects named after their folder; they can keep those out with the next question.
- **Folders to keep out** (optional): private or unrelated folders, inside the projects folder or elsewhere (folder names).
- **What to turn on** (all recommended, multi-select):
  - MCP server for every Claude Code session
  - SessionStart and Stop hooks (each session starts with the project's status; where you left off is saved when Claude stops)
  - Always-on app at http://localhost:3333 (macOS)
  - Notifications (macOS): a summary when a sync finishes, new tasks from Claude, the morning summary with follow-ups, what is still due in the afternoon, a missed morning sync, the Friday weekly review; quiet from 20:00 to 7:00. An evening nudge to close the day is off by default (`notifications.closeDayAt`, e.g. `"17:30"`)
  - Morning sync every weekday
  - Git guard (only if they plan to change cockpit's code and push it). With it on, the installer also sets `git config cockpit.requireDatabase true`: a commit or push is refused when the guard finds no cockpit database to read names from

## 3. Run the installer

```bash
cd <repo> && npm install --no-audit --no-fund
cd <repo> && npm run setup -- --yes --name "<name>" --lang <en|cs> --root "<projects folder>" [--exclude "<folder>,<folder>"] [--emails "<address>,<address>"] [--calendar "<tool|off>"] [--meetings "<tool|off>"] [--chat "<tool|off>"] [--no-mcp] [--no-hook] [--no-app] [--no-notify] [--no-guard]
```

Add a `--no-…` flag for every part they turned off. `--yes` turns on everything without a flag, notifications and the git guard included, so never leave out `--no-notify` or `--no-guard` for a part they did not choose. `--yes` accepts the defaults for everything else; the installer itself never overwrites an existing `cockpit.config.json` and skips what is already in place. Folders to keep out go in `--exclude` as folder names, not paths, so they are never turned into projects. If `cockpit.config.json` already existed, add them to its `"exclude"` list instead, before anything else runs.

Then run `cd <repo> && npm run doctor` and show its result. Fix what it reports, with their OK, except anything that belongs to another cockpit install (step 1): doctor checks the user-wide MCP server, hook and port 3333, whichever folder they belong to.

If notifications are on: run `cd <repo> && npm run notify -- --test` (give the command a 3-minute timeout). macOS then asks whether **Cockpit** may send notifications: tell them to click **Allow** within 2 minutes, while the test waits (if they miss it: System Settings → Notifications → Cockpit → Allow notifications, then run the test again). If the test prints `notifications are not allowed for Cockpit`, that setting is still off. Times, quiet hours and each kind are in `cockpit.config.json` → `"notifications"` (README, Notifications); `npm run notify:uninstall` turns them off.

If they want a Dock icon on macOS: `cd <repo> && npm run app:dock` (Google Chrome by default; pass another Chromium browser name after `--`), or tell them to open http://localhost:3333 in Safari and use **File → Add to Dock**.

## 4. Sources: calendar, meeting notes, chat

`/sync` reads three outside sources through whatever tools are connected in their Claude account. No product is required and each source is optional; sessions and git are always read.

| Source | Feeds | Any tool that can |
|---|---|---|
| `calendar` | today's meetings in the day strip, with attendees | list a day's events |
| `meetings` | meeting notes on the timeline, tasks from action items, people, the prep before a meeting | list meetings in a window and read a summary |
| `chat` | messages to answer, promises, important threads | search messages in a window |

1. Look at what this session has: ToolSearch for each capability ("calendar events", "meeting notes transcript", "chat messages search"). Do not assume any product.
2. Ask one question with what you found as the defaults: "Which tool do you use for your calendar, for meeting notes and for chat? (found: …; say 'none' to leave a source out)". A user may name a tool that is not connected yet.
3. Write the answers to `"sources"` in `<repo>/cockpit.config.json` (edit the file; keep every other key). On a new install you can pass them to the installer instead: `--calendar "<tool>" --meetings "<tool>" --chat "<tool>"`, with `off` for a source they do not want.
   - a tool they named → the name its tools carry (look at the tool names ToolSearch showed: for `mcp__acme_notes__list_meetings` write `"acme notes"`), e.g. `"meetings": "<their notetaker>"`. It is a hint: `/sync` looks for a connected tool that matches it and uses only that one, and a headless run keeps only allow-list tools whose name carries it.
   - "none" / they do not want it read → `false`.
   - "whatever is connected" or no preference → leave the key out.
4. For each source that is on and connected, check it with one small read (today's events; meetings from today; a search for their own messages today). Approving these reads here also shows them what the sync will read.
5. Tell them in one short list what is connected, what is missing and what is off. Missing tools are connected by them in Claude under **Settings → Connectors** (or as an MCP server in Claude Code); you never touch credentials.
6. Headless runs (`scripts/run_sync.sh`, `scripts/run_backfill.sh`, cron) may only call tools on their allow list. `cd <repo> && npm run doctor` prints how many connector tools that is and warns when a hinted source has none; the list of known ones is `KNOWN_TOOLS` in `<repo>/lib/sources.ts`. If the tool they use is not there, add its read-only tool names (list, search, get; as ToolSearch shows them, e.g. `mcp__<server>__<tool>`, or `mcp__<server>` for the whole server) to `"syncTools"` in the config. The scheduled task in the Claude desktop app (step 7) needs no list.

"Work on it" in a task copies a command that opens a coding agent in the task's project folder. It runs `claude` by default; if they use another agent CLI, set `"agent": { "command": "<their cli> {prompt}", "name": "<its name>" }` in `cockpit.config.json` (`{prompt}` is where the opening prompt goes: write it on its own, without quotes, and use the plain command without flags that skip permission prompts; `npm run doctor` checks it). The command holds only the task's number, so the agent needs the cockpit MCP server to read the task.

## 5. First sync

Ask: "Run the first sync now? It reads the last 24 hours of your Claude Code sessions, git commits and connectors, and takes a few minutes." On yes, run it headless, in the background: `cd <repo> && scripts/run_sync.sh`. Do not run `/sync` in this session: the cockpit MCP server registered a minute ago is not loaded here (or, with another cockpit installed, this session's `cockpit` tools belong to that one), while the runner starts a fresh Claude with `<repo>/.mcp.json` and the connector tools allowed. It waits for the network, then takes a few minutes; the log is `<repo>/logs/sync_*.log`, and its last lines are the sync summary. When it is done, open the app (`open http://localhost:3333` on macOS, if the always-on app is installed) and tell them what landed. If another cockpit is installed side by side (step 1), skip the first sync and the morning sync and say why: both MCP servers are called `cockpit`, so a sync could write into the other one.

## 6. History (optional)

Ask: "Import the last 30 days too? It runs in the background, one week at a time, and can take 10–30 minutes." On yes, start `cd <repo> && scripts/run_backfill.sh 30` in the background and tell them the log is in `<repo>/logs/backfill_*.log`. Either way, run `cd <repo> && npm run worktime -- --days 30` (a few seconds, no model): it fills "Where the time went" with the last 30 days of Claude Code sessions.

## 7. Morning sync

Only if they turned it on. Ask for the time (default weekdays 7:00).

- **In the Claude desktop app** (the `create_scheduled_task` tool is available, load it with ToolSearch): create the task with
  - `taskId`: `cockpit-morning-sync`, `title`: "Cockpit morning sync" (in their language), `cronExpression`: e.g. `0 7 * * 1-5`,
  - `description`: "Weekdays: run /sync in the cockpit so it has yesterday's work, today's calendar and the brief.",
  - `prompt`: the text below with `<repo>` replaced by the absolute path.
  Tell them it runs while the Claude desktop app is open and the computer is awake; a run missed while the app was closed runs at the next launch.
- **Without the desktop app**: offer a cron entry and add it only on yes (`crontab -l` first, then append, never replace). cron has a minimal PATH, so put Node's and Claude Code's folders in front:
  `0 7 * * 1-5 PATH=<node dir>:<claude dir>:/usr/bin:/bin <repo>/scripts/run_sync.sh >/dev/null 2>&1`
  with `<node dir>` = `dirname $(command -v node)` and `<claude dir>` = `dirname $(command -v claude)`. The runner logs to `<repo>/logs/`. On macOS the Mac must be awake at that time.

Scheduled task prompt:

```
Run the cockpit morning sync.

Work in the folder <repo> (the cockpit repo). Read and follow its skill file <repo>/.claude/skills/sync/SKILL.md exactly (it is the /sync skill; invoke it as /sync if the skill is available, otherwise follow the file step by step). Run every command from the repo root, e.g. `cd <repo> && node --no-warnings scripts/collect.ts`.

Rules:
- Work silently and do not ask questions; this runs unattended.
- Use the cockpit MCP tools and whichever calendar, meeting-notes and chat tools are connected, as the skill's step 0 says ("sources" in cockpit.config.json names a tool or switches a source off). Load them with ToolSearch first. If a source is not connected or fails, skip it and name it in the sync summary.
- Read-only on every source: never send messages, never change calendar events, never edit files outside the cockpit's data. The only writes are through the cockpit tools.
- Never invent data, never delete tasks, close tasks only with evidence, and keep folders listed in cockpit.config.json "exclude" out.
- Write in the language set in cockpit.config.json.
- End with record_sync and a one-line summary (context items, tasks created/closed, failed sources).
```

## 8. Wrap up

End with a short summary:
- what is installed (config, projects found, sources and the tool behind each, MCP, hook, app, notifications, guard, morning sync) and what was skipped,
- where things are: the app at http://localhost:3333, data in `<repo>/data/` (private, git-ignored), settings on the app's **Settings** page (it writes `<repo>/cockpit.config.json`, which can also be edited by hand),
- three things to try: open the app and triage **New from Claude**; in any Claude Code session ask "what's on today?"; run `npm run doctor` if something looks off.
