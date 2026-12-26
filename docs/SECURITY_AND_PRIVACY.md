# Smart ExamGuard — Security & Privacy

## Core Ethical & Fairness Safeguards

1. **Human-in-the-loop only:** AI or browser events never declare guilt, auto-impose penalties, block results, or alter marks. All observations use **“needs review”** / **“suspicious event”** wording.
2. **Honest browser limitations:** Standard browsers cannot reliably inspect OS processes, external apps, second devices, or every secondary display. The UI never claims complete lockdown.
3. **Student transparency & recourse:** Pre-exam consent notice states what is collected, why, by whom, and retention duration. Exemptions/accommodations exist per student and per exam assignment. Neutral student notices allow written explanations/appeals without revealing internal reviewer notes.

## Threat Model & Controls

| Threat | Mitigation |
|---|---|
| Vertical / horizontal privilege escalation & IDOR | Server-side `@roles_required` + DB ownership checks (`can_manage_exam`, `can_monitor_exam`, `can_monitor_hall`, `can_teacher_access_student`). Returns `403` for role denial, `404` for another user's private resource. |
| CSRF on forms or AJAX/fetch | Global Flask-WTF `CSRFProtect`. Vanilla JS `egFetch()` attaches `X-CSRFToken` on all mutating calls. Zero exemptions for convenience. |
| Answer-key leakage | `generate_deterministic_layout()` and `strip_answer_keys()` strip `is_correct`, `explanation`, and `correct_keys` before rendering student HTML, JSON, or paper PDFs. |
| Credential brute force / weak storage | Werkzeug `scrypt` hashing; sliding-window login lockout (default 5 fails / 300s); `LoginHistory` audit; optional `pyotp` TOTP 2FA; forced first-login password change for provisioned accounts. |
| WebSocket room eavesdropping | `connect` rejects unauthenticated clients; `join_exam_monitor` and `join_hall_monitor` verify role + DB assignment before joining rooms. |
| Evidence leakage / path traversal | Random hex filenames stored in `instance/evidence/` (outside `app/static/`), validated JPEG magic bytes, SHA-256 recorded, served only via auth-checked + audited `/incidents/evidence/<public_token>`. |
| CSV formula injection | `sanitize_csv_cell()` prefixes leading `=`, `+`, `-`, `@`, tab, or CR with `'`. |
| Video fixture traversal | `resolve_capture_source()` requires a plain basename strictly inside `instance/video_fixtures/`. |
| Predictable prod credentials | `resolve_config("production")` refuses startup if `SECRET_KEY` is missing, weak, or placeholder. `scripts/seed_demo.py` aborts when `EXAMGUARD_ENV=production`. |
| Security headers | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Permissions-Policy`, and strict local-only `Content-Security-Policy` (no external CDNs). |

## Biometric & Audio Privacy

- **Zero continuous video or audio recording.** Live monitoring previews remain in bounded in-memory RAM (`TTL=30s`).
- Optional microphone monitoring uses transient Web Audio API RMS volume measurement; zero audio samples leave the browser.
- Optional live-photo comparison (YuNet/SFace) is not bundled by default; when installed, uncertain or failed checks route to manual invigilator verification — never automatic exam denial.

## Retention Policy

- Default evidence retention: **30 days** (configurable in Admin → Settings).
- `python scripts/run_retention.py` deletes expired eligible files from `instance/evidence/`, **excluding** any evidence attached to `needs_review`, `under_review`, or `escalated` incidents and any evidence marked `retention_hold=True`.
- Non-sensitive deletion metadata (`evidence_public_token`, `media_type`, `byte_size`, `reason`, `deleted_at`) is written to `retention_deletion_logs`.
