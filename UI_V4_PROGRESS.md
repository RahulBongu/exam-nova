# ExamNova v4 — Design Samples First Progress

Stage: **Stage 2 — Building approved design on branch `ui-v4`**.

## Approved choice (exact user selections)
- Direction mix: **B (Pastel sunrise base)** + **A bar graph** (striped teal/lime weekly attendance) + **C attendance gauge** (hatched exam-day comparison band) + **circular mono neon (`#C6F432`) hall seat grid with no tick marks**.
- Surface treatment: **Glassmorphism** (daylight frosted glass over teal/lime/sky-blue/sunrise mesh backdrop, zero purple/violet; solid/matte surface reserved for active exam mode).
- Font & ink colour: **`f4 + c1`** — **Space Grotesk** (headings, display numerals, KPIs, seat numbers) + **DM Sans** (body, tables, UI labels) with **Jet Charcoal (`C1`)** ink (`#0F1315` primary · `#21292E` secondary · `#3B454D` muted).
- Navigation grouping: Top pill nav + floating thin icon rail on desktop (`Today`; `People`: Students, Registrations, Admins; `Exams`: Exams, Online papers, Rooms; `Halls`: Hall map, QR cards, Scan QR, Attendance; `Insights`: Results, Analytics). Bottom bar on phones.

## Reference images inspected
- `C:\Users\rahul\Downloads\22.webp` → **Sample A: Fresh lime** (`#F3F6F5`/`#FFFFFF`, lime `#9BE36A` + teal `#14433D`, diagonal-striped hero card with notched corner arrow button, striped bars, segmented arc gauge).
- `C:\Users\rahul\Downloads\23.avif` (converted to `docs/references/23.png`) → **Sample B: Pastel sunrise** (`#ECEEF1`/`#FFFFFF`, yellow-lime `#D9F94B`, orange `#F2762E`, blue `#2F6BFF`, black top pills + thin icon rail, pastel-tinted KPI cards `#EEFBB0`/`#FFEFC4`/`#DCEBFF` with tick sparklines, stacked thin bars).
- `C:\Users\rahul\Downloads\21.png` → **Sample C: Mono neon** (`#E7E7E4`/`#F8F8F6`, neon `#C6F432`, black active pill + circular icon rail, `28px` radius, very large light numerals, pill bars with hatched peak and hatched trend band, round seats).

## Current app screens & navigation noted
From `frontend/src/App.jsx`:
- Admin (13 routes): Today (`/`), Students (`/students`), Exams (`/exams`), Rooms (`/rooms`), Registrations (`/registrations`), Hall map (`/seating`), QR hall cards (`/qr-codes`), Scan QR (`/qr-verification`), Attendance (`/attendance`), Online papers (`/online-exams`), Results (`/online-results`), Analytics (`/analytics`), Admins (`/admins`, SUPER_ADMIN).
- Student (4 routes): My exams (`/student/exams`), Active exam (`/student/exams/:examId`, full-screen), My results (`/student/results`), Profile (`/student/profile`).
- Stage 2 top-nav grouping planned: Today; People (Students, Registrations, Admins); Exams (Exams, Online papers, Rooms); Halls (Hall map, QR cards, Scan QR, Attendance); Insights (Results, Analytics).

## Stage 1 deliverables
- `docs/ui/samples/a.html`, `b.html`, `c.html` — initial three options
- `docs/ui/samples/b-mix-regular.html` — B base + A bar graph + C attendance gauge + circular mono neon (`#C6F432`) seat grid without tick marks (opaque cards)
- `docs/ui/samples/b-mix-glass.html` — identical B-Mix with daylight frosted glassmorphism over teal/lime/blue/sunrise mesh backdrop (zero purple/violet)
- `docs/ui/samples/type-sheet.html` — side-by-side glassmorphic specimen sheet comparing 5 real loaded webfonts (`F1–F5`) and 6 ink colours (`C1–C6`)
- `docs/ui/samples/glass-f1.html` .. `glass-f5.html` — full B-Mix Glassmorphism previews using local `.woff2` files in `docs/ui/samples/fonts/`
- `docs/ui/samples/index.html` — interactive switcher with live **Mix font** + **Ink** dropdown overrides (Desktop / Phone)
- Verified real fonts loaded in Chromium (`document.fonts.ready`), zero horizontal overflow at `1440px` and `360px`, and WCAG contrast ratios vs light frosted `#DCE6E5` (`C1`: `14.67:1`, `C2`: `8.29:1`, `C3`: `9.44:1`, `C4`: `9.24:1`, `C5`: `8.65:1`, `C6`: `10.62:1`; all muted secondary text `>= 5.52:1`).
- Screenshots verified in `docs/ui/samples/`: `b-mix-regular-*` and `b-mix-glass-*` (`today`, `low`, `students` at `1440×900`; `today`, `hall`, `students` at `390×844`) plus `switcher-mix-1440x900.png`.
- Automated checks passed: zero horizontal overflow at `1440px`, `390px`, and `360px`; zero SVG text clipping; zero purple/violet.
- Fix made after visual inspection: moved `.backdrop` to `z-index: 0` with `background: transparent` on `body` and `z-index: 1` on `.frame` in `b-mix-glass.html` so the mesh backdrop and bokeh render visibly behind the frosted glass cards.
- Non-colour seat states (no tick marks): Present = `#C6F432` mono neon fill + `2px solid #111315` ring; Assigned = pale blue fill + blue border + white inner ring; Empty = dashed outline.
