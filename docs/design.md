# Cockpit visual design: native macOS

Design call (2026-12-07): cockpit runs as a Dock app next to Reminders, Notes and Calendar, so it should feel like one of them.
Navigation and controls follow platform conventions; identity lives in the project colours, the day strip and the triage tray.
Earlier directions, both dropped: "Night chart" (chart paper + magenta) and a GitHub/Primer look (read as a website, eight equal boxes with no focus).

Reviewed against Apple's Human Interface Guidelines (principles, accessibility, colour, typography, layout, dark mode, materials). No Apple fonts, symbols or text are shipped: the system font comes from the OS, icons are lucide.

## Tokens (`app/globals.css`)

Every colour is `light-dark(light, dark)`. It follows the system appearance, or the one chosen at the foot of the sidebar (System / Light / Dark, `components/Appearance.tsx`, cookie `cockpit-theme`, `data-theme` on `<html>`). Apple advises against an app-level appearance switch; System is the default and the switch is a convenience.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg`, `--panel` | `#ffffff` | `#1e1e1e` | window and content |
| `--panel-2` | `#f5f5f7` | `#2a2a2c` | fill: hover, inputs, tinted groups |
| `--panel-3` | `#e8e8ed` | `#3a3a3c` | selection, pressed |
| `--line` / `--line-strong` | `#e5e5ea` / `#c7c7cc` | `#38383a` / `#545458` | separators, control borders |
| `--ink` / `--ink-2` / `--ink-3` | `#1d1d1f` / `#3a3a3c` / `#6c6c70` | `#f5f5f7` / `#d1d1d6` / `#a1a1a6` | label / body / secondary |
| `--accent` | `#0062cc` | `#4aa3ff` | links, icons, selection, "new" |
| `--accent-fill` | `#0062cc` | `#0a72e0` | filled buttons with white text |
| `--accent-soft` | `#e8f1fc` | `#1b2a3d` | the triage tray, tinted capsules |
| `--danger` / `--warn` / `--ok` | `#d70015` / `#b25000` / `#1f7a35` | `#ff6961` / `#ffb340` / `#34c759` | overdue + high priority / ageing, uncommitted / success |
| `--now` | `#e0242b` | `#d9302a` | the current-time line, as in Calendar |
| `--heat-0…4` | accent in five steps | | activity heatmap and week strip |

Contrast (WCAG): text ≥ 4.5:1 everywhere. Secondary text 5.1:1 on white, 4.7:1 on the sidebar, 6.5:1 in dark. Accent text 5.8:1 / 6.3:1. White on `--accent-fill` 5.8:1 / 4.7:1, on `--now` 4.7:1 / 4.8:1. Apple's system blue `#007aff` is only 4.0:1 on white, so small text uses the deeper `#0062cc`. CSS system colours (`AccentColor`, `-apple-system-blue`) are not available in Chromium, so the values are ours.

One colour, one meaning: blue = interactive, selection, new. Red = overdue, high priority and now (all "time-critical"). Orange = ageing and uncommitted work. Project colours (one stored palette colour per project, `projectColor`) identify projects; project names stay in the text colour. See "Project colours" below.

## Type

System font stack `-apple-system, BlinkMacSystemFont, system-ui, …` (SF Pro on a Mac, nothing bundled). Numbers that line up use `tabular-nums`.

| Style | Size / line | Weight |
|---|---|---|
| Large title (`PageTitle`) | 26 / 32, −0.02em | bold |
| Section (`SectionTitle`, `Card`) | 17 / 22 | semibold, count in secondary 15 regular |
| Lead | 15 / 22 | regular |
| Row | 14 / 20 | regular |
| Secondary | 13 / 18 and 12 / 16 | regular, `--ink-3` |
| Caption (keyboard hints, hours) | 11 / 14 | the floor, never smaller |

## Layout and components

- **Sidebar** (≥ lg): floating Liquid Glass panel inset from the window edge. Search (⌘K), Today / Tasks / Week, a Context group (Projects, People, Graph, Timeline), then the active projects with colour and open count, as lists in Reminders. Appearance control at the foot, under it the version in 11px secondary text ("Cockpit 0.4.0"; with a newer release, "0.4.1 available" in the accent colour, linking to its notes). Phones and tablets show the same line centred at the foot of every page.
- **Tab bar** (< lg): floating glass capsule with five tabs: Today, Tasks, Week, Projects, Search. The Projects tab stands for the Context group: on those pages a segmented control switches between Projects, People, Graph and Timeline (`ContextSwitcher`).
- **Sections, not boxes**: a section is a 17px title on the window. A tinted surface (`rounded-panel bg-panel-2` or `bg-accent-soft`) only where grouping needs it; on Today that is the triage tray alone.
- **Rows**: inset separators (under the text, not under the checkbox), hover fill, 18px round checkbox, a small red flag with the label "High priority" before the title (`PriorityFlag`; the red checkbox ring alone would be colour only), meta in 12px secondary. A task Claude created that is not triaged yet has an accent dot with a tooltip and label (`NewDot`); the Tasks page shows a one-line legend for the marks that are on the page.
- **Dates**: one short format per language, `shortDate`: "1 Dec" in English, "1. 12." in Czech; the weekday and full date are in the tooltip. A date in another year carries the year ("1 Dec 2025"). Today and tomorrow are words. Ages are spelled out with the right plural: "3 days overdue", "waiting 8 days", "since 9 Dec". All of it lives in `lib/ui-format.ts` (client-safe); `lib/format.ts` wraps it with the configured language and timezone.
- **Buttons**: macOS push buttons, 24px (36px on touch). Filled accent for the primary action, white with a hairline ring for the rest. Every action has a text label; its key is in the tooltip.
- **Segmented control**: `bg-ink/[0.06]` track, selected segment `--segment` (white; `#5a5a5e` in dark, lighter than the track as on macOS) with a shadow.
- **Liquid Glass** (`.glass`): only on the floating layer (sidebar, tab bar, ⌘K palette, task drawer), never in content. Blur 28px, saturation 1.5, a hairline edge and a top highlight. With Reduce Transparency or Increase Contrast it turns opaque with a stronger border.
- **Live refresh** (`components/LiveRefresh.tsx`): the open app stays current when Claude, `/sync` or a hook changes the data. While the window is visible it fetches a change stamp (`/api/changes`, `changeStamp()` in `lib/db.ts`: counts and newest timestamps of what the pages show, a counter for in-place context edits and tag swaps, plus the date) every 30 s and when the window comes back to the front, and calls `router.refresh()` only when the stamp changed. That re-renders the server components and keeps client state and scroll, so an open drawer or palette stays open; the drawer reloads its task unless your own change is still being saved. While a text field has focus it waits until you leave it (a select does not hold it back). The graph keeps its layout: the same data starts no new simulation, and a real change settles from where every node already is. A card dropped on the board stays in its new column while the move is saved. No reload button.
- **Task drawer**: opens at once (the URL changes in place with `history.pushState`, no page round trip) with a skeleton until the task loads. Due shows the date in the app's format and opens the native picker; under it Today / Tomorrow / Friday and a clear button (`dueShortcuts`: Friday is next week's from Friday on, and is left out on a Thursday, when it is tomorrow). Esc with the picker open closes the picker only. A failed load says so instead of leaving the skeleton.
- **Touch**: controls are at least 36px tall on a coarse pointer (`pointer-coarse:`); standalone text links get a taller hit area without moving the layout. Person and topic chips (`EntityChip`) grow from 24px to 36px.
- **Focus**: one focus-visible style, a 3px accent halo like macOS. Reduced motion is respected; there is no decorative animation.

## Project colours

![Tasks page with demo data: five projects, five colours](screenshots/project-colors.png)

- **Stored, not derived.** Each project keeps a palette colour in `projects.color`. A hash of the slug made two projects out of five share a colour, so the sidebar, chips and graph could not be told apart.
- **Palette** (`PROJECT_PALETTE` in `lib/ui-format.ts`): ten named colours (purple, green, yellow, red, sky, teal, pink, orange, indigo, blue). Lightness and chroma come from the appearance (`--proj-l` / `--proj-c`: 0.62 / 0.17 in light, 0.74 / 0.14 in dark), so the stored name works in both; blue, red, green, teal and indigo are a step darker, which keeps neighbours on the wheel apart. Every pair is at least 0.08 apart in OKLab; every colour is at least 3:1 against the window and the sidebar (the lowest: sky on the light sidebar, about 3.2:1, and indigo on the dark sidebar, about 3.8:1), computed after mapping into sRGB.
- **Assignment**: a new project takes the first palette colour no live project has (the order above: the first five are spread around the wheel, and the blues come late because blue already means "interactive" and "new"); with more live projects than colours, the least used one. An archived project gives its colour up; when it comes back and the colour is taken, it gets the next free one. A database from before 0.4.0 gets distinct colours on the first open, most recently active project first.
- **One helper**: `projectColor(slug)`. The root layout publishes each project's colour as a CSS variable (`--pc-<slug>`, `projectColorCss`), so server and client components, the graph included, need only the slug. A colour is never the only cue: the project's name is always next to it.

## Editing a project

![The project editor with demo data, dark appearance](screenshots/project-editor.png)

- The project page has **Archive / Unarchive** and **Edit** at the right of the title (quiet buttons, `components/styles.ts`). Edit opens a modal sheet on glass (`components/ProjectEditor.tsx`, a native `<dialog>`: focus stays inside, Esc and a click outside cancel, focus returns to the button).
- Fields: name, description, colour (ten swatches as a radio group in wheel order, each with its name; a line says which other project already has the picked colour), status as a segmented control (Active, Paused, Personal, Archived; two rows on a phone), where I left off, next step. Cancel discards; Save writes everything at once.
- Archived is the stored status `done`: the project leaves the sidebar and the lists of active work and keeps its tasks and history.
- Validation is on the server (`lib/project-edit.ts`, `app/project-actions.ts`): a name is required, texts have length limits, status and colour must be known values; nothing is saved when a field is wrong. Only the fields the user changed are sent and checked (`changedProjectFields`), so a text that MCP or `/sync` stored longer than the form allows does not block other edits, and an untouched field never overwrites what a sync wrote meanwhile. Emptying a text clears it. `/sync` still rewrites "where I left off" when it finds newer work, and the sheet says so.

## Today page

Ordered as a morning: date and sync status, greeting, the brief's lead (`briefLead`), the day strip, then triage, today, up next, the full brief; waiting on and the last sync on the right; where I left off below. Rationale and prior art: `docs/prior-art.md`, "UI: the Today page".

- **Day strip** (signature element): meetings as Calendar blocks (tint + leading bar, the true duration a shade darker under the label), the elapsed part of the day a shade darker, a red now line with the time. About 90px tall for one lane. Each block reserves the room its own title needs (90–240px); one cut by the end of the day drops its start time to keep the title. A block is a button: click, tap or Enter shows the time range, full title and attendees under the strip (the tooltip alone does not work on touch).
- **New from Claude**: the one tinted surface. Rows show their source, then Keep / Tomorrow / Already done / Drop. Keyboard: J/K move, E keep, S tomorrow, D already done, X drop, Enter open (`components/TriageKeys.tsx`).
- **Today**: overdue and due first, then in progress; "since 9 Dec" once a task is 2+ days old (orange after a week). **Up next**: undated open tasks; on hover (always on touch) Today / Tomorrow / By Friday, keys T, S, W.
- **List / By project** (`components/TodayViewSwitch.tsx`, a segmented control in the Today header): how Today and Up next are laid out. The choice is kept per browser in the cookie `cockpit-today-view`, which the server reads, so the page renders the chosen view without a flash. **List** is the flat list; Up next shows its first 8 rows (`UP_NEXT_LIMIT`, most important and oldest first) and "+ N more in All tasks". **By project** (`components/GroupedTasks.tsx`, `groupByProject` in `lib/today-view.ts`) puts the same rows under the project's colour dot, name and count; the name links to the project. Projects come in the order of their most urgent task, "No project" last. In Today, a group with more than 6 rows shows its first 5 and "Show N more" (`components/ShowMore.tsx`; one leftover row is shown rather than hidden behind a link). Up next stays a shortlist by project too (`capByProject`): at most 3 rows of each project and 12 in all, the group header still counts all of the project's tasks, and "+ N more in All tasks" under the list counts the rest. Rows that are not shown are not in the page, so J/K walk the visible rows across groups and the row keys work as in the list. The switch is two toggle buttons in a labelled group (`aria-pressed`), each reachable with Tab.
- **Waiting on**: follow-up date first, then the longest silent; "waiting 8 days" and the follow-up date sit under the title in the narrow column. Once a follow-up date has come (today or past), the row says "Follow up" (orange today, red when late) instead of the date and offers Got a reply / Nudge again / Give up, keys R, N, Q when the row has focus (J/K, as in triage). Row keys run before the global "g + letter" go-to and stand aside while "g" is pending, so one key press never does both (`lib/keys.ts`). Got a reply moves the task back to todo, due today, and clears who we waited on; Nudge again sets the next follow-up 3 working days ahead; Give up drops it, with an Undo toast for 8 seconds. Each leaves a dated line in the notes (`lib/waiting.ts`), read and written in one transaction (`changeTask`) so a note Claude adds at the same time is kept. The Waiting section on Tasks has the same actions. **Last sync**: created (and still new), closed by Claude with evidence, context items as label/value rows, the run's summary, a warning when a working morning went by without a sync (`missedWorkdays`).
- **Where I left off**: active projects as rows: colour, name, last activity, status, next step, tags only for exceptions (overdue, uncommitted, quiet 7+ days), open count in plain text.

## Close the day

`/close` (`app/close/page.tsx`, `components/CloseDay.tsx`, rules in `lib/day-close.ts`, database in `lib/day-close-db.ts`). One page in the order of an evening, three numbered sections; every button saves at once, so leaving half-way keeps what was done, and nothing is required.

- **Getting there**: from `closeDayFrom` (default 16:00, `null` never) Today's header shows a quiet "Close the day" button; the command palette (⌘K) always lists it, first when the query is empty. Once the day is closed the header shows "Day closed · 17:05" with a green check instead, linking back to the page. The button appears on the next render after the hour (a refresh, a change, or coming back to the window with new data); it is not pushed on the minute. Closing the day is part of the change stamp, so other open windows show the mark within 30 seconds.
- **Which day**: a close before 04:00 belongs to the day before (`closeDateOf`): at 00:30 the page lists yesterday's done and left-over tasks, "Tomorrow" means the day that has just begun, the mark and the nudge count for yesterday, and Today keeps offering the button until 04:00.
- **1. Done today**: tasks completed today, in the order they were finished. Read-only: a check, the title, the project.
- **2. Still open**: tasks due today or earlier that are still to do or in progress (waiting tasks keep their follow-ups), oldest due date first. The buttons are always visible, since deciding is the point: Tomorrow (filled, key S; the next working day when notifications' `weekends` setting is off, and then the button names the day, e.g. "Monday", as does "All to Monday"), Pick a date (P, the native picker, days after today only; where the browser cannot open it from a button, a visible date field takes the button's place), No date (U, back to Up next), Drop (X, status `dropped` with "[dropped 2026-12-10] close of day" in the notes, never deleted). J/K move as in triage. "All to tomorrow" at the right of the title moves the rest.
- **3. A note about the day**: one optional line (280 characters). It is stored as a context item of kind `note` with the source `close of day:<date>`, so it shows on the timeline and in that week's review like everything else; saving again the same day replaces it, and saving the line empty removes it. The filled button "Close the day" remembers the close in `app_state` (`day_closed`: date and time) and returns to Today; on a closed day it reads "Save".
- **Evening nudge** (notification kind `close-day`, `notifications.closeDayAt`, off by default): "Close the day" with the day's numbers, opens `/close`. It follows the quiet hours and the weekend setting like the other scheduled kinds and is skipped once the day is closed.

## Activity, weekly review, sessions

- **Heatmap** (`components/Heatmap.tsx`): up to 26 weeks, starting at the first week with data (at least 8, `trimLeadingWeeks`), Monday first, five levels relative to the busiest day in the `--heat` scale; tooltip, click or Enter opens that week in the review, arrow keys move between days.
- **Weekly review** (`/review?w=YYYY-MM-DD`): previous / this / next week, stats, a 7-day strip, one section per project. An empty week says so and points to the previous one.
- **Triage stats** in the weekly review (`triageStats` in `lib/activity.ts`, from `task_events`): how the week's new tasks were triaged (kept, planned, already done, dropped) and the share of Claude-created tasks that were dropped, a signal for tuning `/sync`. Hidden in a week with no triage. A task only opened in the drawer counts by what happened to it next that week, else as kept; tasks cleared with "Keep all" count only by what happened to them next, else not at all.
- **Task history** (`lib/history.ts`, the History section at the bottom of the task drawer): newest first, one quiet line per change ("Moved to waiting · 3 Dec", "Due set to 12 Dec by Claude"), five rows and then "Show earlier". Events written by one change share a timestamp and read as one line: a follow-up action or a triage decision stands for the status, date and note it set. The actor is named only when it was not the user. The full time is in the date's tooltip; an appended note's text in the row's tooltip.
- **Old and undated** (`components/StaleTasks.tsx`, `lib/stale.ts`, `lib/stale-tasks.ts`): at the end of the current week's review (`/review#stale`), open tasks (to do or in progress, already triaged) with no due date that were created and last changed more than 7 days ago. The age counts from the last change, so a task whose date was taken off today is not old, however long ago it was created; rows say "No change for 12 days". Longest untouched first under their project, "No project" last. Waiting tasks are left out: they carry a follow-up date and have their own actions. Rows are planning rows as in Up next (Today / Tomorrow / By Friday, keys T, S, W) plus Drop (X): status `dropped` with a dated line in the notes ("[dropped 2026-12-11] weekly review: no due date, untouched for 15 days"), never deleted, and left alone when the task got a date or was edited meanwhile. "Drop all older than 30 days (N)" asks in place before it acts (`components/ConfirmAction.tsx`: the question with the count, a labelled confirm and Cancel; Cancel has the focus, Esc cancels, a held key does not confirm). It sends the ids of the rows on the page, and the server drops only those that are still old and undated at that moment. Every drop here, one row or all, shows the Undo toast for 8 seconds (`components/UndoToast.tsx`): Undo puts each task back to its status, removes the note line and restores its last-change time, so it is listed again. Dropped tasks have no list of their own in the app; they stay in the database and in search. On Today, one quiet line under Up next ("12 tasks have had no date and no change for over a week · Review") links there; it shows from 5 such tasks up (`STALE_HINT_MIN`).
- **Sessions** (Stop hook, `scripts/session-stop.ts`): each project page has "Last sessions" with the resume command; Today's project rows flag uncommitted work from the newest session.
