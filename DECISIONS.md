# Smart ExamGuard — Architectural & Implementation Decisions

Recorded autonomously under Section 0 of the Smart ExamGuard execution contract.

## D01: Python Runtime
- **Decision:** Use CPython `3.12.14` (`C:\Users\rahul\AppData\Roaming\uv\python\cpython-3.12.14-windows-x86_64-none\python.exe`) for `C:\exams\.venv`.
- **Rationale:** Python 3.11 is not installed on this Windows host (only 3.12.14 and 3.13.14 are present). Python 3.12 has stronger prebuilt wheel compatibility across OpenCV, MediaPipe, cryptography, and Playwright than 3.13.
- **Alternative rejected:** Installing Python 3.11 globally (unnecessary system modification) or using 3.13 (higher risk of missing binary wheels for CV packages).

## D02: Workspace & Reference Files
- **Decision:** Build exclusively inside `C:\exams` with local Git commits only (no remote push).
- **Reference inspection:** Located `C:\Users\rahul\Downloads\exams.html` (saved ChatGPT requirements/feature discussion) and `C:\Users\rahul\Downloads\exams_files.zip` (saved page static assets, not application source). Requirements were extracted; cached chat page scripts/images are not copied into the app.
- **Alternative rejected:** Reusing the deleted FastAPI/React/MySQL codebase or modifying the unrelated GitHub repo.

## D03: Core Stack
- **Decision:** Flask (application factory + blueprints), Flask-SocketIO (`async_mode="threading"`, no eventlet), Flask-SQLAlchemy, Flask-Migrate/Alembic, SQLite stored at `instance/examguard.db` (outside `app/static`), Flask-Login, Flask-WTF/WTForms (global CSRF protection including fetch/AJAX via `X-CSRFToken`), Jinja2 + semantic HTML + plain CSS + vanilla ES modules (no Node build step).
- **Rationale:** Matches Section 2 fixed local-first stack; SQLite is zero-prerequisite locally and ORM types avoid SQLite-only traps so PostgreSQL remains viable later.

## D04: Authentication, Roles & Public Signup
- **Decision:** Exactly three roles: `admin`, `teacher`, `student`. No public signup route exists. Teacher/Invigilator privileges are scoped per class/subject/exam/hall assignment via explicit association tables (`TeacherAssignment`, `InvigilatorAssignment`).
- **Session & Security:** Werkzeug password hashing (`scrypt`), forced password change on first login for dev-seeded accounts, configurable `SESSION_COOKIE_SECURE` (`False` on local HTTP, `True` under `--https`), `HttpOnly`, `SameSite=Lax`, login history table, in-memory + DB-backed failed login rate limiting, optional TOTP 2FA via `pyotp` with encrypted/protected secret storage and QR provisioning.
- **Error semantics:** `403` when an authenticated user lacks role/action permission; `404` when accessing another user's resource to limit resource enumeration (unless a specific API contract benefits from `403` — documented in route matrix).

## D05: Evidence & Private File Storage
- **Decision:** Store SQLite DB in `instance/`, evidence snapshots/clips in `instance/evidence/`, and local video fixtures/optional models outside `app/static/` (except public browser JS/WASM assets and browser model files explicitly served under `app/static/vendor/` and `app/static/models/` with a checksum/license manifest).
- **Rationale:** Raw evidence, DB files, and secrets must never be directly addressable via static file serving. Every evidence view/download goes through an auth-checked, audited Flask route using random UUID filenames and SHA-256 checksums.

## D06: Real-Time Monitoring & Camera Privacy
- **Decision:** Socket.IO rooms are scoped by role and exam/hall (`exam:<id>:monitors`, `hall:<id>:monitors`, `student:<id>:session`). Join handlers verify authenticated Flask-Login user and DB ownership before calling `join_room`.
- **Transient previews:** Low-res webcam frames (default every 5 s) are held strictly in bounded in-memory caches (`collections.OrderedDict` with TTL and max entries) and never written to disk. Only qualifying event snapshots (when camera monitoring is enabled, consent accepted, and capture succeeds) are persisted as JPEG in `instance/evidence/`.
- **Hard ethical rule:** No continuous webcam video or audio recording. Audio level monitoring (if enabled) uses Web Audio API transient RMS only and retains zero audio bytes. All AI/browser events use neutral wording (`needs review` / `suspicious event`) and never auto-penalize or alter marks.

## D07: Computer Vision & Licensing
- **Decision:** Prefer permissively licensed assets/models:
  - Browser: local MediaPipe Tasks Vision (`@mediapipe/tasks-vision`, Apache-2.0) JS/WASM + `face_landmarker.task` (Apache-2.0) and `efficientdet_lite0.tflite` (Apache-2.0) when download/verification succeeds.
  - Server: OpenCV (`opencv-python-headless`, Apache-2.0) for QR decoding, frame capture, and image validation; optional YuNet/SFace ONNX models (MIT/Apache-2.0 from OpenCV Zoo) when verified.
  - Offline hall detector: modular replaceable adapter supporting pure-Python/OpenCV baseline + optional OpenCV DNN / ONNX detector without silently pulling AGPL-3.0 Ultralytics weights. If a model binary is unavailable or fails integrity checks, the UI honestly reports `"model unavailable"` and continues operating with manual/browser-event workflows.
- **Alternative rejected:** Silently bundling Ultralytics YOLO (AGPL-3.0 obligations for closed-source distribution) or fabricating fake detections.

## D08: Exam Integrity, Versioning & Randomization
- **Decision:** Every exam attempt snapshots the question stems, options (with stable UUID `option_key`s), marks, and negative marking rules into `ExamVersion` / `AttemptQuestion` records at start (or paper publish). Shuffling is deterministic using a per-attempt seed; options flagged `allow_shuffle=False` (e.g., "All of the above") stay fixed. Scoring always evaluates against stable `option_key`s, never visible letters A/B/C/D.
- **Time authority:** Server UTC timestamps govern start, expiry (`started_at + duration`, capped by exam `ends_at`), autosave acceptance, and auto-finalization.

## D09: Four-Set Paper Invariant & Collusion Report
- **Decision:** Seat paper set index is strictly `set_index = 2 * (r % 2) + (c % 2)` for zero-based `(r, c)`, mapped to `["A", "B", "C", "D"]`. Verified by unit tests across odd, even, 1xN, and Nx1 grids.
- **Collusion denominator:** Compare pairs of students taking the same exam version (same canonical question set) using stable `option_key`s. Let `W_shared_same` = count of questions where both students answered incorrectly with the exact same `option_key`, and `W_both_wrong` = count of questions where both students answered incorrectly (whether same or different wrong option). Flag for human review iff `W_shared_same >= 4` AND `(W_shared_same / W_both_wrong) >= 0.75`. Both counts and the exact ratio are displayed in the teacher-only UI.

## D10: UI Visual Direction & Self-Contained Assets
- **Decision:** Calm, light-first institutional SaaS aesthetic (`#F5F7FA` canvas, `#FFFFFF` cards, `#E2E8F0` hairline borders, `#0F172A` slate ink, `#1D4ED8` cobalt primary accent, restrained amber/crimson/emerald semantic pills, dark theme support via `data-theme="dark"` and high-contrast slate live-monitor view). Inline SVG iconography (consistent 1.5–1.75px stroke, no emoji icons). System-clean font stack paired with locally bundled fallback / optional Google Fonts only when online? To guarantee offline-after-setup with zero external CDN requests, use crisp system UI font stack (`"Segoe UI", "Inter", system-ui, ...`) and `"Cascadia Code", "JetBrains Mono", ui-monospace, monospace` for codes/data — zero runtime CDN dependency.
- **Typography & Craft Floor:** Tabular numerals on timers/marks/counts, clear heading hierarchy without kickers/eyebrows, focus-visible rings, accessible labels, consistent hover/empty/loading/error states, no nested cards, no side-border stripes.

## D11: Notifications & Guardian Outbox
- **Decision:** In-app notifications and announcements persist in SQLite. Confirmed incidents can queue a guardian/college notice into `notification_outbox` with status `queued_not_sent`. Nothing is ever sent externally (no SMTP/SMS calls).

## D12: Demo Seed vs Production Safety
- **Decision:** `scripts/seed_demo.py` only executes when `EXAMGUARD_ENV` is `development`/`testing` (or explicit `--dev-only` flag when not `production`). In `production`, startup refuses predictable secret keys and never auto-creates default privileged accounts. Seeded demo accounts force password change on first login (with a clear dev flag `must_change_password=True`; documented in `README.md`, never displayed on production login UI).

## D13: Verification Script & Local HTTPS
- **Decision:** `python run.py --https` generates/uses a local self-signed certificate inside `instance/certs/` via `cryptography` for webcam testing on non-localhost LAN URLs. `python scripts/verify.py` executes pytest (unit, integration, RBAC matrix, Socket.IO, CV rules, collusion, PDF/QR/exports), optional Playwright fake-camera E2E journey, and secret/asset checks, returning non-zero on failure.
