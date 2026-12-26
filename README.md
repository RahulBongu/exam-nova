# Smart ExamGuard

Local-first examination management and integrity platform covering **online exams**, **offline hall exams**, and **shared institutional operations** — built with Flask, threading-mode Flask-SocketIO, SQLAlchemy/Alembic, SQLite, Jinja2, plain CSS, vanilla JS, ReportLab, openpyxl, qrcode, pyotp, and OpenCV.

Core ethical rule: monitoring signals are **observations marked “needs review”**, never automated proof of cheating or automatic academic penalties.

## Quick Setup (Windows PowerShell)

```powershell
Set-Location C:\exams
Copy-Item .env.example .env
# Edit .env and set a random SECRET_KEY (for production, >=32 random chars)

# Create venv (CPython 3.12 used on this machine) and install pinned dependencies
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

# Install Playwright browser binary (only needed for E2E verification)
.\.venv\Scripts\python.exe -m playwright install chromium

# Download & SHA-256 verify local MediaPipe JS/WASM + model binaries (one-time)
.\.venv\Scripts\python.exe scripts\bootstrap_assets.py

# Migrate SQLite DB (stored outside static in instance/examguard.db)
$env:FLASK_APP = "app:create_app"
.\.venv\Scripts\python.exe -m flask db upgrade

# Optional: Seed DEVELOPMENT-ONLY fictional demo data
$env:EXAMGUARD_ENV = "development"
$env:ALLOW_DEMO_SEED = "true"
.\.venv\Scripts\python.exe scripts\seed_demo.py
```

## Run the Application

```powershell
# Local HTTP (http://127.0.0.1:5000)
.\.venv\Scripts\python.exe run.py

# Local HTTPS with self-signed cert in instance/certs/ (for webcam outside localhost)
.\.venv\Scripts\python.exe run.py --https
```

Stop with `Ctrl+C`.

## Development-Only Demo Accounts

These accounts are created **only** by `scripts/seed_demo.py` (refused in production mode) and **force a password change on first login**. Default temporary password (unless overridden via `DEMO_SEED_PASSWORD`): `ChangeMe!2026`.

| Role | Username | Notes |
|---|---|---|
| Admin | `demo_admin` | Full institution admin |
| Teacher | `demo_teacher` | Assigned to `CSE-3A` / `CS301` |
| Invigilator-only Teacher | `demo_invigilator` | Assigned to `HALL-A` with camera control; cannot author exams |
| Students | `student1` – `student6` | `student1` & `student2` form a deliberate demo collusion-review pair (5/6 shared wrong = 83.3%) |

Public signup does not exist. Demo credentials are never shown in the production UI.

## Verify Everything

```powershell
.\.venv\Scripts\python.exe scripts\verify.py
```

## Offline-After-Setup Behavior

After running `pip install` and `scripts/bootstrap_assets.py` once, Smart ExamGuard makes **zero external runtime API or CDN calls**. Fonts, SVGs, CSS, JS, SQLite, ReportLab PDFs, OpenCV QR decoding, and MediaPipe WASM/models all load locally.

## Documentation

- [`PROGRESS.md`](PROGRESS.md) — requirement & phase checklist
- [`DECISIONS.md`](DECISIONS.md) — architecture & defaults log
- [`HANDOFF.md`](HANDOFF.md) — remaining human-only tasks
- [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) — dependency & model licenses
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`docs/DATABASE.md`](docs/DATABASE.md) · [`docs/SECURITY_AND_PRIVACY.md`](docs/SECURITY_AND_PRIVACY.md) · [`docs/AI_EVALUATION.md`](docs/AI_EVALUATION.md) · [`docs/TESTING.md`](docs/TESTING.md) · [`docs/OPERATIONS.md`](docs/OPERATIONS.md)
