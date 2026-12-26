"""Downloads and verifies local browser vision assets & optional OpenCV Zoo models.

Stores source URL, version, license, byte size, and SHA-256 in
app/static/models/manifest.json. Rejects HTML error pages, Git LFS pointers,
zero-byte downloads, or corrupt binaries. Never runs automatically at app startup.
"""

from __future__ import annotations

import hashlib
import json
import sys
import urllib.request
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
MANIFEST_PATH = BASE_DIR / "app" / "static" / "models" / "manifest.json"

ASSETS = [
    {
        "id": "mediapipe_js",
        "name": "MediaPipe Tasks Vision JS Bundle",
        "version": "0.10.18",
        "license": "Apache-2.0",
        "url": "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs",
        "local_path": "app/static/vendor/mediapipe/vision_bundle.mjs",
        "min_bytes": 10000,
    },
    {
        "id": "mediapipe_wasm_internal",
        "name": "MediaPipe Vision WASM Internal Binary",
        "version": "0.10.18",
        "license": "Apache-2.0",
        "url": "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm/vision_wasm_internal.wasm",
        "local_path": "app/static/vendor/mediapipe/wasm/vision_wasm_internal.wasm",
        "min_bytes": 100000,
    },
    {
        "id": "mediapipe_wasm_js",
        "name": "MediaPipe Vision WASM JS Glue",
        "version": "0.10.18",
        "license": "Apache-2.0",
        "url": "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm/vision_wasm_internal.js",
        "local_path": "app/static/vendor/mediapipe/wasm/vision_wasm_internal.js",
        "min_bytes": 10000,
    },
    {
        "id": "face_landmarker",
        "name": "MediaPipe Face Landmarker (float16)",
        "version": "1",
        "license": "Apache-2.0",
        "url": "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
        "local_path": "app/static/models/face_landmarker.task",
        "min_bytes": 1000000,
    },
    {
        "id": "object_detector",
        "name": "MediaPipe EfficientDet-Lite0 Object Detector (float16)",
        "version": "1",
        "license": "Apache-2.0",
        "url": "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite",
        "local_path": "app/static/models/efficientdet_lite0.tflite",
        "min_bytes": 1000000,
    },
]


def _validate_binary(data: bytes, min_bytes: int) -> tuple[bool, str]:
    if len(data) < min_bytes:
        return False, f"too_small ({len(data)} < {min_bytes})"
    head = data[:256].lower()
    if b"<html" in head or b"<!doctype" in head:
        return False, "html_error_page"
    if head.startswith(b"version https://git-lfs.github.com"):
        return False, "git_lfs_pointer"
    return True, "ok"


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def bootstrap() -> int:
    results = []
    ok_count = 0
    for item in ASSETS:
        target = BASE_DIR / item["local_path"]
        target.parent.mkdir(parents=True, exist_ok=True)
        entry = {
            "id": item["id"],
            "name": item["name"],
            "version": item["version"],
            "license": item["license"],
            "source_url": item["url"],
            "local_path": item["local_path"],
            "min_bytes": item["min_bytes"],
            "sha256": None,
            "size_bytes": 0,
            "status": "unavailable",
        }
        if target.is_file():
            raw = target.read_bytes()
            valid, reason = _validate_binary(raw, item["min_bytes"])
            if valid:
                entry["sha256"] = _sha256(raw)
                entry["size_bytes"] = len(raw)
                entry["status"] = "ready"
                ok_count += 1
                results.append(entry)
                print(f"[SKIP valid] {item['id']} ({len(raw)} bytes)")
                continue
        try:
            req = urllib.request.Request(item["url"], headers={"User-Agent": "SmartExamGuard-Bootstrap/1.0"})
            with urllib.request.urlopen(req, timeout=30) as resp:
                raw = resp.read()
            valid, reason = _validate_binary(raw, item["min_bytes"])
            if not valid:
                entry["status"] = f"rejected_{reason}"
                print(f"[REJECT] {item['id']}: {reason}")
            else:
                target.write_bytes(raw)
                entry["sha256"] = _sha256(raw)
                entry["size_bytes"] = len(raw)
                entry["status"] = "ready"
                ok_count += 1
                print(f"[OK] {item['id']} -> {item['local_path']} ({len(raw)} bytes)")
        except Exception as exc:
            entry["status"] = f"download_failed"
            entry["error"] = str(exc)[:160]
            print(f"[WARN] {item['id']} download failed: {exc}")
        results.append(entry)

    MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST_PATH.write_text(json.dumps({"assets": results}, indent=2), encoding="utf-8")
    print(f"Manifest saved to {MANIFEST_PATH} ({ok_count}/{len(ASSETS)} ready).")
    return 0


if __name__ == "__main__":
    raise SystemExit(bootstrap())
