# Smart ExamGuard — Implementation & Verification Progress

Tracks every requirement from the execution contract across Phases 0–9.
Status legend: `[ ]` pending · `[~]` in progress · `[x]` implemented & verified · `[!]` optional / requires human hardware (see `HANDOFF.md`).

## Phase 0 — Inspect & Baseline
- [x] Inspect workspace (`C:\exams` empty, initialized local Git repo)
- [x] Locate and extract requirements from `C:\Users\rahul\Downloads\exams.html` and inspect `exams_files.zip`
- [x] Verify runtime tools (`git 2.55.0`, CPython `3.12.14` selected in `.venv`, 210 GB free disk)
- [x] Record initial design/platform decisions in `DECISIONS.md`
- [x] Pin 47 dependencies in `requirements.txt` and verify `.venv` install

## Phase 1 — App Factory, Database, Auth, Roles & Shared UI
- [x] App factory (`app/__init__.py`), config, extensions (SQLAlchemy, Migrate, Login, CSRF, SocketIO threading)
- [x] SQLite DB outside static (`instance/examguard.db`) + Alembic initial migration (`86b29be7e7cd`)
- [x] Auth blueprint: login/logout, password change, forced first-login password change, login history, rate limit (5 fails -> immediate 429 lockout), NO public signup
- [x] RBAC + resource-ownership guards (`admin`, `teacher`/invigilator, `student`), 403/404 isolation
- [x] Audit log service and foundation table
- [x] Health & readiness routes (`/health`, `/health/ready`, `/health/vision`)
- [x] Base Jinja templates, light/dark calm CSS design system, public landing/overview/privacy/login/error pages (zero external CDNs, Impeccable contrast check resolved)
- [x] `run.py` with `--https` local self-signed cert support
- [x] `.env.example`, `.gitignore`, dev-only seed guardrails
- [x] Phase 1 tests pass (`tests/test_auth_and_rbac.py`)

## Phase 2 — Admin & Academic Management
- [x] Admin dashboard with real DB counts, health, workload, recent audits
- [x] Teachers CRUD, invigilator-only scope flag, deactivate
- [x] Students CRUD + CSV bulk import with row validation & duplicate/error report
- [x] Departments, classes, subjects, enrollments, teacher & invigilator assignments
- [x] Search, filter, pagination on academic/user/audit tables
- [x] Audit log viewer & admin settings/retention page
- [x] RBAC & cross-class isolation tests pass

## Phase 3 — Question Bank, Exams, Attempts, Grading & Results
- [x] Question bank (single MCQ, multi-select, true/false, short answer, long answer, marks, negative marking, topics, explanations, CSV import/export, search/filter/pagination)
- [x] Exam configuration & lifecycle (draft, scheduled, published, active, completed, cancelled; password, pools, accommodations)
- [x] Immutable versioned snapshots & deterministic question/option shuffling using stable option UUIDs
- [x] Student exam-taking UI: focus mode, server-authoritative timer, idempotent autosave, mark-for-review, palette, reconnect/resume
- [x] DB uniqueness constraint (1 attempt per student per exam) + transaction-safe submission & server timeout auto-submit
- [x] Zero answer-key leakage in student HTML/JSON responses (verified in pytest & Playwright E2E)
- [x] Auto-grading (objective) + manual grading (short/long) with bounds check & `GradeAudit`
- [x] Result publication & student visibility gate
- [x] Phase 3 tests pass (`tests/test_exam_engine.py`)

## Phase 4 — Online Events, Live Monitor & Incident Workflow
- [x] Single threshold/cooldown config module (`app/services/monitoring_rules.py`, 30s cooldown, neutral wording)
- [x] Server-validated, rate-limited browser event ingestion (visibility/blur, fullscreen exit, copy/paste/right-click, camera/mic stop, heartbeat timeout, concurrent login conflict)
- [x] Authorized Flask-SocketIO (`threading`) rooms via explicit `register_socket_handlers()` & transient in-memory live snapshot cache (5s interval / 30s TTL)
- [x] Private event JPEG evidence storage (`instance/evidence/`) with UUID names, magic-byte validation, SHA-256, auth-checked route, audit logging
- [x] Live teacher monitoring dark-slate console (high WCAG contrast classes `.monitor-muted` / `.monitor-strong` / `.monitor-btn`)
- [x] Incident lifecycle (`needs_review`, `under_review`, `false_positive`, `escalated`, `resolved`, `closed`) with validated transitions, notes, student appeals, immutable events
- [x] Socket.IO auth & room isolation tests pass (`tests/test_monitoring_and_socketio.py`)

## Phase 5 — Webcam, Local Models & Pre-Exam Verification
- [x] Asset bootstrap script (`scripts/bootstrap_assets.py`) + SHA-256 manifest (`app/static/models/manifest.json`) — 5/5 Apache-2.0 MediaPipe JS/WASM + `face_landmarker.task` + `efficientdet_lite0.tflite` downloaded & validated locally
- [x] Local browser MediaPipe integration (`app/static/js/vision_client.js`) with honest `unavailable` fallback
- [!] Optional YuNet/SFace ID comparison models not bundled by default (routes cleanly to manual invigilator check; see `HANDOFF.md`)
- [x] Pre-exam notice/consent screen, device/camera/mic/fullscreen checks, accommodation exemption
- [x] Transient local Web Audio RMS sound-level detector (zero audio retained)
- [!] Real human lighting / multi-person accuracy validation pending human operator (`HANDOFF.md`)

## Phase 6 — Offline Halls, Seating, Paper Sets, Trace Codes & Collusion
- [x] Halls, rows, cols, capacity, invigilators, camera sources CRUD
- [x] Seating editor with polygon zone JSON & printable seating chart/attendance PDF
- [x] 2x2 four-set generator (`set_index = 2 * (r % 2) + (c % 2)` -> A/B/C/D) verified on 8 grid sizes including odd & 1xN edges
- [x] Per-seat printable exam PDFs via ReportLab (unique trace code, QR code, repeated faint watermark, NO answer key)
- [x] Teacher/admin-only audited trace-code lookup page
- [x] Paper exam CSV answer import with row validation
- [x] Conservative collusion report (stable option IDs, >=4 shared wrong & >=75% of both-wrong, documented denominator, teacher-only, "needs review")
- [x] Phase 6 unit & integration tests pass (`tests/test_offline_halls_and_papers.py`)

## Phase 7 — Offline Hall Video Analysis & QR Attendance
- [x] Modular camera/video adapter (webcam index, RTSP URL, local video file inside `instance/video_fixtures/` with traversal block)
- [x] Bounded CPU-friendly worker (~2 fps default, concurrency cap, reconnect/cleanup, in-memory frame buffer)
- [x] Pure detection rule functions (phone in zone, empty >10s, extra person, 3 head turns/60s, reach >2s) verified with synthetic pytest suite
- [!] Physical CCTV / real hall footage & optional detector plug-in pending human operator (`HANDOFF.md`)
- [x] OpenCV QR attendance decoding + signed exam-scoped tokens (expiry, replay, duplicate, tamper rejection) + manual fallback + entry/exit log

## Phase 8 — Dashboards, Exports, Notifications, Support, TOTP & Retention
- [x] DB-backed Admin, Teacher, Student dashboards & scoped analytics
- [x] CSV, Excel (`openpyxl`), and PDF (`ReportLab`) exports with formula-injection neutralization, RBAC & audit
- [x] Announcements & in-app notifications (read/unread)
- [x] Student support tickets & replies with strict ownership isolation
- [x] Guardian/college notice database outbox (`queued_not_sent`, sends nothing externally)
- [x] Optional TOTP 2FA (`pyotp`) setup, QR, verification, disable flow
- [x] Evidence retention CLI (`scripts/run_retention.py`, 30-day default, excludes open/escalated/holds, deletion log)
- [x] Phase 8 tests pass (`tests/test_ops_and_exports.py`)

## Phase 9 — Hardening, Verification & Documentation
- [x] Static secret scan: PASS (zero private keys or cloud API keys)
- [x] `pytest` suite (excluding Playwright): 20/20 passed
- [x] Playwright Chromium fake-camera E2E journey: 1/1 passed
- [x] Fresh Alembic migration + dev-only demo seed (`1 admin, 2 teachers, 6 students, 15-Q exam, hall/seating, sample incidents, 1 qualifying collusion pair`)
- [x] Complete docs: `README.md`, `PROGRESS.md`, `DECISIONS.md`, `HANDOFF.md`, `THIRD_PARTY_NOTICES.md`, `docs/{ARCHITECTURE,DATABASE,SECURITY_AND_PRIVACY,AI_EVALUATION,TESTING,OPERATIONS}.md`
- [x] Final smoke checks (collusion pair on seeded DB, retention dry run, prod guard, self-signed HTTPS cert) & local Git commit
