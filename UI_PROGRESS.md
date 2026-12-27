# ExamNova UI v2 — progress

Branch: `ui-v2` (never pushed to `main`; committed after every phase).

## Design skills read
- `impeccable` (`SKILL.md`, `reference/craft-floor.md`, `reference/operate.md`)
- `stitch-design-taste`, `redesign-existing-projects`, `minimalist-ui`, `emil-design-eng`

## Stitch project
- Project: `projects/14595737279115597826` ("ExamNova — The Living Hall")
- Design system: `assets/12441120833131815398` ("The Living Hall — Acid Green")
- Direction locked at gate: **Variant A (Calm Editorial) + acid green (`#A3FF12` with `#14241F` ink text, `#2C5A00` links on light paper)**
- HTML + PNG references saved in `docs/ui/stitch/`

## Completed phases
- [x] **Phase 0** (`11e4e12`): 42 baseline screenshots in `docs/ui/before/`, `tests/test_phase0.py`, all 7 bugs fixed and tested.
- [x] **Phase 1** (`c43d04b`): Stitch Today + 3 variants, gate passed, remaining 8 Stitch screens generated, `DESIGN.md` and `PRODUCT.md` rewritten.
- [x] **Phase 2** (`b4349a7`): `GET /dashboard/summary`, React Router, TanStack Query, light/dark CSS tokens, `App.css` split into 7 modules under `src/styles/`, shared UI library under `src/components/ui/`, lazy `JSZip`, SPA fallback in `vercel.json`, offline & 3s slow-server banners.
- [x] **Phases 3–4** (`e8d6211`): collapsible night-hall sidebar, phone bottom bar + More drawer, `Ctrl/Cmd+K` palette, merged Add Student drawer, Sign in motif + `/health` wake-up, Today Variant A, Hall interactive map + 5s live pulse, full-screen Exam mode (keys A–D/arrows/M, `sessionStorage` marks & unsent queue with exponential backoff, 10/5/1 min warnings, Review before submit, score reveal), QR scanner success/failure sheets, Analytics flat acid-green bar chart, lazy Three.js landing page.
- [x] **Phase 5**: `tests/verify_phase5.py` passed (`docs/ui/after/` screenshots, 360px zero overflow, keyboard-only exam completion + review + retry + score reveal, AA contrast 9/9 light Today, 9/9 dark Today, 7/7 light Hall, 2/2 light Exam), initial JS `135.53 kB` gzipped (`JSZip` split out at `28.48 kB` gzipped), 4 visual defects fixed from before/after review and re-verified.

## Unverified items (explicitly noted)
- Lighthouse CLI (`--no-install`) was not installed locally, so Lighthouse Perf/A11y scores, INP, and CLS were not measured by Lighthouse.
- Real camera hardware QR scanning.
- Real mobile phone hardware testing (viewport/touch tested via headless Chrome).
- Hosted production Render cold starts and hosted MySQL (TiDB Cloud) latency; tested against local MySQL + local uvicorn/Vite.
