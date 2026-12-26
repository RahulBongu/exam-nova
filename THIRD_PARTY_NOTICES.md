# Third-Party Notices & License Inventory

All core runtime dependencies and optional local CV assets used by Smart ExamGuard are permissively licensed unless noted otherwise. Exact pinned Python versions live in [`requirements.txt`](requirements.txt).

## Python Runtime & Test Dependencies

| Package | Version | License | Purpose |
|---|---|---|---|
| Flask | 3.1.3 | BSD-3-Clause | Web application factory & blueprints |
| Flask-SocketIO | 5.7.3 | MIT | Real-time monitoring rooms (`threading` mode) |
| python-socketio | 5.20.0 | MIT | Socket.IO server protocol |
| simple-websocket | 1.3.1 | MIT | WebSocket transport for threading mode |
| Flask-SQLAlchemy | 3.1.1 | BSD-3-Clause | ORM integration |
| SQLAlchemy | 2.1.10 | MIT | Relational DB layer (SQLite default, PostgreSQL-compatible) |
| Flask-Migrate / Alembic | 4.1.0 / 1.20.1 | MIT | Schema migrations |
| Flask-Login | 0.6.3 | MIT | Session authentication |
| Flask-WTF / WTForms | 1.3.0 / 3.3.2 | BSD-3-Clause | CSRF protection & form tooling |
| Werkzeug | 3.1.9 | BSD-3-Clause | Password hashing (`scrypt`) & WSGI |
| ReportLab | 5.2.0 | BSD-3-Clause | Printable exam PDFs, seating charts, reports |
| openpyxl | 3.1.5 | MIT | Excel (`.xlsx`) exports |
| qrcode / Pillow | 8.3.1 / 13.0.0 | BSD-3-Clause / MIT-CMU | QR attendance badges & paper trace QR codes |
| PyOTP | 2.12.5 | MIT | Optional TOTP two-factor authentication |
| cryptography | 51.0.1 | Apache-2.0 / BSD | Local self-signed HTTPS dev certificate (`--https`) |
| opencv-python-headless | 5.1.0.95 | Apache-2.0 | QR decoding, hall video capture, JPEG encoding |
| numpy | 2.5.5 | BSD-3-Clause | Array processing for OpenCV |
| python-dotenv | 1.2.5 | BSD-3-Clause | `.env` configuration loader |
| pytest | 9.2.0 | MIT | Automated test runner |
| playwright | 1.66.1 | Apache-2.0 | Browser E2E test harness |

## Local Browser Computer-Vision Assets

Managed and SHA-256 verified by `scripts/bootstrap_assets.py` (manifest stored at `app/static/models/manifest.json`):

| Asset | Version | License | Local Path |
|---|---|---|---|
| `@mediapipe/tasks-vision` JS bundle | 0.10.18 | Apache-2.0 | `app/static/vendor/mediapipe/vision_bundle.mjs` |
| MediaPipe Vision WASM runtime & JS glue | 0.10.18 | Apache-2.0 | `app/static/vendor/mediapipe/wasm/` |
| MediaPipe Face Landmarker (`float16`) | 1 | Apache-2.0 | `app/static/models/face_landmarker.task` |
| MediaPipe EfficientDet-Lite0 (`float16`) | 1 | Apache-2.0 | `app/static/models/efficientdet_lite0.tflite` |

## Licensing Note on Optional Detectors (Ultralytics YOLO)

Smart ExamGuard does **not** bundle or depend on Ultralytics YOLO weights by default. The offline hall detector interface (`app/services/hall_worker.py:HallObjectDetector`) is replaceable. If an organization later plugs in Ultralytics YOLO models, it must review **AGPL-3.0** obligations or obtain an Ultralytics Enterprise License if distributing as closed-source software.

## Typography & Icons

No external Google Fonts CDN or icon font CDN is loaded at runtime. All UI icons are authored inline SVGs (`stroke-width: 1.75–2.2`), and typography uses system-native stacks so the platform operates cleanly offline after setup.
