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

## Kept from the first pass

- The day strip on Today (meetings on a time ruler, elapsed time hatched, now-needle — now blue).
- Project colours from a fixed OKLCH hue set (`chartColor` in `lib/ui-format.ts`).
- One focus-visible style, reduced motion respected, larger touch targets on coarse pointers.
