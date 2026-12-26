# ExamNova Design System — Registrar's Ledger

Visual world: the examination office's printed register translated into
software. Ruled hairlines, tabular numerals, generous margins, one accent.
Mode: **Operate** (scanability, consistency, native affordances).

## Palette

| Token | Value | Role |
|---|---|---|
| `--canvas` | `#f5f6f2` | Cool paper workspace ground |
| `--sheet` | `#ffffff` | Sheets, tables, forms |
| `--sheet-alt` | `#f9faf7` | Row hover, quiet fills |
| `--rule` | `#dce1da` | Hairline dividers |
| `--rule-strong` | `#c3ccc1` | Input and control borders |
| `--ink` | `#16221e` | Headings and primary copy |
| `--ink-2` | `#34443d` | Body copy |
| `--muted` | `#55665e` | Secondary copy, labels |
| `--faint` | `#66766e` | Hints and placeholders (4.7:1 on white) |
| `--sidebar` | `#14241f` | Deep ink-green navigation rail |
| `--accent` | `#0e5a49` | Forest green: primary actions, current selection, state |
| `--accent-hover` | `#0a4639` | Primary hover |
| `--accent-soft` | `#e6f0ec` | Active tint, success, assigned seats |
| `--accent-line` | `#b8d5ca` | Tinted borders |
| `--warning-text` | `#8a4b08` | Offline mode, warnings |
| `--danger-text` | `#a32620` | Errors and destructive actions |

One accent per page. Semantic warning/danger colors appear only for state.

## Typography

Self-hosted variable **Archivo** (`frontend/public/fonts/archivo-latin*.woff2`),
`font-display: swap`, weights 100–900. No external font requests.

- Fixed rem scale; headings 650 weight, tracking `-0.025em` to `-0.035em`.
- `font-variant-numeric: tabular-nums` globally for counts, dates, seat and
  register numbers.
- One family carries headings, labels, buttons, body and data.

## Shape and depth

One radius scale: `6px` controls and badges, `8px` inner surfaces, `10px`
sheets. 1px borders define structure; elevation is a soft, offset shadow
`0 1px 2px rgba(22,34,30,.04), 0 8px 24px rgba(22,34,30,.03)`. No colored
halos, no gradient text, no decorative pills.

## Components

- **Sidebar rail:** grouped navigation (Register, Hall & Attendance,
  Online & Insights, Administration) with hairline separators; active item
  gets a filled tint and brighter icon. Collapses to a horizontal scroll
  strip under 760px.
- **Top bar:** 68px, uppercase path + page title on the left, identity and
  logout on the right.
- **Register strip:** 4-column ruled summary with large tabular numerals,
  separated by vertical hairlines (not icon cards). `StatCard` elsewhere
  follows the same ruled-grid pattern.
- **Ledger sheets:** `.ledger-sheet` + `.sheet-header`; examinations as
  numbered hairline rows; workflow as a numbered task list.
- **Tables:** uppercase 11px headers, horizontal hairlines only, hover tint,
  horizontally scrollable on narrow screens.
- **Buttons:** primary forest green, secondary white with strong rule, danger
  outlined. All have hover, active press, focus ring and disabled states.
- **Forms:** label above input, helper/error text in place, accent focus ring.
- **Password fields:** show/hide control using Phosphor `Eye`/`EyeSlash`.

## Icons

`@phosphor-icons/react`, weight `regular`, one family (`src/components/icons.jsx`).
No emoji glyphs or hand-drawn SVG paths in the interface.

## Motion

150–200ms transitions for state and hover only; 100ms active press. No
page-load choreography. `prefers-reduced-motion` reduces all durations.

## Browser surfaces

Selection, caret, focus rings and thin scrollbars are themed from the palette.
Printed QR hall-card sheets use Archivo and the same ink/rule colors.

## 3D kinetic landing site

A separate cinematic 3D landing experience lives at `frontend/public/landing.html`
(served at `/landing.html` and linked from the sign-in screen). Designed with
Google Stitch in project `1696280792701742759` ("ExamNova — The Examination
Machine") and made fully self-hosted:

- Real Three.js WebGL scene (`public/vendor/three.min.js`): suspended ruled
  answer sheets, a 3D exam-hall seat grid and a glowing countdown orbit, with
  mouse parallax and scroll-linked camera drift.
- Palette: obsidian `#0c0f0e`, paper `#e1e3e1`, luminous emerald `#3ddc97`.
- Type: self-hosted Barlow Condensed (display), Archivo (body), JetBrains Mono
  (indices and timers); no external CDN dependencies.
- Distinct scroll sections: kinetic capability band, 3D perspective seat map,
  15-second auto-submission countdown stage, and closing CTA to `/`.
- Reduced-motion freezes camera and animations; all content is visible without JS.
- Styles in `public/landing.css` (self-hosted utility/motion layer).

## Verification

- `npm run lint` and `npm run build` pass.
- `impeccable detect --json frontend/src` returns zero findings.
- Login and dashboard captured at 1440x900 and 390x844 and reviewed.
