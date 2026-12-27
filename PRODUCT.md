# Product: ExamNova

ExamNova is an examination management system used by college examination
coordinators and their students. It runs two complete flows in one product:

- **Offline examinations:** student roster, exam schedule, rooms and seats,
  registrations, automatic seat allocation per offline exam, per-student QR hall
  cards, QR and manual attendance marking with corrections, and live hall seat
  maps.
- **Online examinations:** question banks, timed browser-based MCQ attempts
  gated to in-progress attempts within the exam window, server-authoritative
  countdowns (`Asia/Kolkata` schedule vs UTC DB clock), optimistic per-question
  save queue with retry and `sessionStorage` resilience, review before submit,
  admin-controlled result publication, and performance analytics.

## Audience and use scene

Coordinators run exam offices from laptops/desktops and scan hall tickets from
phones at the door. Students check registered papers, sit timed exams on
desktop or phone, and view published results. Instant feedback, scanability,
and trust outrank decoration.

## Product truth and constraints

- React 19 + Vite frontend; FastAPI + MySQL backend. API changes only add
  fields/endpoints or tighten permissions.
- Deployment target: Vercel frontend + Render backend + hosted MySQL.
- Roles: `SUPER_ADMIN`, `ADMIN`, `STUDENT`. Temporary passwords force a
  change on first login.
- Browser-based QR scanning and PDF/ZIP exports (with lazy-loaded `JSZip`) are
  real features and must keep working.
- Accessibility: WCAG AA contrast in both light and dark themes, full keyboard
  navigation (including keyboard-only exam completion), reduced-motion support.

## Visual direction

**The Living Hall — Variant A (Calm Editorial, Acid Green):** cool paper canvas
(`#F5F6F2`), white ruled sheets (`#FFFFFF`), ink-green text (`#16221E`), deep
night-hall sidebar and dark-mode surfaces (`#14241F`), and vivid acid green
(`#A3FF12` paired strictly with `#14241F` ink text; `#2E5C00` on light paper
links) with Barlow Condensed and Archivo tabular numerals. See `DESIGN.md`.

## Surface modes

- Staff workspace, student portal, login, forced password change, QR scanner,
  and exam mode: **Operate**.
- Public 3D landing showcase (`/landing.html`): **Persuade** (matching the
  Living Hall palette and typography, with progressive Three.js loading).
