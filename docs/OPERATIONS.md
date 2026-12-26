# Smart ExamGuard — Operations Runbook

## Startup & Shutdown (Windows PowerShell)

```powershell
Set-Location C:\exams

# Local HTTP (localhost camera access works in Chromium)
.\.venv\Scripts\python.exe run.py

# Local HTTPS with auto-generated self-signed cert (required for camera access over LAN)
.\.venv\Scripts\python.exe run.py --https --host 0.0.0.0 --port 5000
```

Stop cleanly with `Ctrl+C` (registered `atexit` shuts down active hall worker threads).

## Database Migrations & Backups

```powershell
$env:FLASK_APP = "app:create_app"
.\.venv\Scripts\python.exe -m flask db upgrade
```

Backup: stop the server (or snapshot safely) and copy `instance\examguard.db` plus `instance\evidence\` to encrypted backup storage.

## Health Endpoints

- `GET /health` — liveness (`status: "ok"`).
- `GET /health/ready` — core DB readiness (`SELECT 1`); returns `200` even if optional CV models or cameras are unavailable.
- `GET /health/vision` — local MediaPipe/model manifest status and camera configured/active/disconnected counts.

## Local Vision Asset Bootstrap

```powershell
.\.venv\Scripts\python.exe scripts\bootstrap_assets.py
```

Re-running skips valid already-downloaded assets and rewrites `app/static/models/manifest.json` with SHA-256 digests.

## Evidence Retention Job

```powershell
# Dry run preview
.\.venv\Scripts\python.exe scripts\run_retention.py --dry-run

# Execute purge (skips open/escalated incidents and retention_hold=True)
.\.venv\Scripts\python.exe scripts\run_retention.py
```

## Camera Configuration

Place optional test video fixtures inside `instance\video_fixtures\` and register only the plain basename (e.g. `demo_hall_fixture.avi`) in Admin → Camera Sources. Never expose RTSP credentials in public docs or commits.

## Troubleshooting

- **Missing model warning:** Run `scripts\bootstrap_assets.py` once with internet access; runtime works offline afterward.
- **Camera unavailable on non-localhost IP:** Start with `--https` and accept the local self-signed certificate.
- **Production startup error:** `EXAMGUARD_ENV=production` requires a strong `SECRET_KEY` (≥32 chars) in `.env` or environment variables and blocks `scripts/seed_demo.py`.
