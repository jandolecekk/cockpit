# cockpit

A local work manager (Next.js + SQLite) with an MCP server, so Claude can read and control it. A daily `/sync` pushes context (Claude Code sessions, git, calendar, meetings, Slack) into it and creates tasks; the user triages them in the UI. Design: `docs/architecture.md`, `docs/design.md`.

Personal notes, status and private docs go in `CLAUDE.local.md` and `private/`; both are git-ignored.

## Rules
- Claude creates tasks directly (`created_by: claude`, `reviewed = 0` → shown as new); the user triages. Never delete tasks; drop = status `dropped`.
- Everything local and free: SQLite in `data/` (git-ignored), no paid services, no telemetry.
- The engine (app, skills, scripts, hooks, schema) is shareable; the data is private. Never hard-code home paths, personal names or machine-specific values: read them from `cockpit.config.json` (see `lib/config.ts`).
- Every context line carries its source. No source → leave it out. Never invent.
- Folders listed in the config's `exclude` never enter the cockpit.
- Stack: Next.js + Tailwind, SQLite via the built-in `node:sqlite` (Node 22.18+, no native deps), MCP server over stdio in the same repo. Keep the schema portable to Postgres.

## Layout
- `app/`, `components/`: UI. `lib/db.ts`: schema and data access shared by the app, the MCP server and the scripts.
- `mcp/server.ts`: MCP server. `.claude/skills/`: `/sync` and `/backfill`.
- `scripts/`: collector, setup, demo data, headless runners, SessionStart hook, macOS app install.

## Checks
- `npm run typecheck` and `npm run build` before committing.
- `npm run demo` serves fictional data on http://localhost:3335 for UI work and screenshots.
