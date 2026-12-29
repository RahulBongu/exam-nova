# ExamNova — Product Guide (`v4`)

ExamNova is a college examination office web application (React 19 + Vite frontend, FastAPI + MySQL backend) supporting offline hall operations and timed online examinations from one register.

## Approved Direction (`v4`, branch `ui-v4`)
- **Visual identity:** B-Mix Daylight Frosted Glassmorphism (`F4` Space Grotesk + DM Sans, `C1` Jet Charcoal ink, mono neon `#C6F432`, circular seat grid with no tick marks). See [DESIGN.md](DESIGN.md).
- **Stage 1 samples preserved:** [docs/ui/samples/](docs/ui/samples/index.html) (original A/B/C, B-Mix Regular vs Glassmorphism, and `F1–F5` / `C1–C6` font & ink specimen sheet).

## Core Modules & Navigation
- **Today (`/`):** 3 pastel glass KPI cards with barcode tick sparklines (`Present today`, `Pass rate`, `Seats assigned`), A-style striped `Weekly attendance` chart, C-style hatched `Attendance gauge`, live circular mono neon hall seat grid (5s polling), `Next exams`, and real `Needs your attention` counts powered by `GET /dashboard/insights` and `GET /dashboard/summary`.
- **People:** `Students` (merged Add/Edit drawer, search, filter chips, initials avatars, password reset), `Registrations`, and `Admins` (`Super admin` only).
- **Exams:** `Exams` (sentence-case `Online` / `Offline` badges, schedule management), `Online papers` (question bank & publishing), and `Rooms`.
- **Halls:** `Hall map` (interactive multi-exam circular seat grid, manual attendance mark/correction, room progress), `QR cards` (lazy JSZip archive download), `Scan QR` (camera verification with large success/failure banners), and `Attendance` (exam-wise bars, CSV & PDF export).
- **Insights:** `Results` (controlled publishing, PDF export) and `Analytics` (auto-loads latest exam on arrival, mark distribution bars, candidate breakdown & student history).
- **Student portal:** `My exams`, `My results`, `Profile`, and distraction-free full-screen **Exam mode** (calm solid/matte surface, server-enforced `server_now` / `ends_at` countdown, optimistic save queue with exponential backoff + `sessionStorage` backup, keys `A–D` / `←` / `→` / `M`, 10/5/1 min warnings, Review before submit, score reveal).
- **Auth & Landing:** Frosted glass Sign-in + email OTP password reset (`Login.jsx`), and standalone showcase landing page (`/landing.html`) with lazy Three.js circular disc hall scene and reduced-motion static fallback.

## Data & Safety Guarantees
- **Timezone:** MySQL sessions pinned to UTC (`+00:00`) with explicit `Asia/Kolkata` (`+05:30`) exam-window comparisons.
- **Demo seeding:** `backend/seed_demo.py` refuses to run unless the database host is `localhost` / `127.0.0.1` / `::1`, tags every demo row, and supports `--clear`.
- **API integrity:** `GET /dashboard/insights` is additive, admin-only, returns real DB aggregates only, and emits `null` deltas when no earlier baseline exists.
- **Performance & quality:** Initial JS under `170 kB` gzipped (`jszip`, `jspdf`, `html5-qrcode` lazy-loaded), `Ctrl/Cmd+K` command palette, React Router URL persistence, TanStack Query per-section caching, AA+/AAA contrast in light & dark themes, and zero horizontal overflow at `360px`.
