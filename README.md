# cockpit

A local work manager that Claude fills with your context every morning and that Claude can control.

- **App** (Next.js, `localhost:3333`): Today (brief, calendar, tasks, waiting-on, where you left off on each project), Tasks (kanban), Projects (with a GitHub-style activity heatmap, overall and per project), Week (weekly review per project), People & topics, Graph (projects, people and topics linked through shared context), Timeline.
- **MCP server** (`mcp/server.ts`): any Claude Code session can read and change tasks, projects and context.
- **`/sync`** (`.claude/skills/sync`): reads your Claude Code sessions, git commits, calendar, meetings and Slack since the last sync, writes context, creates tasks, updates "where I left off", closes finished tasks and writes the morning brief.

Everything runs locally and is free: SQLite file in `data/`, no cloud service. Claude usage comes from your existing Claude plan.

## Setup

```bash
npm install
cp cockpit.config.example.json cockpit.config.json   # your name, language (en/cs), projects root
npm run seed                                         # one project per folder in the projects root
npm run app:install                                  # always-on app: http://localhost:3333
```

Requires Node 22.18+ (uses the built-in `node:sqlite`).

### Run it as an app (Dock)

`npm run app:install` adds a launchd agent (`~/Library/LaunchAgents/local.cockpit.app.plist`) that starts the production server at login and restarts it if it stops. It listens on `127.0.0.1` only, so it is never reachable from the network. Then `npm run app:dock -- "<browser>"` (a Chromium browser, default Google Chrome) puts a Cockpit icon in the Dock that opens it in its own window; or open http://localhost:3333 in Safari and choose **File → Add to Dock**.

- After code changes: `npm run app:update` (rebuild + restart).
- Remove: `npm run app:uninstall`. Log: `logs/app.log`.
- Working on the app itself: `npm run dev` → http://localhost:3334 (the always-on app keeps 3333).

## Fill it

- By hand: open Claude Code in this folder and run `/sync`.
- Headless: `scripts/run_sync.sh` (log in `logs/`).
- Every morning: a scheduled task in the Claude desktop app (Scheduled in the sidebar) that runs `/sync` in this folder on weekdays at 7:00. It runs while the app is open and the Mac is awake; if the app was closed, it runs on next launch. A cloud scheduled task can't do this: it can't reach the local database, sessions or git.

## Control it from any Claude Code session

Inside this folder `.mcp.json` registers the `cockpit` MCP server. To use it everywhere (e.g. "add a task to website", "what's on today?"), register it once for your user:

```bash
claude mcp add --scope user cockpit -- node --no-warnings /absolute/path/to/cockpit/mcp/server.ts
```

Tools: `get_today`, `list_tasks`, `create_task`, `update_task`, `list_projects`, `get_project`, `upsert_project`, `push_context`, `tag_context`, `list_entities`, `get_entity`, `upsert_entity`, `merge_entities`, `search_context`, `set_events`, `write_brief`, `get_last_sync`, `record_sync`.

## Context in every session (SessionStart hook)

`scripts/hooks/session-start.sh` gives every Claude Code session the cockpit's context: inside a project folder its status, open tasks, recent timeline and mentions in other projects; elsewhere the brief and where all projects stand. Read-only, silent on errors. Add it to `~/.claude/settings.json`:

```json
"hooks": { "SessionStart": [{ "hooks": [{ "type": "command", "command": "/absolute/path/to/cockpit/scripts/hooks/session-start.sh", "timeout": 10 }] }] }
```

## Layout

```
app/          Next.js pages + server actions
components/   UI
lib/          db.ts (schema + data access, shared by app/MCP/scripts), config, i18n, format
mcp/          MCP server (stdio)
scripts/      collect.ts (read-only digest of local work), seed.ts, run_sync.sh, app/ (launchd install/update/uninstall)
.claude/      /sync skill
docs/         research and architecture
```

Your data (`data/*.db`, `cockpit.config.json`, `logs/`) is git-ignored.
