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

## Phase 2 — Design system & gate (AT GATE)
- [x] Created Stitch project `projects/2456890879961668363` & deep-navy design system `assets/7989241901006514059` (`#021340` / `#091C51` / `#142366` / `#51CBFD` / `#F541FF` / `#FEE47B` / `#B56EFF`, Manrope + Barlow Condensed timer)
- [x] Generated Today base screen (`54f040ba38d043388626d63de99e0a24`) + 3 variants saved in `docs/ui/v3/stitch/`:
  - Variant 1 — Balanced Bento (`5f0ac43fb2924923a73d5b969b2a262a`)
  - Variant 2 — Hall-Led Split (`56fb61929bdf4aa68f3a04ffdff754fd`)
  - Variant 3 — Executive Telemetry Strip (`81014ff083754964b3d5299649321378`)
- [ ] **GATE**: waiting for user choice (1, 2, or 3)
- [ ] Generate remaining screens -> `docs/ui/v3/stitch/`
- [ ] Rewrite `DESIGN.md` and `PRODUCT.md`

## Phase 3 — Build (PENDING)
- [ ] Add admin-only `GET /dashboard/insights` + tests
- [ ] Self-host Manrope + install Recharts & Motion
- [ ] Rebuild Today, Students, Analytics, Landing, Sign in, Exam, and remaining screens; fix all-caps badges & "Data Structures0.0% present" spacing

## Phase 4 — Motion (PENDING)
## Phase 5 — Verify (PENDING)
