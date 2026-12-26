# Product: ExamNova

ExamNova is an examination management system used by college examination
coordinators and their students. It runs two complete flows in one product:

- **Offline examinations:** student roster, exam schedule, rooms and seats,
  registrations, automatic seat allocation, per-student QR hall cards, QR
  and manual attendance marking with corrections.
- **Online examinations:** question banks, timed browser-based MCQ attempts
  with saved answers and 15-second auto-submission, admin-controlled result
  publication, and performance analytics.

## Audience and use scene

Admins work at a desk on a laptop or desktop for long stretches, moving
between registers, tables, and quick operational actions. Students check
examinations, sit timed papers, and view published results. Clarity,
scanability, and trust outrank decoration.

## Product truth and constraints

- React 19 + Vite frontend; FastAPI + MySQL backend. The API contract and
  all existing endpoints stay unchanged.
- Deployment target: Vercel frontend + Render backend + hosted MySQL.
- Roles: `SUPER_ADMIN`, `ADMIN`, `STUDENT`. Temporary passwords force a
  change on first login.
- Browser-based QR scanning and PDF/ZIP exports are real features and must
  keep working.
- Accessibility: WCAG AA contrast, keyboard focus, reduced-motion support.

## Visual commitment (pinned by the user)

"Registrar's Ledger (Recommended)" — light paper-white canvas, deep ink-green
sidebar, forest-green accent, hairline rules and tabular numerals. Feels like
a precise modern examination office register, not a generic dashboard.

## Surface modes

- Admin dashboard, all CRUD pages, student portal, login and forced password
  change: **Operate**.
