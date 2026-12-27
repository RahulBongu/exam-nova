# ExamNova Design System — The Living Hall (Acid Green)

Visual world: **The Living Hall**, Variant A (**Calm Editorial**). The seat grid
of an exam hall is the one memorable element across the product — the live
attendance map for staff, the question map for students, and the motif on
sign-in. Everything around it stays quiet, flat, and ruled.
Mode: **Operate** (scanability, consistency, speed, trust).

## Palette

### Light theme (default workspace)

| Token | Value | Role |
|---|---|---|
| `--canvas` | `#F5F6F2` | Cool paper workspace ground |
| `--sheet` | `#FFFFFF` | Sheets, tables, forms, drawers |
| `--sheet-alt` | `#EFF1EB` | Quiet hover and secondary surface |
| `--rule` | `#DCE1DA` | Hairline dividers |
| `--rule-strong` | `#BFC8BD` | Control borders, dashed empty seats |
| `--ink` | `#16221E` | Headings, primary text, dark outlines, text on acid fills |
| `--ink-2` | `#2D3D37` | Body copy |
| `--muted` | `#50615A` | Secondary copy, labels (≥ 5.9:1 on paper/sheet) |
| `--faint` | `#5F6F68` | Hints and placeholders (≥ 4.7:1 on white) |
| `--sidebar` | `#14241F` | Deep night-hall navigation rail |
| `--sidebar-2` | `#1C312A` | Sidebar hover surface |
| `--sidebar-rule` | `rgba(245, 246, 242, 0.12)` | Hairline dividers inside night hall |
| `--sidebar-text` | `#C7D3CC` | Sidebar navigation copy (≥ 8.5:1 on night hall) |
| `--sidebar-strong` | `#F5F6F2` | Active/brand text on night hall |
| `--accent` | `#A3FF12` | Vivid acid green: primary fills, present seats, selected answers, active indicators |
| `--accent-hover` | `#8FE00A` | Primary acid hover |
| `--accent-ink` | `#14241F` | Text/icons on acid green (> 12:1 contrast) |
| `--accent-soft` | `#EDFBD4` | Subtle acid wash for assigned/hover states |
| `--accent-line` | `#6DA800` | Crisp border accent |
| `--accent-text` | `#2E5C00` | Links and inline green text on light paper (≥ 6.8:1 on paper/sheet) |
| `--live` | `#A3FF12` | Live pulse indicator (used on dark surfaces only) |
| `--warning-text` | `#7A4204` | Warnings, marked questions (≥ 6.5:1 on warning-bg) |
| `--warning-bg` | `#FDF4E6` | Warning background |
| `--warning-border` | `#DFC191` | Warning outline |
| `--danger-text` | `#9A201A` | Errors and destructive actions (≥ 6.4:1 on white) |
| `--danger-bg` | `#FDF0EE` | Error background |
| `--danger-border` | `#E8BBB5` | Error outline |

### Dark theme (`[data-theme="dark"]`)

| Token | Value | Role |
|---|---|---|
| `--canvas` | `#0E1A16` | Deep night-hall ground |
| `--sheet` | `#14241F` | Night-hall sheets, tables, drawers |
| `--sheet-alt` | `#1B2F28` | Row hover, muted tiles |
| `--rule` | `#273E36` | Hairlines on dark |
| `--rule-strong` | `#3A574C` | Control borders on dark |
| `--ink` | `#F5F6F2` | Primary text |
| `--ink-2` | `#D7E0DA` | Body copy |
| `--muted` | `#A5B5AE` | Secondary copy (≥ 6.5:1 on night hall) |
| `--faint` | `#8C9E96` | Placeholders (≥ 4.6:1 on night hall) |
| `--accent` | `#A3FF12` | Acid green fill / live highlight |
| `--accent-ink` | `#14241F` | Text on acid green (> 12:1) |
| `--accent-text` | `#A3FF12` | Links and inline accent text on dark (> 12:1) |

Critical rule: **never place white text on `#A3FF12` acid green.** Always pair
`--accent` fills with `--accent-ink` (`#14241F`).

## Typography

Self-hosted variable **Archivo** and **Barlow Condensed**
(`frontend/public/fonts/`), `font-display: swap`. Zero external font requests.

- **Barlow Condensed** (600, 700): timers, large KPI counts, hall tallies,
  seat numbers, page headlines, and sign-in display line.
- **Archivo** (400–700, `font-variant-numeric: tabular-nums`): body copy,
  controls, navigation, labels, tables, and metadata.
- **Sentence case everywhere.** No all-caps labels or table headers.
- No numbered `01/02` markers on items that are not a true sequence.
- No meta strings joined with middle dots; use spacing or table columns.

## Layout & Architecture

- **Variant A (Calm Editorial):** On Today and Hall, the Living Hall seat grid
  commands the left two-thirds of the canvas; countdown, attention list, online
  attempts, or selected-student details stack cleanly in a quiet hairline-ruled
  right column.
- **Sidebar:** Collapsible night-hall rail grouped by task (Overview, People &
  Schedule, Halls & Attendance, Online & Results, Administration). On phones
  (< 768px), collapses to a bottom bar with four primary items plus "More".
- **Command palette:** `Ctrl/Cmd+K` searches pages, students, and exams.
- **Exam mode:** Full-screen distraction-free layout with no sidebar, no bottom
  bar, and no logout control; keyboard shortcuts `A–D`, `←`/`→`, `M`;
  review-before-submit screen with jump links.
- **Forms & secondary creation:** Slide-over drawers (e.g. Add/Edit student
  merged into Students) instead of separate pages or unnecessary modals.

## Shape, Depth & Surface Rules

- Radius scale: `4px` seats/badges, `6px` controls, `8px` sheets/drawers.
- Structure comes from `1px` hairline rules (`--rule`), not identical rounded
  card boxes.
- No gradients, no glassmorphism, no decorative icons beside headings or stats.
- Minimal subtle shadows only on floating overlays (drawer, dialog, toast,
  command palette).

## Motion & Feel

- Press feedback within 100 ms (`transform: scale(0.98)`).
- State changes: 120–200 ms. Drawers and route View Transitions: 200–280 ms.
- Animate `transform` and `opacity` only.
- Signature moments only (no blanket entrance animation on every card):
  1. Live seat check-in transitions to acid green with a single soft pulse
     (polling every 5 s on Today/Hall).
  2. Score reveal on the student result screen.
  3. Calm submission confirmation state.
- Full `prefers-reduced-motion` support.
- Skeletons matching layout appear only after a 150 ms delay.
- Requests taking > 3 s display a "Server is waking up" status. Sign-in calls
  `/health` on open to warm the backend.

## Icons

`@phosphor-icons/react` (regular weight), single family via
`src/components/icons.jsx`. No emoji glyphs or decorative icons.

## Landing Page

Self-hosted `frontend/public/landing.html` aligned with The Living Hall palette
(`#14241F`, `#F5F6F2`, `#A3FF12`) and typography (Barlow Condensed + Archivo).
Three.js loads after first paint, pauses when off-screen, and falls back to a
static illustration on low-end / reduced-motion devices.

## Stitch Reference

Project `14595737279115597826` ("ExamNova — The Living Hall"), saved in
`docs/ui/stitch/` (base Today + variants A/B/C, Students, Hall, Exam, Review
before submit, Results & analytics, Sign in, Phone QR scanner, Phone exam).
Rebuilt from scratch in React + CSS custom properties (no pasted HTML, no
Tailwind CDN).
