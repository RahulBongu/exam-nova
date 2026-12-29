# ExamNova — Design System (`v4` Approved: B-Mix Glassmorphism, `F4 + C1`)

Supersedes earlier v2/v3 visual directions. Approved explicitly after the Stage 1 HTML sample gates (`docs/ui/samples/`).

## Direction & Signature Element
- **Base layout:** Pastel sunrise glassmorphism — daylight mesh backdrop (teal, lime, sky blue, soft sunrise; **zero purple or violet**) behind frosted translucent cards, a floating thin left icon rail, and grouped top navigation pills.
- **Signature hall grid:** Circular seats with **no tick marks** inside the seating grid.
  - **Present / Answered:** mono neon `#C6F432` fill + `2px solid #0F1315` ring (`14.58:1` contrast).
  - **Assigned:** pale blue `#DCEBFF` fill + `1.5px solid #2F6BFF` border + inner white gap ring.
  - **Empty:** `1.5px dashed #47525C` outline on translucent white glass.
  - Exam question map reuses circular tiles with an `M` corner badge only when a student marks a question for review.
- **Active exam exception:** Distraction-free exam mode (`/student/exams/:examId`) uses calm, matte opaque surfaces (`#F5F6F3` / `#FFFFFF` light, `#0E1616` / `#141F20` dark) with **no glass blur, no backdrop mesh, no navigation, no charts, and no decoration**.

## Colour Tokens (`frontend/src/styles/tokens.css`)
- **Primary ink (`C1 Jet Charcoal`):** `#0F1315` · secondary `#21292E` · muted `#3B454D`.
- **Frosted surfaces (light):** `--canvas #D7E3E4`, `--sheet rgba(255, 255, 255, 0.48)`, `--sheet-strong rgba(255, 255, 255, 0.68)`, `--glass-border rgba(255, 255, 255, 0.86)`, `--blur-glass blur(24px) saturate(180%)`.
- **Pastel KPI glass tints:** lime `rgba(217, 249, 75, 0.40)`, orange `rgba(255, 206, 130, 0.45)`, blue `rgba(168, 208, 255, 0.45)`.
- **Accents:** mono neon `#C6F432` (always paired with `#0F1315` dark ink — never white text on lime/neon), striped lime `#9BE36A` + teal `#14433D` (weekly attendance bars), blue `#2F6BFF`, orange `#F2762E`.
- **Dark mode (`[data-theme="dark"]`):** obsidian-teal frosted surfaces (`#0B1414` canvas, `rgba(18, 29, 30, 0.62)` cards) keeping neon `#C6F432` with `#0F1315` dark text.
- **Banned:** purple, violet, white text on lime/neon.

## Typography (`F4`, self-hosted under `frontend/public/fonts/`)
- **Display, KPIs, headings & circular seats:** `Space Grotesk` (variable 300–700). User-confirmed exception recorded in `.impeccable/config.json`.
- **Body, tables, controls:** `DM Sans` (variable 100–900) with `tabular-nums`.
- **Exam timer:** `Barlow Condensed` (600/700) for calm high-legibility countdown numerals.
- **Sentence case** everywhere (`Super admin`, `Online`, `Offline`, `records`, `entries`).

## Charts (Today view)
- **Weekly attendance:** diagonal-striped rounded SVG bars (`#9BE36A` lime stripes; peak exam day highlighted in `#14433D` teal stripes + pill callout). Hover/focus reveals exact counts.
- **Attendance gauge:** diagonal hatched cumulative check-in curve over IST time buckets with `#C6F432` latest-rate pill and QR/manual/remaining summary.
- Every figure comes directly from `GET /dashboard/insights`. No invented numbers, no fake percentage deltas; empty states render cleanly when tables are empty.

## Navigation Shell
- **Desktop:** thin floating left icon rail + frosted top pill nav (`Today`; `People`: Students, Registrations, Admins; `Exams`: Exams, Online papers, Rooms; `Halls`: Hall map, QR cards, Scan QR, Attendance; `Insights`: Results, Analytics) + snug group sub-nav pill strip.
- **Phones (`<= 960px`):** floating frosted bottom pill bar (5 groups) + compact menu drawer for search, theme toggle, and sign-out.

## Motion
- `150–240 ms` cubic-bezier transitions (`transform` and `opacity` only), one-shot chart draw animation on load, sliding drawers, subtle arrival pulse when live attendance flips a seat to present.
- Only the `Live · Asia/Kolkata` indicator dot loops continuously.
- Honours `prefers-reduced-motion: reduce`.
