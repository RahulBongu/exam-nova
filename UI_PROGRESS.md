# ExamNova UI v2 — progress

Branch: `ui-v2` (never push to `main`; commit after each phase).
This master prompt overrides `DESIGN.md` and `PRODUCT.md` visual/motion rules,
including the pinned look and "no page-load choreography". Both will be rewritten
once the Phase 1 direction is chosen.

## Design skills discovered and read
- `impeccable` (`C:\Users\rahul\.gemini\config\skills\impeccable\SKILL.md`): read `SKILL.md`, `reference/craft-floor.md`, `reference/operate.md`.
- `stitch-design-taste`: read `SKILL.md`.
- `redesign-existing-projects`: read `SKILL.md`.
- `minimalist-ui`: read `SKILL.md`.
- `emil-design-eng`: read `SKILL.md`.
- Also installed: `design-taste-frontend`, `web-design-guidelines`, `animate`, `vercel-react-best-practices`, `vercel-react-view-transitions`, `high-end-visual-design`, `apple-design`, `industrial-brutalist-ui`, `gpt-taste`.

## Google Stitch MCP tools (exact names from registry)
`create_project`, `list_projects`, `get_project`, `update_project`,
`delete_project`, `list_screens`, `get_screen`, `generate_screen_from_text`,
`edit_screens`, `generate_variants`, `create_design_system`,
`update_design_system`, `list_design_systems`, `apply_design_system`,
`upload_design_md`, `create_design_system_from_design_md`, `download_file`,
`update_screen`.

Stitch project for Phase 1: `projects/14595737279115597826` ("ExamNova — The Living Hall")
Design system asset: `assets/12441120833131815398` ("The Living Hall")

## Phase 0 — safety net and bugs (DONE)
- [x] Run app; 42 screenshots of every screen at 1440x900 and 390x844 -> `docs/ui/before/`
- [x] Playwright + API test suite `tests/test_phase0.py` covering login, password reset UI, all 13 admin screens, student portal, and all 7 bugs
- [x] Bug 1: `GET /questions/student/exam/{id}` requires `IN_PROGRESS` attempt inside exam window (tested 403/409/200)
- [x] Bug 2: `server_now` + `ends_at` (ISO UTC Z) returned from `/attempts/start`, `GET /attempts/{id}`, and `PUT /attempts/{id}/answers/{qid}`; client counts down from server offset, never wraps to ~24h, auto-submits at zero (tested)
- [x] Bug 3: optimistic answer selection, per-question save queue with latest-wins, `savingCountByQuestion` map, `failedSaves` map so "Retry save" re-sends the actual failed choice (tested)
- [x] Bug 4: DB sessions pinned to UTC (`SET time_zone = '+00:00'`), college `Asia/Kolkata` (`INTERVAL 330 MINUTE`) applied explicitly in `exam_attempts.py`, `questions.py`, `auto_submission.py` (tested)
- [x] Bug 5: URL + History API sync for admin and student pages; refresh and browser Back keep current page (tested)
- [x] Bug 6: seating exam selector for all offline exams, not only the first (tested with second offline exam)
- [x] Bug 7: sign-in heading only moves focus on step transitions (`prevStepRef`), never on mount, with programmatic focus ring suppressed (tested)
- [x] Committed Phase 0 on `ui-v2`

## Phase 1 — design direction (DONE)
- [x] Created Stitch project + design system from "The Living Hall" tokens
- [x] Generated staff "Today" base screen (`97c55fcbb7dc422ea389bcd1ca1c16a4`) + 3 layout/density variants saved in `docs/ui/stitch/`:
  - Variant A — Calm Editorial (`66711288751c420db8e970dfa3784f02`)
  - Variant B — Split Operations Desk (`52ee35ae14a148678771d0656d3eb63c`)
  - Variant C — Dense Control Ledger (`ff8ec9e498b7469eac0f610031e6ac8e`)
- [x] **GATE PASSED**: user selected **Variant A (Calm Editorial) + neon/acid green (`#A3FF12` with `#14241F` dark ink text, `#2E5C00` links on paper)**
- [x] Updated Stitch design system to Acid Green and generated all remaining screens (HTML + PNG saved in `docs/ui/stitch/`):
  - `students` (`c2b22dfdac9b44cba4b1ddfbdaed5176`)
  - `hall` (`2b2f72baaaa440a682c5301a90c80af1`)
  - `exam` (`902a8f5e64a746729ad02666ef407e51`)
  - `review` (`57c5d0306cdc4cb0bbb64c25c11fbb0a`)
  - `results` (`442ff039b01548999709e2672705c38c`)
  - `signin` (`488e4cb5c5e742febc214bc1d36657e0`)
  - `mobile-qr` (`b22a4e331b56439386dc094cdd47df0f`)
  - `mobile-exam` (`52ace3d9c7f846ce9c28c878acb39b06`)
- [x] Rewrote `DESIGN.md` and `PRODUCT.md`
- [x] Committed Phase 1 on `ui-v2`

## Phase 2 — foundation (DONE)
- [x] Added read-only `GET /dashboard/summary` endpoint in `backend/main.py` (ADMIN-only)
- [x] React Router (`react-router-dom`) with real URLs, role-guarded routes, Permission Denied view, and 404 page
- [x] TanStack Query (`@tanstack/react-query`) with section-level error isolation, 5s polling for live hall attendance, and targeted invalidation
- [x] Light and dark CSS variable tokens (`src/styles/tokens.css`) + split the 1,397-line `App.css` into 7 focused files (`tokens.css`, `layout.css`, `primitives.css`, `hall.css`, `exam.css`, `dashboard.css`, `pages.css`)
- [x] Shared UI primitives in `src/components/ui/`: Button, Field, SelectField, DataTable, Drawer, ConfirmDialog, Toast, Tabs, DelayedSkeleton (150ms delay), EmptyState, CommandPalette (`Ctrl/Cmd+K`), SeatGrid, ThemeToggle
- [x] Lazy-loaded `JSZip` via dynamic `import("jszip")` in `src/lib/utils.js` (initial JS `132.10 kB` gzipped, under 170 kB budget)
- [x] SPA fallback rewrites in `frontend/vercel.json`
- [x] Global offline banner + 3s "Server is waking up" banner (`StatusBanners.jsx`)

## Phase 3 — screens & Phase 4 — motion and feel (DONE)
- [x] Collapsible night-hall sidebar, phone bottom bar (4 items + More drawer), `Ctrl/Cmd+K` command palette
- [x] Merged Add Student into Students right-hand Drawer (`?add=1` and `?q=` URL params)
- [x] Removed duplicate headings, all-caps labels, middle-dot meta strings, and sidebar-repeating dashboard list
- [x] Rebuilt Sign in (`#14241F` night hall, 6×8 acid-green seat grid motif, `/health` wake-up call on open)
- [x] Rebuilt Today (Variant A Calm Editorial: 2/3 Living Hall seat map polled every 5s with arrival pulse + quiet right rail with server countdown, Needs your attention, and live online attempts)
- [x] Rebuilt Hall / Seating (interactive top-down `SeatGrid`, attendance progress bar, selected candidate panel with mark present / toggle correction)
- [x] Rebuilt Exam mode (full screen with no sidebar/bottom bar/logout, keys A–D / Left / Right / M, `sessionStorage` marked flags + unsent answer queue with exponential backoff retry, warnings at 10/5/1 min, offline banner, Review before submit with jump links, calm confirmation + score reveal)
- [x] Rebuilt QR Scanner (night-hall viewfinder, giant acid-green success sheet and crimson failure sheet)
- [x] Rebuilt Analytics (ruled KPI strip, flat sharp acid-green bar chart, subject trend inline bar fills)
- [x] Rebuilt landing page (`landing.html`) aligned with The Living Hall palette/type; Three.js loads after first paint, pauses off-screen, falls back to static seat grid on weak/reduced-motion devices
- [x] Motion rules: 100ms press feedback, 120–280ms transform/opacity transitions, View Transitions on routes, signature arrival pulse + score reveal + calm confirmation, `prefers-reduced-motion`, 150ms delayed skeletons, hover/focus route prefetching

## Phase 5 — prove it (IN PROGRESS)
- [ ] Run Playwright E2E + bug suite against new UI
- [ ] Capture `docs/ui/after/` screenshots at 1440×900 and 390×844 (plus dark mode)
- [ ] Verify 360px no horizontal scroll, keyboard-only exam completion, AA contrast in light & dark themes
- [ ] Run Lighthouse / performance / bundle verification
- [ ] Compare before/after, fix biggest visual issues, final commit & report
