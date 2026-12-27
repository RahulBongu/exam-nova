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

## Phase 1 — design direction (AT GATE)
- [x] Created Stitch project + design system from "The Living Hall" tokens
- [x] Generated staff "Today" base screen (`97c55fcbb7dc422ea389bcd1ca1c16a4`) + 3 layout/density variants saved in `docs/ui/stitch/`:
  - Variant A — Calm Editorial (`66711288751c420db8e970dfa3784f02`)
  - Variant B — Split Operations Desk (`52ee35ae14a148678771d0656d3eb63c`)
  - Variant C — Dense Control Ledger (`ff8ec9e498b7469eac0f610031e6ac8e`)
- [ ] **GATE**: waiting for user choice (Variant A, B, or C)
- [ ] Generate remaining screens (Students, Hall, Exam, Review before submit, Results & analytics, Sign in, Phone 390px QR scanner + exam), save HTML/screenshots to `docs/ui/stitch/`
- [ ] Rewrite `DESIGN.md` and `PRODUCT.md`, commit Phase 1

## Later phases (after gate)
- Phase 2: foundation (React Router, TanStack Query, light/dark CSS tokens, split `App.css`, shared UI primitives, lazy JSZip)
- Phase 3: screens (all staff/student states, exam mode, landing rework)
- Phase 4: motion and feel
- Phase 5: prove it (bundle, perf, Lighthouse, contrast, before/after critique)
