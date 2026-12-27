# ExamNova Design System — v3 Deep Navy Analytics (Variant 3)

Visual direction: **Executive Telemetry Strip (Variant 3)** with a **no-purple**
multi-series data palette on layered deep-navy surfaces. Replaces the earlier
acid-green/Registrar palettes. Mode: **Operate** (dashboard, registers, halls,
exam mode) and **Persuade** (landing showcase & sign-in).

## Palette

### Deep Navy (default theme)

| Token | Value | Role |
|---|---|---|
| `--canvas` | `#021340` | Page ground |
| `--sheet` | `#091C51` | Primary cards, tables, panels |
| `--raised` | `#142366` | Sidebar rail, nested tiles, raised controls, tooltips |
| `--rule` | `rgba(255, 255, 255, 0.08)` | 1px card border and hairline dividers |
| `--rule-strong` | `rgba(255, 255, 255, 0.18)` | Inputs, empty seat outlines |
| `--ink` | `#F4F7FF` | Headings and primary copy |
| `--ink-2` | `#DCE4F8` | Body copy |
| `--muted` | `#A2B3DB` | Secondary copy, axis labels (≥ 6.5:1 on card) |
| `--faint` | `#8497C4` | Hints and placeholders (≥ 4.8:1 on card) |
| `--cyan` | `#51CBFD` | Primary accent, present seats, pass series, attendance series |
| `--cyan-ink` | `#021340` | Text/icons on cyan fills (≥ 9.8:1) |
| `--coral` | `#FF6B6B` | Second series: online attempts, fail bars, at-risk, errors |
| `--amber` | `#FEE47B` | Highlights, peak marker, QR ring, warnings, pending badges |
| `--emerald` | `#34D399` | Fourth series: scheduled exams, results ring, success accents |

Strictly **no purple, violet, or magenta** anywhere. Always use `#021340` navy
text on `--cyan` (`#51CBFD`) fills.

### Light theme (`[data-theme="light"]`)

Derived cleanly for daylight readability with WCAG AA contrast:
- `--canvas`: `#EEF2FA`, `--sheet`: `#FFFFFF`, `--raised`: `#E3E9F6`
- `--ink`: `#08163A`, `--ink-2`: `#1E2F5C`, `--muted`: `#475882`, `--faint`: `#5E6F99`
- `--cyan`: `#51CBFD` (`#021340` text), `--cyan-text`: `#035E8C` (≥ 6.2:1 on white)
- `--coral-text`: `#B42323`, `--amber-text`: `#7A5600`, `--emerald-text`: `#046C4E`

## Surfaces & Gradients

- Cards: `14px` border radius (`--radius-lg`), `1px solid rgba(255, 255, 255, 0.08)`,
  soft ambient shadow (`0 10px 30px rgba(1, 8, 28, 0.35)`).
- Gradients allowed **only** beneath chart area lines and on the active sidebar
  navigation pill.

## Typography

- **Manrope** (self-hosted via `@fontsource-variable/manrope`) everywhere with
  `font-variant-numeric: tabular-nums`.
- **Barlow Condensed** (self-hosted in `frontend/public/fonts/`) reserved
  specifically for the exam countdown timer.
- Sentence case everywhere — no all-caps mode badges, entry counts, or table
  headers.

## Signature Element

- **The Living Hall seat grid** stays as ExamNova's signature component:
  present seats glow crisp cyan (`#51CBFD`) with `#021340` navy numerals;
  assigned seats use raised navy (`#142366`); empty seats use subtle dashed
  outlines. Also used as the calm question map in exam mode.

## Layout & Shell

- **Sidebar:** grouped collapsible rail (`#142366`) with active cyan pill and
  clean icon-only collapsed mode (~68px, default collapsed on Today desktop per
  Variant 3). Mobile (< 900px) uses a 5-slot bottom bar (4 primary + More).
- **Top bar:** command palette search trigger (`Ctrl/Cmd+K`), live status dot
  (the sole looping pulse), notification bell built from real "needs your
  attention" items, and profile menu showing `"Super admin"` / `"Admin"` /
  `"Student"` (never raw enum strings).
- **Today (Variant 3 Executive Telemetry Strip):**
  - Hero row: wide 14-day attendance (cyan) & attempts (coral) area chart with
    dashed amber peak marker, beside Next exam countdown + 3 readiness arc
    gauges (seats assigned, QR cards issued, results published).
  - Lower 4-column strip: 4 compact sparkline KPIs, Hall live seat grid,
    pass/fail bars by subject, and live activity stream.

## Charts & Motion

- **Recharts** (lazy-loaded!) with shared theme, custom dark tooltips, legends,
  and accessible text summaries (`aria-label` / `.sr-only` summaries).
- **Motion** (`motion/react`): route transitions 220 ms; card hover lift `2px`;
  chart lines draw and KPI figures count up once (< 700 ms); drawers spring in;
  layout-matched skeletons. Only the live status dot loops. Full
  `prefers-reduced-motion` support.

## References & Stitch

- References logged in `docs/references/NOTES.md`.
- Stitch project `2456890879961668363` (`docs/ui/v3/stitch/`: base Today +
  3 variants, final no-purple Today, Students, Analytics, Landing, Exam).
