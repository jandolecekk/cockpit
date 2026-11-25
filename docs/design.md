# Cockpit visual design — "Night chart"

The cockpit is a morning instrument: the user opens it once a day to see where he is and what needs him.
The visual language borrows from aeronautical charts and flight-deck displays, not from SaaS dashboards:
chart paper, navy ink, one magenta route line.

## Palette

| Name | Light | Dark | Role |
|---|---|---|---|
| Chart paper | `#EDF0EB` | `#0C1422` | page background (cool grey-green by day, deep navy by night) |
| Sheet | `#FAFBF8` | `#121C2E` | panels |
| Navy ink | `#14223A` | `#E7ECF3` | text |
| Slate | `#435064` / `#5A6679` | `#ADB8CA` / `#8C98AE` | secondary / tertiary text (≥ 4.5:1 on every surface) |
| Route magenta | `#AD1D68` | `#F27AB6` | the only accent |
| Hairline | `#D3DAD1` | `#24314A` | borders, rules |

Semantic colours (ok / warn / danger) stay separate from the accent. Project colours are computed in
OKLCH with fixed lightness and chroma per theme, so every project dot reads at the same weight
(no more invisible yellows).

## Type

- **Instrument Sans** (variable, `wdth` 75–100): everything. Reading text at normal width;
  page titles and section headings at condensed width (`wdth` 78), semibold. One family, two voices.
- **B612 Mono** (designed by Airbus for cockpit displays): clock times only — the day strip ruler,
  calendar times, timeline time column. Nowhere else.
- Sentence case everywhere. No all-caps eyebrows, no icons in section headings.

## Layout

```
┌──────────┬───────────────────────────────────────────────┐
│ ◉ cockpit│ Středa 25. listopadu                          │
│          │ Dobré odpoledne, the user        4 čekám  0 nových │
│ ▍Dnes    │ ┌───────────────────────────────────────────┐ │
│  Tasky   │ │ 08   10   12   14 │  16   18              │ │  ← day strip: events on a
│  Projekty│ │          [website]│ [Team sync][AI]       │ │    time ruler, magenta "now"
│  Lidé    │ └───────────────────┴───────────────────────┘ │    needle
│  Graf    │ Ranní brief (prose, ≤ 72ch)                   │
│  Timeline│ ┌ tasks ───────────────┐ ┌ calendar ──────┐   │
│          │ └──────────────────────┘ └ waiting ───────┘   │
└──────────┴───────────────────────────────────────────────┘
```

- Left-aligned throughout. Sidebar has no card for the active item: a 2px magenta tick and heavier ink.
- Phone: the sidebar becomes a fixed bottom tab bar (six items, icon over label).
- Radius by hierarchy: panels 10px, rows and inputs 6px, labels 4px. Hairline borders, no shadows
  except floating layers (drawer, palette).

## Principles

1. **Magenta means "now / needs you".** The now-needle, new tasks from Claude, the active page, focus rings,
   the primary action. Nothing decorative is magenta; topics and links are ink.
2. **Paper and ink.** Hairlines and spacing carry structure; no drop shadows, gradients or hover lifts.
3. **One memorable element**: the day strip on Today. Everything else stays quiet and dense.
4. **Motion only answers an action** (drawer, palette, checkbox). All of it respects `prefers-reduced-motion`.

## Review against generic defaults

- First idea was amber phosphor on near-black (a flight-deck cliché, and the "dark + one bright accent"
  default) → replaced by chart navy + magenta, taken from VFR sectional charts.
- First idea used B612 Mono for all metadata (the "mono for small labels" tell) → limited to clock times,
  where an instrument face is meaningful.
- The old Today opened with four big-number stat tiles (the default hero) → replaced by the day strip;
  counts moved into one line next to the greeting.
- Removed the all-caps icon headers on every card and the identical shadowed cards.
