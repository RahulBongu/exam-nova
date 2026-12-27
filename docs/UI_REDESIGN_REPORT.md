# ExamNova UI Redesign Report

## 1. Direction selected

**Registrar's Ledger** (pinned in `PRODUCT.md` and `DESIGN.md`) was retained and
elevated across every application surface, while the separate cinematic 3D
landing page keeps its distinct obsidian/emerald visual world.

Rationale: ExamNova is a daily-use Operate surface for college examination
coordinators and students. Ruled hairlines, tabular numerals, one forest accent
(`#0e5a49`), a deep ink-green navigation rail (`#14241f`), self-hosted Archivo,
and Phosphor icons give the office register a distinct, calm identity without
sacrificing density or scanability. The cinematic Three.js landing remains a
marketing surface and was not forced into admin or exam-taking screens.

No external runtime CDN or paid service is required: fonts, Three.js, and all
CSS are served from `frontend/public/`.

## 2. Installed design skills and Stitch MCP tools actually used

### Skills discovered and used
- **`impeccable`** (`C:\Users\rahul\.agents\skills\impeccable`): ran `context`,
  `font-fetch` (Archivo, Barlow Condensed, JetBrains Mono), `shot`, and `detect`;
  read `reference/craft-floor.md` and `reference/operate.md`. `detect --json`
  was run before and after implementation.
- **`design-taste-frontend`**: read in full; explicitly excludes Operate
  dashboards, so its marketing-page rules were not applied to app screens.
- Other relevant skills present in the environment: `redesign-existing-projects`,
  `high-end-visual-design`, `minimalist-ui`, `emil-design-eng`,
  `web-design-guidelines`, `animate`, `review-animations`, `stitch-design-taste`,
  `vercel-react-best-practices`. The full discovered catalog is in Phase 0 notes.

### Google Stitch MCP tools used
Discovered 18 Stitch tools via the MCP registry; used:
- `create_project`, `generate_screen_from_text`, `get_screen`, `download_file`,
  `list_projects`, `list_screens`.

Stitch projects:
- `1696280792701742759` — "ExamNova — The Examination Machine" (3D landing,
  generated earlier and refined here).
- `226044461151955689` — "ExamNova — Registrar's Ledger App Screens", with six
  generated design references:
  1. Administrator Dashboard
  2. Administrator Exams (list + create/edit)
  3. Student Examination Dashboard
  4. Active Timed Examination (Student)
  5. Seating Allocation & Attendance
  6. Login & Temporary Password Change

A live-monitoring / alert-review Stitch screen was not requested because the
current backend has no live-monitoring or alert API; no fake live status was
added. Stitch HTML was used as a design reference only, then translated into
real React components and CSS tokens.

Internal design audit and checklist: `.impeccable/stitch/design-notes.md`.

## 3. Screens and journeys audited

All 19 frontend page modules were audited (subagent read-only audit plus direct
inspection), covering:

- **Shell/auth:** landing, login + OTP reset steps, forced password change,
  grouped sidebar, top bar, session-error banner, loading/empty/error states.
- **Admin (`SUPER_ADMIN` / `ADMIN`):** Dashboard, Students, Add Student, Exams,
  Rooms, Registrations, Seating Assignments, QR Codes, QR Verification,
  Attendance, Online Examination, Online Results, Performance Analytics,
  Admin Management.
- **Student (`STUDENT`):** My Examinations, active Online Examination
  (readiness → question workspace → result), My Results, My Profile.

Real browser journeys exercised with Playwright against the running FastAPI +
MySQL backend (temporary `qa_*` fixtures, removed afterwards):

- Forced temporary-password change → admin dashboard.
- Admin: every nav item; exam create/edit/delete; student create, search,
  password reset, delete; seating generation; QR generation + ZIP download;
  attendance manual marking + CSV download; analytics filter application;
  online results publish/unpublish.
- Student: registration list → start online exam → answer save, mark for
  review, palette navigation, final submission confirmation → result view →
  published results check → profile.
- Landing: WebGL enabled, WebGL blocked (static fallback), reduced-motion.

Screenshots saved in `.impeccable/review/qa/` (66 checks, 0 failed steps):
`01-login-1440.png`, `02-forced-password-change-1440.png`,
`03-dashboard-{1440x900,1280x800,768x1024,390x844}.png`,
`04-admin-*-1440.png`, `05-admin-*-390.png`,
`06-add-student-credentials-1440.png`, `07-seating-generated-1440.png`,
`08-qr-cards-1440.png`, `09-analytics-applied-1440.png`,
`10-student-exams-1440.png`, `11-student-exams-390.png`,
`12-active-exam-1440.png`, `13-active-exam-390.png`,
`14-active-exam-result-1440.png`, `15-student-results-1440.png`,
`16-student-profile-1440.png`, `17-landing-webgl-1440.png`,
`18-landing-webgl-390.png`, `19-landing-fallback-1440.png`,
`20-landing-reduced-motion-1440.png`.

## 4. Design system and components

- `frontend/src/index.css` — Registrar's Ledger tokens (color, spacing scale,
  control heights, radii, focus ring, reduced motion, themed selection/caret/
  scrollbars) and self-hosted Archivo `@font-face`.
- `frontend/src/components/ui.css` (new) — single source of truth for shared
  primitives: `.sheet-toolbar`, `.search-input`, `.filter-select`,
  `.field-row`, `.inline-alert--*`, `.status-badge--*`, `.empty-ledger`,
  `.skeleton-*`, `.credential-sheet`, `.dialog-*`, `.legend-list`,
  `.seat-state`, `.exam-topbar`, `.exam-timer`, `.save-indicator`,
  `.question-options`, `.option-card`, `.palette-grid`, `.distribution-*`,
  `.qr-card-*`, `.session-banner`.
- `frontend/src/components/common.jsx` — `StatCard`, `DataTable` (caption,
  loading skeleton, composite keys, `scope="col"`), `InlineAlert`,
  `StatusBadge`, `EmptyState`, `SkeletonRows`, `ConfirmDialog` (focus trap,
  Escape, focus return), `CredentialSheet` (copy button).
- `frontend/src/components/PasswordField.jsx` (new) — accessible show/hide
  password control shared by `Login.jsx` and `PasswordChangePage.jsx`.
- `frontend/src/components/icons.jsx` — single Phosphor icon family, consistent
  regular weight, no emoji glyphs.
- `frontend/src/lib/utils.js` — removed `alert()` calls from QR exports in
  favour of thrown errors caught as inline alerts; fixed print stylesheet
  (Archivo palette, responsive grid, reliable print trigger).
- `frontend/src/App.jsx` — session-check error banner, dynamic year, cleaner
  loading skeletons and error/retry states.

## 5. Key screen-level improvements

- **Dashboard:** ruled 4-cell register summary, examinations ledger with
  numbered hairline rows and mode badges, numbered workflow sheet.
- **Active student exam (`StudentOnlineExamPage`):** dedicated focused surface
  — stable top bar with title, tabular countdown, saved/saving/connection-lost
  indicator and submit action; single-question sheet with semantic
  `<fieldset>/<legend>` and 46px+ option targets; numbered question palette
  with Current/Answered/Marked/Unanswered states plus text legend; mobile
  palette drawer; final submission dialog with answered/marked counts.
- **Admin CRUD pages (Exams, Students, Add Student, Rooms, Registrations,
  Admin Management):** search/filter toolbars, field rows, `ConfirmDialog`
  instead of `window.confirm`, `CredentialSheet` with copy button, `InlineAlert`
  feedback, zero inline hardcoded colors.
- **Attendance:** consistent filter application to table and CSV/PDF exports,
  distribution bar with explicit counts, forest-green PDF header, text+icon
  status badges, corrected action buttons.
- **Analytics:** removed all duplicated inline styles; null percentages show
  `—`; pass/fail bar accompanied by explicit counts and percentages;
  full DataTable panels with retry on error.
- **Online Results:** shared buttons, publication confirmation dialog, honest
  export errors, forest-green PDF header, responsive DataTable.
- **QR Codes / QR Verification:** explicit start/stop camera control instead of
  auto-starting, camera-permission error state, text labels on cards,
  accessible manual token field, safe export handling.
- **Seating:** legend and seat cells now use text + symbols, not color alone.
- **Login / Forced password change:** focus moves to the new heading on step
  changes, password reveal controls, password strength hint, 3D showcase link.
- **Landing (`frontend/public/landing.html`, `landing.css`):** fully self-hosted
  (Three.js r125 + Barlow Condensed/Archivo/JetBrains Mono), new static CSS
  geometry fallback when WebGL is unavailable, `THREE` guard, top-bar "Sign in"
  link, favicon, reduced-motion support, mobile horizontal-overflow fix.

## 6. Honest scope decisions and unavoidable blockers fixed

- **Admin "Online Examination" page** previously offered a "Select Registered
  Student" control and called `/attempts/start`, `/attempts/{id}`,
  `/attempts/{id}/answers/{qid}`, `/attempts/{id}/submit` — all of which require
  `require_role("STUDENT")`. An admin session could never start another
  student's attempt. Without changing the API contract, that page was converted
  into an honest administrative overview (schedule + eligible students from
  real admin-accessible data) with clear guidance to use the Student Portal and
  Online Results.
- **`database/schema.sql`** omitted `exam_attempts.total_marks`, which backend
  analytics and results queries require; added the column to the schema and
  applied the additive `ALTER TABLE` to the local dev DB.
- **`backend/requirements.txt`** listed `qrcode` without a PNG image backend,
  causing `/qr/generate` to fail with `ImportError: PyPNG library not installed`
  and later `PyPNGImage.save() got an unexpected keyword argument 'format'`.
  Changed to `qrcode[pil]` (Pillow) and installed it in `.venv`; QR PNG
  generation and ZIP download now pass end-to-end.
- **Exams edit form** used `String(start_time).slice(0, 5)`, but the API returns
  seconds-from-midnight floats (e.g. `36000.0`), producing invalid time inputs
  and blocking edits. Fixed by using `formatTime()`.
- **Student timer** parse helper assumed `"HH:MM:SS"` strings; updated to read
  numeric seconds-of-day returned by the API.
- **`StudentResultsPage`** had a hardcoded initial exam ID `"3"`; replaced with
  a select populated from `getMyRegistrations()`.
- **Student portal navigation** continues to use the shared dark ink-green
  sidebar rather than a separate student tab bar; grouping and active states
  are consistent with admin navigation.

No backend API paths, request/response formats, role names, authentication
protocol, or deployment config were changed.

## 7. Verification commands and actual results

| Command | Result |
|---|---|
| `npm run lint` (in `frontend`) | Pass, 0 errors/warnings |
| `npm run build` (in `frontend`) | Pass (`✓ built in 3.81s`) |
| `impeccable detect --json frontend/src` | `[]` (zero findings) |
| `impeccable detect --json frontend/public/landing.html` | 1 intentional warning (kinetic capability marquee, pauses on hover and disabled under reduced motion) + 1 advisory (repeating ruled-paper lines in the no-WebGL fallback) |
| Playwright browser QA script (66 steps, 4 viewports) | 66/66 steps passed, 0 failed; 2 expected network errors from the deliberately blocked Three.js fallback test |
| Horizontal overflow checks at 1440×900, 1280×800, 768×1024, 390×844 | All passed for dashboard, key admin screens, student exams, active exam, and landing |

Backend/DB were left running locally at `http://127.0.0.1:8000` and frontend at
`http://localhost:5173` (landing at `/landing.html`). Temporary `qa_*` users,
student, exams and attempts were removed; DB contains only the original `admin`
account and Room A with 30 seats.

## 8. Remaining limitations / not verified

- **Camera QR scanning** was not exercised with a physical camera in headless
  Chrome; start/stop control, permission-error handling, image-file scanning
  and manual token verification are implemented, and QR generation + ZIP
  download were verified end-to-end.
- **Print dialogs** (QR card printing) were not visually verified because
  headless Chromium does not display native print previews; the generated print
  HTML and download handlers were reviewed and CSV/ZIP/PDF downloads were
  exercised.
- **Email OTP password reset** requires `MAIL_*` / `SMTP_*` credentials in
  `backend/.env`; not configured in this local environment and therefore not
  exercised end-to-end (UI steps were implemented and reviewed).
- **WCAG 2.2 AA** was targeted (contrast, labels, focus, landmarks, reduced
  motion, non-color status encoding) but no formal automated accessibility
  certification tool was run.
- **`impeccable` setup warning**: no design hook manifest (`.codex/hooks.json`)
  is installed, so edits are not auto-reviewed as they land.

## 9. Commands to run / verify locally

```powershell
# Backend
cd C:\examnova\backend
& .venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000

# Frontend
cd C:\examnova\frontend
npm run dev

# Checks
npm run lint
npm run build
& C:\Users\rahul\.agents\skills\impeccable\scripts\impeccable.cmd detect --json C:\examnova\frontend\src
```
