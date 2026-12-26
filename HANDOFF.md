# Smart ExamGuard — Human Handoff Tasks

Only tasks that genuinely require a human operator, real camera/hall hardware, or institutional policy decisions remain below.

## 1. Real Webcam Lighting & Multi-Person Validation
- **Why:** Automated Playwright E2E uses Chromium's synthetic fake video stream, which cannot validate real face presence, multiple people, head-turn angles, or phone false-positive rates.
- **Steps:**
  1. Run `.\.venv\Scripts\python.exe run.py` (or `--https` on LAN).
  2. Sign in as a demo student (`student1`) and complete password change.
  3. Open `/exams/my` → **Start pre-check** → allow camera → start **CS301 Midterm Assessment (Demo)**.
  4. Test normal lighting, dim lighting, briefly leaving frame (>5s), a second person entering frame (>2s), and holding a phone in view for 3+ checks.
  5. Confirm observations appear in `/monitoring/exam/1` labelled **needs review** and tune thresholds in `app/services/monitoring_rules.py` if needed.

## 2. Optional Real CCTV / Hall Footage Test & Detector Plug-in
- **Why:** No physical RTSP CCTV camera or consented hall recording is present in this environment. The default hall worker uses `UnavailableHallDetector` and includes a clearly labelled simulated fixture (`instance/video_fixtures/demo_hall_fixture.avi`).
- **Steps:**
  1. Place a consented hall recording in `instance/video_fixtures/` or configure an RTSP URL in **Admin → Camera Sources**.
  2. Adjust seat polygons in **Halls → Seating & Papers → Seat polygon zone editor**.
  3. If automated hall object/pose inference is required, implement a subclass of `HallObjectDetector` in `app/services/hall_worker.py` and verify throughput/CPU load at `HALL_DEFAULT_FPS=2.0`.

## 3. Optional YuNet / SFace Identity Verification
- **Why:** Optional live-photo comparison models are not bundled by default.
- **Steps:** Obtain Apache/MIT-licensed OpenCV Zoo ONNX binaries, verify checksums, add them to `scripts/bootstrap_assets.py` + `app/static/models/manifest.json`, and calibrate match thresholds on representative test photos while keeping manual invigilator fallback active.

## 4. Institutional Policy, Consent & Retention Sign-off
- Decide institution-specific evidence retention duration (default: `30` days in Admin → Settings) and review wording on `/privacy` and the pre-exam consent notice with legal/academic officers.
- If replacing or adding GPL/AGPL models (e.g., Ultralytics YOLO), obtain legal review for AGPL-3.0 obligations or an Enterprise License.

## 5. Production Deployment Hardening
- Set `EXAMGUARD_ENV=production`, a strong random `SECRET_KEY` (≥32 chars), `SESSION_COOKIE_SECURE=true`, `ALLOW_DEMO_SEED=false`, and terminate TLS at a reverse proxy.
- Create the initial administrator via a controlled shell command (never run `scripts/seed_demo.py` in production).
