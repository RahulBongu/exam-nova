# ExamNova UI v3 — Reference Notes

Saved references:
- [dash.png](dash.png) — converted from `C:\Users\rahul\Downloads\dash.avif` (1280×960). Primary reference for colour depth, dark layered surfaces, and chart richness.
- [dribbble-27887662-main.png](dribbble-27887662-main.png), [dribbble-27887662-brand.png](dribbble-27887662-brand.png) — B2B SaaS CRM platform (loaded cleanly via browser). Guide for landing page, sign-in, and bento card polish.
- [dribbble-27321340-main.png](dribbble-27321340-main.png), [dribbble-27321340-brand.png](dribbble-27321340-brand.png) — Retail E-commerce Admin Panel (loaded cleanly via browser). Guide for tables, filters, mini-charts inside KPI tiles, tooltips, and detail panels.

## What to borrow (never copying logos, artwork, or whole layouts)

### Layout & spacing
- **Collapsible sidebar** (`dash.png`): full width with active filled pill, icon-only collapsed mode (~68px) with a thin right-edge active indicator.
- **Top bar** (`dash.png` + `27321340`): calm search field, notification bell with unread indicator dot, profile avatar with chevron dropdown, optional period filter + primary action button aligned right.
- **Multi-row bento grid** (`dash.png` + `27321340`): ~14–16px gutters, varying card spans (wide primary chart paired with compact stacked tiles), dense but calm rhythm with generous internal padding (20–24px).
- **Stacked action tiles** (`27887662`): concise big figure + muted count subtext paired with a crisp right-aligned action pill for "Needs attention" / live queue items.

### Typography
- **Manrope** (self-hosted, tabular numerals) for all UI, headings, KPI numbers, tables, and chart labels. Clear weight separation between bold KPI figures (`28–36px`), semi-bold card titles (`15–16px`), and quiet muted subtitles (`12–13px`).
- **Barlow Condensed** reserved specifically for the exam countdown timer.
- Sentence case everywhere; no all-caps mode badges or entry counts.

### Surfaces & colour hierarchy (deep navy wins from prompt + `dash.png` depth)
- Three clear dark surface steps: page `#021340` → card `#091C51` → raised/sidebar/nested tile `#142366` (with matching crisp light theme derived from cool off-white/slate-indigo surfaces).
- Cards: `14px` radius, `1px solid rgba(255, 255, 255, 0.08)` border, soft offset shadow.
- Gradients strictly limited to:
  1. Vertical fade beneath chart area curves.
  2. Active navigation pill highlight.
- Multi-series data palette: cyan `#51CBFD` (primary + present seats, always paired with `#021340` navy ink on cyan fills), magenta `#F541FF` (second series / fail / returns), amber `#FEE47B` (highlights / peak marker / warning), violet `#B56EFF` (fourth series).

### Charts & data visualisation
- **Stat tiles with embedded mini-charts** (`dash.png` + `27321340`): 4 compact nested tiles pairing colored icon strokes or sparkline/mini-bar/area curves with big tabular counts.
- **14-day area chart** (`dash.png`): dual series (attendance in cyan, online attempts in magenta) with soft vertical gradient fill beneath lines and dashed amber vertical peak/today marker.
- **Pass/fail bars by subject** (`dash.png` + `27321340`): stacked or grouped rounded vertical bars (cyan pass, magenta fail) plus slim horizontal fill bars with color-matched percentage pill badges and crisp dark floating tooltip on hover.
- **Readiness arc / ring gauges** (`dash.png`): thick rounded stroke arcs showing seats assigned, QR cards issued, and results published.
- **Dot/tile matrix** (`27887662` → ExamNova signature seat grid): restyled with deep navy unassigned outlines and glowing cyan `#51CBFD` present seats.

### Motion
- Fast route crossfades (220 ms), subtle `2px` card hover lift (`transform`), one-shot chart line draw & figure count-up (< 700 ms), spring drawers, layout-matched skeletons. Only the live status dot pulses continuously; full `prefers-reduced-motion` support.
