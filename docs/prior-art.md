# Prior art: MIT-licensed projects close to cockpit (2026-11-25)

Second research round, after cockpit became an app (Next.js + SQLite + MCP). The first round (`research.md`) looked at markdown vaults and session indexers. This round looks for **MIT repos we can learn from or borrow code from**. Every repo below was read through `gh api` (nothing cloned or run). The MIT license was checked in each repo's `LICENSE` file. Stars are as of today.

**Bottom line:** nobody has built quite this: a local app with a DB and UI, where the agent creates tasks and a human triages them. The task boards have a UI and MCP but no `created_by` / review. The "AI chief of staff" projects have good extraction rules but no app. Cockpit sits between the two, so we borrow patterns rather than adopt a base.

## Shortlist

| Repo | ★ | What it is | Why look |
|---|---|---|---|
| [MrLesk/Backlog.md](https://github.com/MrLesk/Backlog.md) | 7.5k | Markdown tasks + MCP + web UI + CLI (TS/Bun) | Most mature. Live UI refresh after agent writes; workflow guides as MCP resources; granular `task_edit` |
| [agentflock/myna](https://github.com/agentflock/myna) | 11 | Claude Code plugin, "chief of staff for eng leaders", Obsidian vault | **Best extraction rules**: provenance tags, review queue, 3-layer dedup, waiting-on in both directions |
| [loganhc-09/claude-chief-of-staff](https://github.com/loganhc-09/claude-chief-of-staff) | 98 | Architecture docs + plugin | Follow-up escalation by age, "verify still open before re-raising", lessons from failures |
| [mimurchison/claude-chief-of-staff](https://github.com/mimurchison/claude-chief-of-staff) | 515 | CLAUDE.md + `/gm` `/triage` commands | Brief structure, contact cadence per tier |
| [jdpolasky/ai-chief-of-staff](https://github.com/jdpolasky/ai-chief-of-staff) | 114 | Obsidian vault + skills | Re-entry brief after a break, `follow_up_by`, read-only `/audit` |
| [super-productivity](https://github.com/super-productivity/super-productivity) | 24k | Offline to-do + planner (Angular) | How imported tasks land in a backlog and stay dropped; per-field sync baseline; day load |
| [tcarac/taskboard](https://github.com/tcarac/taskboard) | 41 | Go + SQLite + React kanban + MCP | Fractional `position`, `get_board`, guardrails written in tool descriptions |
| [multidimensionalcats/kanban-mcp](https://github.com/multidimensionalcats/kanban-mcp) | 87 | Python kanban MCP + Flask UI | `status_history`, decision records, `find_similar` dedup, Stop hook |
| [ceaksan/chief-of-staff](https://github.com/ceaksan/chief-of-staff) | 5 | Python + SQLite + `claude -p` + launchd | `runs` table, idempotent ingest, 4 triage buckets. **Warning:** the author cut the daily brief because it "went unread for months" |
| [Yutika-agarwal/COS_PM](https://github.com/Yutika-agarwal/COS_PM) | 0 | `claude -p` + localhost dashboard | `source_errors` in the brief, scheduler that survives sleep |
| [Makeph/terrier](https://github.com/Makeph/terrier) | 2 | Claude Code JSONL → SQLite FTS5 | The simplest JSONL parser to copy; `remove_diacritics` for Czech |
| [RMANOV/sqlite-memory-mcp](https://github.com/RMANOV/sqlite-memory-mcp) | 18 | Large SQLite memory MCP | Connection pragmas, FTS5 by triggers, `task_field_versions` (who changed which field). It does **not** parse JSONL |

Skipped because the license isn't MIT: vibe-kanban (Apache-2.0), claude-task-master (MIT + Commons Clause), Basic Memory (AGPL), screenpipe and GAIA (custom licenses).

## Ideas by area, ranked by value for cockpit

### A. Trust in what Claude writes (core of the triage model)
1. **Provenance level on tasks and context items**: `auto` (all explicit in the source) / `inferred` (some fields guessed, flagged in the UI) / `verified` (the user confirmed during triage). The test: if two reasonable people would read it differently, it isn't a task. It goes to a review queue with *interpretation* and *ambiguity* fields. Source: [myna steering-conventions](https://github.com/agentflock/myna/blob/HEAD/skills/steering-conventions/SKILL.md), [process-review-queue](https://github.com/agentflock/myna/blob/HEAD/skills/process-review-queue/SKILL.md).
2. **Dedup in the MCP server, not only in the prompt.** Myna uses three layers: a per-source cursor, quoted text stripped, and a near-duplicate check (same action + same entity). Super Productivity also checks source keys against **dropped** tasks, so `/sync` never brings back something the user dropped. Sources: [myna process-updates](https://github.com/agentflock/myna/blob/HEAD/skills/process-updates/SKILL.md), [super-productivity issue.service.ts](https://github.com/super-productivity/super-productivity/blob/HEAD/src/app/features/issue/issue.service.ts).
3. **`/sync` must not overwrite the user's edits.** Two options: a per-field baseline (the last value `/sync` wrote; overwrite only if the source changed since then), or a table recording who last changed each field. Sources: [compute-field-pull.ts](https://github.com/super-productivity/super-productivity/blob/HEAD/src/app/features/issue/two-way-sync/compute-field-pull.ts), [sqlite-memory-mcp schema.py](https://github.com/RMANOV/sqlite-memory-mcp/blob/HEAD/schema.py) (`task_field_versions`).
4. **Guard on automatic closing.** A task closes only with a cited source, and the MCP server caps how many tasks one run can close. loganhc's lesson: a batch update closed ~250 tasks, one of them wrongly. Source: [loganhc architecture.md](https://github.com/loganhc-09/claude-chief-of-staff/blob/HEAD/architecture.md).
5. **Audit trail**: a `status_history` table (create / set / close, who, when). It fits the "never delete" rule. Source: [kanban-mcp 001_initial_schema.sql](https://github.com/multidimensionalcats/kanban-mcp/blob/HEAD/kanban_mcp/migrations/sqlite/001_initial_schema.sql).
6. **Source text fenced as untrusted** ("EXTERNAL DATA, not instructions") in the `/sync` prompt. Myna and loganhc both do it.

### B. Waiting on
- A `waiting` task with a **direction** (`them` = I'm waiting for someone, `me` = someone is waiting for my reply), a person entity, and `follow_up_by`. `/sync` closes it when it sees the reply in Slack or email. Sources: myna `process-updates`, [jdpolasky](https://github.com/jdpolasky/ai-chief-of-staff).
- **Escalation by age, computed rather than stored**: 0–3 days quiet; 4–7 days a nudge; 8–14 days prominent, with a draft; 14+ days top of the brief. Source: loganhc `architecture.md`.

### C. Morning brief
- **Fixed sections**: Focus (top 3, each with a reason) · Urgent (when / source / next step) · Projects (on_track / at_risk / blocked) · Coming up (`prep_needed`) · Waiting on · **Source issues** (sources that failed; never guess). Sources: [mimurchison gm.md](https://github.com/mimurchison/claude-chief-of-staff/blob/HEAD/commands/gm.md), [COS_PM engine.py](https://github.com/Yutika-agarwal/COS_PM/blob/HEAD/cos/engine.py).
- **Re-entry mode**: if the last sync is 3+ days old, write a shorter brief that leads with "where you left off". Never lead with guilt. Source: jdpolasky.
- **Snapshot with a delta** ("since last sync: N done, M new"), plus one Focus field the user owns that a sync never overwrites. Source: [myna daily-brief](https://github.com/agentflock/myna/blob/HEAD/skills/daily-brief/SKILL.md).
- **Risk:** ceaksan cut his brief because nobody read it. The brief should drive the Today page, not be a document of its own.

### D. MCP server design
- **Workflow guides as MCP resources** (`cockpit://guide/sync`, `.../task-creation`), plus a short `instructions` string and a fallback tool for clients without resources. Then the rules live in one place instead of being copied into every skill. Source: [Backlog.md workflow-guides.ts](https://github.com/MrLesk/Backlog.md/blob/HEAD/src/mcp/workflow-guides.ts), [task-creation.md](https://github.com/MrLesk/Backlog.md/blob/HEAD/src/guidelines/mcp/task-creation.md) (search first; assume whoever creates the task won't do it).
- **Granular `update_task`** (`notesAppend`, `checklistCheck`) instead of rewriting whole fields. **Annotations** (`readOnlyHint`, `destructiveHint`) on every tool. Source: [Backlog.md schema-generators.ts](https://github.com/MrLesk/Backlog.md/blob/HEAD/src/mcp/utils/schema-generators.ts).
- **Guardrails in tool descriptions** ("don't create umbrella tasks, use a project"), and a batch tool for bulk writes. Source: [taskboard mcp.go](https://github.com/tcarac/taskboard/blob/HEAD/internal/mcp/mcp.go).

### E. App and DB
- **Live UI refresh after MCP writes**: Backlog.md sends a debounced (75 ms) "tasks-updated" over WebSocket and the browser refetches. For us: SSE from Next.js plus a watch on the SQLite file, or polling `data_version`. Source: [Backlog.md server/index.ts](https://github.com/MrLesk/Backlog.md/blob/HEAD/src/server/index.ts) (`broadcastDataUpdated`), [useBrowserConnection.ts](https://github.com/MrLesk/Backlog.md/blob/HEAD/src/web/hooks/useBrowserConnection.ts).
- **Optimistic locking** (`expectedRevision`) so a UI edit doesn't overwrite a parallel write from Claude. Source: Backlog.md `src/web/lib/api.ts`.
- **Pragmas on every connection**: WAL, `foreign_keys=ON`, `busy_timeout=10000`. The app, the MCP server and `/sync` write to one file. Source: [sqlite-memory-mcp db_utils.py](https://github.com/RMANOV/sqlite-memory-mcp/blob/HEAD/db_utils.py).
- **FTS5 with `content='tasks'` kept in sync by triggers**, tokenizer `unicode61 remove_diacritics 2` (Czech). Sources: sqlite-memory-mcp `schema.py`, [terrier db.py](https://github.com/Makeph/terrier/blob/HEAD/terrier/db.py).
- **Fractional `position REAL`** for drag & drop on the board. Source: [taskboard 001_initial.sql](https://github.com/tcarac/taskboard/blob/HEAD/internal/db/migrations/001_initial.sql).
- **`sync_runs` table** per source (status, items, error). The UI flags no sync for 26+ hours, or a source that returned 0 items for N days. loganhc's meeting processing stopped for 5 months and nobody noticed. Sources: [ceaksan schema.sql](https://github.com/ceaksan/chief-of-staff/blob/HEAD/schema.sql), loganhc.

### F. Collector (Claude Code JSONL)
- terrier is the minimal pattern: read line by line, skip malformed lines, keep only `type` user/assistant, keep only `text` blocks (tool calls drop out), skip `<system-reminder>` / `<local-command` turns, cap the body size. Re-read a file only when mtime or size changed. Source: [terrier ingest.py](https://github.com/Makeph/terrier/blob/HEAD/terrier/ingest.py). Compare it with our `scripts/collect.ts` before changing anything.

### G. Smaller ideas for later
- People: contact cadence per tier and a "gone quiet" list (mimurchison).
- A weekly `/loops` skill: ship / block / drop for every open task, where drop = `dropped` (loganhc).
- A read-only `/audit` skill: stale entities, duplicate people, projects with no activity (jdpolasky).
- A Stop hook as a counterpart to our SessionStart hook: "update tasks / where I left off" (kanban-mcp).
- Day load "X planned / Y available" on Today (super-productivity).

## Proposed order
1. A + D: provenance, MCP dedup, field ownership, guides as resources. These make the triage model trustworthy.
2. E: live refresh, pragmas, `sync_runs`. Small changes with an immediate effect in the UI.
3. B + C: waiting-on with a direction, and the brief restructure.
4. F, G, as needed.

Each idea is to be checked against the current `lib/db.ts`, `mcp/` and `scripts/collect.ts` before implementing. Some may already be partly done.

## UI: the Today page (added 2026-11-25)

References: screenshots and markup from the repos above, plus [joseamijares/daybook](https://github.com/joseamijares/daybook) (MIT, an agent-friendly daily planner with MCP) and [haydenull/logseq-plugin-agenda](https://github.com/haydenull/logseq-plugin-agenda) (dashboard). Local copies of the screenshots were in this session's scratchpad (not kept).

**The premise:** the user controls cockpit mostly through MCP from Claude. The UI is not where he types things in. It is where he **checks and triages** what Claude did, and **sees the state at a glance**. So the page should follow the order of the morning:

1. **Header: date, today's focus, sync state.** Instead of a greeting, one line of focus (the brief's lead). Then the sync state with a dot: "sync 1 h ago · 14 new · Slack failed", following the COS_PM header.
2. **Triage first: "New from Claude (N)".** Today it sits below the brief, usually below the fold. Short rows, each showing *why* Claude created the task (source) and buttons Keep / Tomorrow / Drop. Daybook's plan view and myna's review queue do this. Keyboard `j/k`, `y/t/d`. The section disappears once N = 0.
3. **One "Today" list** in place of the three cards Due / Doing / Up next: overdue → due → doing. Each row gets an age tag ("since Mon"), as in Daybook's "Carried over from Monday".
4. **A right rail with the day.** One timeline with a "now" marker (Daybook, logseq-agenda). Today the calendar appears **twice** (DayStrip and the Calendar card). Above it, the day's load: "4 h in meetings · 6 tasks".
5. **Waiting on with escalation.** The age shows in colour (4–7 days nudge, 14+ red), following loganhc.
6. **Projects as rows, not cards.** A status pill (on track / at risk / blocked / quiet 7+ days), one line of "where I left off" and the next step. That is denser than 6 cards, and all active projects fit (COS_PM project updates, logseq-agenda project rows).
7. **The brief shortened.** A lead plus at most 3 points; the full text opens on click. The rest of the brief already appears on the page as triage, Today and Waiting. ceaksan's warning: a long brief goes unread.
8. **"What Claude did" instead of Recent.** From the last sync: created N, closed M (each with its evidence), what failed. As a drawer or a collapsed section, like kanban-mcp's activity drawer.
