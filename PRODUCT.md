# Product: ExamNova

ExamNova is a college examination office platform running both offline hall
operations and timed online examinations from one reliable system:

- **Offline examinations:** student roster, exam schedules, rooms and seats,
  registrations, per-exam seat allocation, QR hall cards (lazy `JSZip` export),
  QR and manual attendance marking with corrections, and live hall seat maps.
- **Online examinations:** MCQ question banks, attempt/window-gated questions,
  server-authoritative countdowns (`Asia/Kolkata` schedule vs UTC DB clock),
  optimistic per-question save queue with `sessionStorage` recovery and backoff
  retry, keyboard-only completion, review before submit, controlled result
  publication, and rich performance analytics.

## Audience & constraints

Coordinators run exam offices on laptops/desktops and scan hall tickets from
phones at the door. Students sit timed exams on desktop or mobile and view
published results.

- React 19 + Vite frontend (`@fontsource-variable/manrope`, Recharts, Motion,
  React Router, TanStack Query); FastAPI + MySQL backend.
- API changes are additive and preserve existing permission checks.
- Roles displayed in human-readable sentence case: `Super admin`, `Admin`,
  `Student`.
- Demo seeding (`backend/seed_demo.py`) refuses non-local database hosts and
  marks every demo row for safe `--clear`.
- Initial JavaScript bundle stays under `170 kB` gzipped; both dark (default
  deep navy) and light themes meet WCAG AA contrast.

## Visual commitment (v3)

**Deep Navy Analytics — Variant 3 (Executive Telemetry Strip, No Purple):**
page `#021340`, cards `#091C51`, sidebar/raised `#142366`, cyan `#51CBFD`
(navy ink on cyan fills), coral `#FF6B6B`, amber `#FEE47B`, emerald `#34D399`.
Manrope tabular numerals throughout; Barlow Condensed reserved for the exam
timer. See `DESIGN.md`.
