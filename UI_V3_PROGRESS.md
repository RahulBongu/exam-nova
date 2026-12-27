# ExamNova UI v3 — Progress

Branch: `ui-v3` (branched from `ui-v2` `6b8a5ba` to retain React Router, TanStack Query, exam save queue, command palette, live hall map, and all 7 bug fixes). Never push to `main`.

## References
- [dash.png](docs/references/dash.png) (converted from `C:\Users\rahul\Downloads\dash.avif`) — loaded and inspected.
- `https://dribbble.com/shots/27887662-B2B-Website-SaaS-CRM-Platform` — loaded cleanly in browser; saved to `docs/references/dribbble-27887662-main.png` & `-brand.png`.
- `https://dribbble.com/shots/27321340-Retail-E-commerce-Admin-Panel-Web-Design` — loaded cleanly in browser; saved to `docs/references/dribbble-27321340-main.png` & `-brand.png`.
- Notes written to [docs/references/NOTES.md](docs/references/NOTES.md).

## Phase 1 — Demo data (DONE)
- [x] Added `backend/seed_demo.py` (refuses non-local DB hosts, marks every row with demo markers, supports `--clear`, deterministic `Random(42)`).
- [x] Verified non-local guard rejects `remote.example.com` (exit code 1).
- [x] Seeded local DB: 120 demo students, 6 demo rooms (158 seats), 12 demo exams (past/today/upcoming, online & offline), 1,240 registrations, 594 seating rows, 498 QR credentials, 508 attendance rows, 48 questions, 409 attempts (including live `IN_PROGRESS`), 3,205 answers.

## Phase 2 — Design system & gate (DONE)
- [x] Created Stitch project `projects/2456890879961668363` & deep-navy design system `assets/7989241901006514059`
- [x] Generated Today base screen + 3 variants saved in `docs/ui/v3/stitch/`
- [x] **GATE PASSED**: user chose **Variant 3 — Executive Telemetry Strip**, replacing purple/violet/magenta with **coral `#FF6B6B` + emerald `#34D399`** alongside cyan `#51CBFD` and amber `#FEE47B`
- [x] Updated Stitch design system to no-purple palette and generated final screens saved in `docs/ui/v3/stitch/`: `today-final`, `students`, `analytics`, `landing`, `exam`
- [x] Installed `@fontsource-variable/manrope`, `recharts`, `motion`
- [x] Rewrote `DESIGN.md` and `PRODUCT.md`

## Phase 3 — Build (IN PROGRESS)
- [ ] Add admin-only `GET /dashboard/insights` + tests
- [ ] Switch CSS tokens to deep-navy default + matching light theme, self-host Manrope, add Motion helpers
- [ ] Rebuild Today (Variant 3 + Recharts lazy-loaded), Students (avatars/pills/bulk/detail drawer), Analytics (auto-load latest exam + Recharts charts + top/at-risk), Exam (deep navy, calm, no charts/glow), Sign in & Landing (real screenshot + polish), Attendance/all screens copy fixes

## Phase 4 — Motion (PENDING)
## Phase 5 — Verify (PENDING)
