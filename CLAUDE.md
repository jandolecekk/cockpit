# cockpit

A local work manager (Next.js + SQLite) with an MCP server, so Claude can read and control it. A daily `/sync` pushes context (Claude Code sessions, git, and whatever calendar, meeting-notes and chat tools the user has connected) into it and creates tasks; the user triages them in the UI. Design: `docs/architecture.md`, `docs/design.md`.

Personal notes, status and private docs go in `CLAUDE.local.md` and `private/`; both are git-ignored.

## Rules
- Claude creates tasks directly (`created_by: claude`, `reviewed = 0` → shown as new); the user triages. Never delete tasks; drop = status `dropped`.
- Everything local and free: SQLite in `data/` (git-ignored), no paid services, no telemetry.
- The engine (app, skills, scripts, hooks, schema) is shareable; the data is private. Never hard-code home paths, personal names or machine-specific values: read them from `cockpit.config.json` (see `lib/config.ts`).
- Every context line carries its source. No source → leave it out. Never invent.
- Folders listed in the config's `exclude` never enter the cockpit.
- Sources are capabilities, not products. A named connector may appear in one place only: `KNOWN_TOOLS` in `lib/sources.ts`, as an optional default for headless runs that a hint or `false` in the config removes. Skills, scripts, the UI and other code never name a calendar, meeting-notes or chat tool as the way to do something (examples in a list of several are fine). `/sync` discovers what is connected; `sources` in the config steers it (README "Sources").
- Stack: Next.js + Tailwind, SQLite via the built-in `node:sqlite` (Node 22.18+, no native deps), MCP server over stdio in the same repo. Keep the schema portable to Postgres.

## Layout
- `app/`, `components/`: UI. `/settings` edits `cockpit.config.json` through `lib/settings.ts`, which owns a fixed list of keys; `allowedHosts`, `guard` and `notifications.url` are never writable from the browser. `lib/db.ts`: schema and data access shared by the app, the MCP server and the scripts.
- `mcp/server.ts`: MCP server. `.claude/skills/`: `/setup` (guided install for a new user: follow it when asked to set up or install cockpit), `/sync`, `/backfill` and `/audit` (read-only data audit; fixes only on the user's yes).
- `scripts/`: collector, setup, doctor, git guard (`guard.ts`, `git-hooks/`), demo data, headless runners, SessionStart hook, macOS app install.

## Checks
- `npm test`, `npm run typecheck` and `npm run build` before committing (CI runs all three on every pull request). Tests live in `test/` and use the built-in `node:test`; each file gets its own temporary database.
- `npm run test:pages` (after `npm run build`, CI runs it too) serves the build with demo data and empty, in en and cs, on free ports with temp databases, and checks every page renders (`test/pages/`).
- `npm run demo` serves fictional data on http://localhost:3335 for UI work and screenshots.
- `npm run demo:empty` serves an empty cockpit (fresh install, no sync) on the same port.

## Before you commit / push
- The repo is public. The git guard (`scripts/guard.ts`, hooks in `scripts/git-hooks/`, enabled by `npm run setup` step 6) blocks commits and pushes whose added lines, file names or messages contain people's full names or project names from the local cockpit, excluded folders, home paths, e-mail addresses or secrets, and commits whose author e-mail is not a noreply address. `npm run doctor` shows whether it is on and which database it reads.
- In a git worktree the guard reads `data/cockpit.db` and `cockpit.config.json` from the main checkout on its own; no environment variables are needed. `COCKPIT_DB` and `COCKPIT_CONFIG` add a source, they never replace those; files that git tracks are never read, and a worktree's own database or `guard.allow` does not count. If a commit or push prints that names and projects were or could NOT be checked, stop and fix that first (`npm run doctor`); with `git config cockpit.requireDatabase true` (set by `npm run setup`) it is refused. Former names of projects renamed in the app are blocked too.
- When it blocks, fix the content: made-up names (as in `scripts/demo.ts`), `~` instead of a home path. Never bypass it with `--no-verify` on your own; only the user may decide that.
- A real false positive goes to `scripts/git-hooks/allowlist.txt` only if the term is generic; anything personal goes to `guard.allow` in `cockpit.config.json`.
- `npm run guard` scans every tracked file.
