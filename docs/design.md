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

One colour, one meaning: blue = interactive, selection, new. Red = overdue, high priority and now (all "time-critical"). Orange = ageing and uncommitted work. Project colours (OKLCH hue from the slug, `projectColor`) identify projects; project names stay in the text colour.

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

- **Sidebar** (≥ lg): floating Liquid Glass panel inset from the window edge. Search (⌘K), Today / Tasks / Week, a Context group (Projects, People, Graph, Timeline), then the active projects with colour and open count, as lists in Reminders. Appearance control at the foot.
- **Tab bar** (< lg): floating glass capsule with five tabs: Today, Tasks, Week, Projects, Search. The Projects tab stands for the Context group: on those pages a segmented control switches between Projects, People, Graph and Timeline (`ContextSwitcher`).
- **Sections, not boxes**: a section is a 17px title on the window. A tinted surface (`rounded-panel bg-panel-2` or `bg-accent-soft`) only where grouping needs it; on Today that is the triage tray alone.
- **Rows**: inset separators (under the text, not under the checkbox), hover fill, 18px round checkbox, a small red flag with the label "High priority" before the title (`PriorityFlag`; the red checkbox ring alone would be colour only), meta in 12px secondary. A task Claude created that is not triaged yet has an accent dot with a tooltip and label (`NewDot`); the Tasks page shows a one-line legend for the marks that are on the page.
- **Dates**: one short format per language, `shortDate`: "1 Dec" in English, "1. 12." in Czech; the weekday and full date are in the tooltip. A date in another year carries the year ("1 Dec 2025"). Today and tomorrow are words. Ages are spelled out with the right plural: "3 days overdue", "waiting 8 days", "since 9 Dec". All of it lives in `lib/ui-format.ts` (client-safe); `lib/format.ts` wraps it with the configured language and timezone.
- **Buttons**: macOS push buttons, 24px (36px on touch). Filled accent for the primary action, white with a hairline ring for the rest. Every action has a text label; its key is in the tooltip.
- **Segmented control**: `bg-ink/[0.06]` track, selected segment `--segment` (white; `#5a5a5e` in dark, lighter than the track as on macOS) with a shadow.
- **Liquid Glass** (`.glass`): only on the floating layer (sidebar, tab bar, ⌘K palette, task drawer), never in content. Blur 28px, saturation 1.5, a hairline edge and a top highlight. With Reduce Transparency or Increase Contrast it turns opaque with a stronger border.
- **Task drawer**: opens at once (the URL changes in place with `history.pushState`, no page round trip) with a skeleton until the task loads. Due shows the date in the app's format and opens the native picker; under it Today / Tomorrow / Friday and a clear button (`dueShortcuts`: Friday is next week's from Friday on, and is left out on a Thursday, when it is tomorrow). Esc with the picker open closes the picker only. A failed load says so instead of leaving the skeleton.
- **Touch**: controls are at least 36px tall on a coarse pointer (`pointer-coarse:`); standalone text links get a taller hit area without moving the layout.
- **Focus**: one focus-visible style, a 3px accent halo like macOS. Reduced motion is respected; there is no decorative animation.

## Today page

Ordered as a morning: date and sync status, greeting, the brief's lead (`briefLead`), the day strip, then triage, today, up next, the full brief; waiting on and the last sync on the right; where I left off below. Rationale and prior art: `docs/prior-art.md`, "UI: the Today page".

- **Day strip** (signature element): meetings as Calendar blocks (tint + leading bar, the true duration a shade darker under the label), the elapsed part of the day a shade darker, a red now line with the time. About 90px tall for one lane. Each block reserves the room its own title needs (90–240px); one cut by the end of the day drops its start time to keep the title. A block is a button: click, tap or Enter shows the time range, full title and attendees under the strip (the tooltip alone does not work on touch).
- **New from Claude**: the one tinted surface. Rows show their source, then Keep / Tomorrow / Already done / Drop. Keyboard: J/K move, E keep, S tomorrow, D already done, X drop, Enter open (`components/TriageKeys.tsx`).
- **Today**: overdue and due first, then in progress; "since 9 Dec" once a task is 2+ days old (orange after a week). **Up next**: undated open tasks; on hover (always on touch) Today / Tomorrow / By Friday, keys T, S, W.
- **Waiting on**: follow-up date first, then the longest silent; "waiting 8 days" and the follow-up date sit under the title in the narrow column. **Last sync**: created (and still new), closed by Claude with evidence, context items as label/value rows, the run's summary, a warning when a working morning went by without a sync (`missedWorkdays`).
- **Where I left off**: active projects as rows: colour, name, last activity, status, next step, tags only for exceptions (overdue, uncommitted, quiet 7+ days), open count in plain text.

## Activity, weekly review, sessions

- **Heatmap** (`components/Heatmap.tsx`): up to 26 weeks, starting at the first week with data (at least 8, `trimLeadingWeeks`), Monday first, five levels relative to the busiest day in the `--heat` scale; tooltip, click or Enter opens that week in the review, arrow keys move between days.
- **Weekly review** (`/review?w=YYYY-MM-DD`): previous / this / next week, stats, a 7-day strip, one section per project. An empty week says so and points to the previous one.
- **Sessions** (Stop hook, `scripts/session-stop.ts`): each project page has "Last sessions" with the resume command; Today's project rows flag uncommitted work from the newest session.
