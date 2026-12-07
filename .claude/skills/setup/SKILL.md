---
name: setup
description: Set up cockpit for the user end to end - clone the repo if needed, check Node and Claude Code, ask a few questions, run npm run setup, check connectors, run the first /sync, offer a backfill and schedule the morning sync. The user only answers and approves. Use when the user says /setup, "set up cockpit", "nastav mi cockpit", or pastes the cockpit repo link and asks to install it.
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
  If the folder exists and is a cockpit clone, run `git pull` there instead.
- From here on, run every command from the repo root (`cd <repo> && ...`). Call it `<repo>` below and always use its absolute path.

## 1. Check the basics

Run and report in one short list:
- `node -v`: must be 22.18 or newer. If it is missing or older, offer the fix that fits their machine (`nvm install 22` if `~/.nvm` exists, else `brew install node` on macOS if Homebrew exists, else the download page https://nodejs.org). Install only after they say yes. Continue only with a good Node.
- `git --version` and `claude --version` (or `command -v claude`). Without Claude Code, the MCP, hook and sync steps are skipped; say so.
- `uname`: macOS gets the always-on app and Dock icon; elsewhere the app runs with `npm run build && npm start`.

## 2. Ask the questions (one message)

Detect first, then ask, showing your guesses as defaults:
- **First name** for the greeting (guess from `git config user.name` or the OS user name).
- **Language**: English or Czech (`en` / `cs`). Guess from the language they write in.
- **Projects folder**: the folder with one subfolder per project. Look for likely candidates (`~/projects`, `~/code`, `~/dev`, `~/src`, `~/Developer`, `~/Projects`, `~/Claude`, `~/GitHub`) and for folders that hold many git repos or Claude Code sessions (`ls ~/.claude/projects` shows the folders where they used Claude Code, with `/` written as `-`). Offer the best 2–3 with how many subfolders each has.
- **Folders to keep out** (optional): private or unrelated folders inside it.
- **What to turn on** (all recommended, multi-select):
  - MCP server for every Claude Code session
  - SessionStart hook (each session starts with the project's status)
  - Always-on app at http://localhost:3333 (macOS)
  - Morning sync every weekday
  - Git guard (only if they plan to change cockpit's code and push it)

## 3. Run the installer

```bash
cd <repo> && npm install --no-audit --no-fund
cd <repo> && npm run setup -- --yes --name "<name>" --lang <en|cs> --root "<projects folder>" [--exclude "<folder>,<folder>"] [--no-mcp] [--no-hook] [--no-app] [--no-guard]
```

Add a `--no-…` flag for every part they turned off. `--yes` accepts the defaults for everything else; the installer itself never overwrites an existing `cockpit.config.json` and skips what is already in place. Folders to keep out go in `--exclude` as folder names, not paths, so they are never turned into projects. If `cockpit.config.json` already existed, add them to its `"exclude"` list instead, before anything else runs.

Then run `cd <repo> && npm run doctor` and show its result. Fix what it reports, with their OK.

If they want a Dock icon on macOS: `cd <repo> && npm run app:dock` (Google Chrome by default; pass another Chromium browser name after `--`), or tell them to open http://localhost:3333 in Safari and use **File → Add to Dock**.

## 4. Connectors

`/sync` reads calendar, meeting notes and Slack through the connectors in their Claude account. Check which ones this session has (ToolSearch for `calendar list_events`, `slack search`, `meetings`). Tell them in one short list what is connected and what is missing, and that they add missing ones in Claude under **Settings → Connectors** (Google Calendar, Slack, and a meeting notetaker such as Claude Meetings). Everything works without them; sessions and git are always read.

If they use a connector whose tools are not in the headless runners' list, its tool names go into `"syncTools"` in `cockpit.config.json`.

## 5. First sync

Ask: "Run the first sync now? It reads the last 24 hours of your Claude Code sessions, git commits and connectors, and takes a few minutes." On yes, follow `<repo>/.claude/skills/sync/SKILL.md` step by step, running its commands from `<repo>`. When it is done, open the app (`open http://localhost:3333` on macOS) and tell them what landed: the counts from the sync summary.

## 6. History (optional)

Ask: "Import the last 30 days too? It runs in the background, one week at a time, and can take 10–30 minutes." On yes, start `cd <repo> && scripts/run_backfill.sh 30` in the background and tell them the log is in `<repo>/logs/backfill_*.log`.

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
- Use the cockpit MCP tools and whichever calendar, meeting and Slack connectors are connected. Load them with ToolSearch first. If a connector is missing or fails, skip it and name it in the sync summary.
- Read-only on every source: never send messages, never change calendar events, never edit files outside the cockpit's data. The only writes are through the cockpit tools.
- Never invent data, never delete tasks, close tasks only with evidence, and keep folders listed in cockpit.config.json "exclude" out.
- Write in the language set in cockpit.config.json.
- End with record_sync and a one-line summary (context items, tasks created/closed, failed sources).
```

## 8. Wrap up

End with a short summary:
- what is installed (config, projects found, MCP, hook, app, guard, morning sync) and what was skipped,
- where things are: the app at http://localhost:3333, data in `<repo>/data/` (private, git-ignored), settings in `<repo>/cockpit.config.json`,
- three things to try: open the app and triage **New from Claude**; in any Claude Code session ask "what's on today?"; run `npm run doctor` if something looks off.
