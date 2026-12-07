# Cockpit visual design — GitHub style

Design call (2026-11-25): the app should look like GitHub — clean, familiar, no decorative accent.
The colours are GitHub's Primer functional palette (primer/primitives, MIT); the typeface is Mona Sans (OFL, Google Fonts).
An earlier "Night chart" direction (chart paper + magenta) was dropped: the magenta read as odd.

## Tokens (`app/globals.css`)

| Token | Light | Dark | Primer equivalent |
|---|---|---|---|
| `--bg`, `--panel` | `#ffffff` | `#0d1117` | bgColor-default |
| `--panel-2` | `#f6f8fa` | `#151b23` | bgColor-muted (header bar, Box headers, inputs) |
| `--panel-3` | `#eff2f5` | `#212830` | neutral-muted (Counter, active nav item, segmented track) |
| `--line` | `#d1d9e0` | `#3d444d` | borderColor-default |
| `--ink` / `--ink-2` / `--ink-3` | `#1f2328` / `#424a53` / `#59636e` | `#f0f6fc` / `#c9d1d9` / `#9198a1` | fgColor-default / – / fgColor-muted |
| `--accent` | `#0969da` | `#4493f8` | accent (links, focus, active nav bar, now-needle, topics) |
| `--primary` | `#1f883d` | `#238636` | primary button ("Keep") |
| `--done` | `#8250df` | `#ab7df8` | done (closed/completed, like a closed issue) |
| ok / warn / danger | Primer success / attention / danger | | |

All text tokens are ≥ 4.5:1 on every surface in both themes.

## Components (Primer patterns, in Tailwind)

- **Header**: grey bar with the logo, a search field that opens the ⌘K palette, and the last sync.
- **NavList** (sidebar, ≥ lg): active item on a neutral background with a 4px blue bar on the left; bottom tab bar below lg.
- **Box** (`Card`): bordered, 6px radius, grey header with a 14px semibold title and a `Counter`.
- **Label** (`Pill`): rounded-full outline label. **Topic tags**: blue pills, as GitHub topics.
- **SegmentedControl**: grey track, the selected option white with a border.
- **Repo-card** for projects: blue semibold name, grey description, meta row.
- Task checkbox turns purple when done; new items carry a blue dot.

## Activity heatmap and weekly review (2026-11-25)

- **Heatmap** (`components/Heatmap.tsx`, on Projects and each project page): GitHub's contribution graph — 26 weeks as columns, Monday first, 11px squares 3px apart, month and weekday labels, "Less ■■■■■ More" legend. Count per day = context items + completed tasks (`done_at`); for a project only items whose primary project it is (same as its timeline). Five levels relative to the busiest day, colours from Primer `contribution-default-bgColor-0…4` (`--heat-0…4`). Tooltip is the Primer dark tooltip (`--tip`). Click (touch: second tap) or Enter opens that week in the review; arrow keys move between days.
- **Weekly review** (`/review?w=YYYY-MM-DD`, nav "Week"): Primer BtnGroup for previous / this / next week, a stats row with a 7-day strip in the same greens, then one Box per project (context items, tasks done, tasks added, current "where I left off"). "Where I left off" is only stored as the latest value, so past weeks say so. Quiet active projects are listed at the end.

## Kept from the first pass

- The day strip on Today (meetings on a time ruler, elapsed time hatched, now-needle — now blue).
- Project colours from a fixed OKLCH hue set (`chartColor` in `lib/ui-format.ts`).
- One focus-visible style, reduced motion respected, larger touch targets on coarse pointers.

## Today page, reworked (2026-11-25)

Ordered as a morning: triage first, then today, the day, waiting on, the last sync, projects. Rationale and sources: `docs/prior-art.md`, "UI: the Today page".

- **Header**: date, greeting, the brief's first paragraph as the lead (`briefLead` in `lib/format.ts`); stats: meetings (count · total time), new from Claude, overdue, waiting.
- **New from Claude** (only when there are any): blue-edged Box, each row shows its source on a second line and Keep / Tomorrow (due → tomorrow) / Already done (closed with a note, so false positives can be counted) / Drop. Keyboard: J/K move, E keep, S tomorrow, D already done, X drop, Enter open (`components/TriageKeys.tsx`). New tasks don't repeat in the lists below.
- **Today**: one list, overdue and due first, then in progress; rows carry "since Mon" once a task is 2+ days old (warn after a week).
- **Up next**: open tasks with no date yet, by priority, then oldest; on hover (always on touch) Today / Tomorrow / By Friday (Monday–Thursday), keys T, S, W. J/K from outside any list enter the first list on the page.
- **Waiting on**: follow-up date first, then the longest silent; days without change (warn 4+, red 14+). Parking a task without a date sets a follow-up date 3 working days ahead (`updateTask` / `createTask` in `lib/db.ts`).
- **Last sync** replaces the Calendar card (the day strip already shows the meetings) and Recent activity (Timeline has it): created (and how many are still new), closed by Claude with the evidence line from the MCP close guard, context items, the run's summary, a warning when a working morning went by without a sync (`missedWorkdays` in `lib/dates.ts`; a Friday sync is fine on Monday). The same check runs in `npm run doctor` and in the SessionStart hook, which asks Claude to suggest a catch-up.
- **Sessions** (Stop hook, `scripts/session-stop.ts` → `sessions` table): each project page has a "Last sessions" card (when, turns, branch, uncommitted / unpushed, Claude's last reply, a copy button for `claude --resume`); session items in any timeline get the same button (`resumeCommand` in `lib/db.ts`, folder from the session or the project); Today's project rows flag uncommitted work from the newest session. The SessionStart hook tells a new session how the previous one in the project ended.
- **Full morning brief**: collapsed `details` at the end of the left column.
- **Where I left off**: all active projects as rows: name + last activity, status + next step, pills for overdue tasks, quiet 7+ days and open count.
