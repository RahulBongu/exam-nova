# Smart ExamGuard — Testing Guide

## Single Verification Command

From `C:\exams` with the project venv active:

```powershell
.\.venv\Scripts\python.exe scripts\verify.py
```

`verify.py` exits with a **non-zero code** on any failure and runs three stages:

1. **Static secret scan** across project source files (private keys, cloud keys).
2. **`pytest` unit & integration suite** (`tests/`, excluding Playwright):
   - `tests/test_auth_and_rbac.py` — health endpoints, NO public signup, CSRF enforcement, login/logout, forced first-login password change, rate-limit lockout, cross-teacher / invigilator-only RBAC isolation, TOTP 2FA flow.
   - `tests/test_exam_engine.py` — immutable version snapshot after post-start edit, deterministic shuffle, stable `option_key` scoring & negative marking, stale autosave idempotency, duplicate submit, manual grading bounds & `GradeAudit`, result publication gate, server timeout auto-submit, zero answer-key leakage.
   - `tests/test_monitoring_and_socketio.py` — 30s cooldown tracker, valid incident transitions, browser event ingestion (with/without JPEG), server-only event rejection, private evidence auth & audit, retention pruning exclusions (holds & active/escalated incidents), Socket.IO auth & room isolation.
   - `tests/test_offline_halls_and_papers.py` — `2*(r%2)+(c%2)` 4-set neighbor invariant across 8 grid dimensions (edges & odd sizes), ReportLab paper PDF (no answer key), teacher-only audited trace lookup, collusion analyzer positive/negative/incompatible-version pairs, pure hall rule functions (synthetic), OpenCV QR decode/verify/replay/tamper/manual fallback, video-fixture path traversal guard.
   - `tests/test_ops_and_exports.py` — CSV formula-injection neutralization, CSV student import validation & duplicates, support ticket isolation, CSV/XLSX/PDF exports & permissions, outbox `queued_not_sent`.
3. **Playwright Chromium fake-camera E2E journey** (`tests/test_e2e_playwright.py`):
   - Admin provisions dept/class/subject/hall/teacher/students & assignments.
   - Teacher creates question/exam, attaches, assigns class, activates.
   - Student logs in, completes preflight, starts attempt, answers, dispatches `visibilitychange` (verified neutral wording, never "cheating"), submits, checks direct unauthorized access returns `403`.
   - Teacher reviews live monitor & incident disposition, publishes results, runs hall seating/paper set generation/trace lookup/manual attendance.
   - Student views own published result (`100.0%`).

## Individual Commands

```powershell
# Unit & integration only
.\.venv\Scripts\python.exe -m pytest -v tests --ignore=tests/test_e2e_playwright.py

# Playwright E2E only
.\.venv\Scripts\python.exe -m pytest -v tests/test_e2e_playwright.py
```
