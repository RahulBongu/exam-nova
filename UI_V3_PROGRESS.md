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

## Phase 2 — Design system & gate (IN PROGRESS)
- [ ] Create new Stitch project & deep-navy design system (`#021340` / `#091C51` / `#142366` / `#51CBFD` / `#F541FF` / `#FEE47B` / `#B56EFF`, Manrope + Barlow Condensed timer)
- [ ] Generate Today screen + 3 variants
- [ ] **GATE**: present all 3 variants and wait for user pick
- [ ] Generate remaining screens -> `docs/ui/v3/stitch/`
- [ ] Rewrite `DESIGN.md` and `PRODUCT.md`

## Phase 3 — Build (PENDING)
- [ ] Add admin-only `GET /dashboard/insights` + tests
- [ ] Self-host Manrope + install Recharts & Motion
- [ ] Rebuild Today, Students, Analytics, Landing, Sign in, Exam, and remaining screens; fix all-caps badges & "Data Structures0.0% present" spacing

## Phase 4 — Motion (PENDING)
## Phase 5 — Verify (PENDING)
