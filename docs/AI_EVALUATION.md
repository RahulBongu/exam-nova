# Smart ExamGuard — AI & Computer Vision Evaluation

## Downloaded & Verified Local Assets

Verified via `scripts/bootstrap_assets.py` into `app/static/models/manifest.json` (zero HTML/LFS pointers, SHA-256 recorded):

| Asset ID | Version | License | Local Size (bytes) | Role |
|---|---|---|---|---|
| `mediapipe_js` | 0.10.18 | Apache-2.0 | 139,953 | `@mediapipe/tasks-vision` browser module |
| `mediapipe_wasm_internal` | 0.10.18 | Apache-2.0 | 9,502,124 | Browser WASM inference runtime |
| `mediapipe_wasm_js` | 0.10.18 | Apache-2.0 | 203,819 | Browser WASM loader |
| `face_landmarker` | 1 (float16) | Apache-2.0 | 3,758,596 | Face presence & multi-face detection |
| `object_detector` | EfficientDet-Lite0 float16 | Apache-2.0 | 7,254,339 | Possible `cell phone` detection (COCO class) |

## Verification Status (Honest Distinction)

- **Browser model binaries:** Downloaded, checksummed, and validated locally (5/5 `ready`).
- **Playwright fake-camera E2E:** Verified browser permissions, preflight UI, exam-taking loop, visibility event ingestion, and graceful fallback; Chromium's synthetic fake video stream does **not** depict a real human face or phone, so live accuracy/latency on real faces and lighting remains a human task (`HANDOFF.md`).
- **YuNet / SFace identity comparison:** Not bundled by default (`id_check_state = "not_configured"` / manual invigilator check). No fabricated matches.
- **Offline hall detector:** Pure rule functions (`app/services/hall_rules.py`) are thoroughly unit-tested with synthetic `DetectionBox`, `HeadTurnObservation`, and `WristObservation` inputs. Default server worker (`UnavailableHallDetector`) honestly reports `"no_local_hall_detector_installed"` and supports manual observations + clearly labelled simulated video fixtures (`demo_hall_fixture.avi`).
- **OpenCV QR decoding:** Verified with real QR PNG encoding/decoding via `cv2.QRCodeDetector` in `pytest`.

## Configured Baseline Thresholds (`app/services/monitoring_rules.py`)

- Face absent: `> 5s` (Medium)
- Multiple faces: `> 2s` (High)
- Head turn/down: yaw `> 30°` or downward pitch `> 20°` for `> 4s` (Low; requires calibrated pose estimation)
- Visible cell phone: confidence `>= 0.50` in `3` consecutive checks (High)
- Sustained speech-level sound: transient RMS `> 0.14` for `> 4s` (Low; zero audio saved)
- Heartbeat absent: `> 15s` (High)
- Cooldown per `(exam_id, student_user_id, event_type)`: `30s`
- Hall empty seat: `> 10s` (Medium); head turns: `3` in `60s` (Low); arm reach into neighbor zone: `> 2s` (Medium)

## Known Failure Modes & Limitations

- Low lighting, backlighting, glasses glare, posters, or people passing behind a student trigger false positives in face/object detectors.
- EfficientDet-Lite0 can confuse calculators, wallets, or dark rectangles with phones.
- CPU-first hall worker cadence defaults to `2.0 fps` per stream with a bounded concurrency cap (`HALL_MAX_CONCURRENT_STREAMS=2`). Real multi-camera throughput has not been benchmarked on physical CCTV hardware.
