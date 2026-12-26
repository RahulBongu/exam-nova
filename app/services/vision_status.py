"""Honest inspection of local vision/model assets via manifest & SHA-256 checksums.

Never claims a model is ready unless the real binary exists locally, passes minimum
binary sanity checks (not HTML/LFS/zero-byte), and matches its checksum when recorded.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from flask import current_app


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def is_valid_binary(path: Path, min_bytes: int = 1024) -> tuple[bool, str]:
    if not path.is_file():
        return False, "missing"
    size = path.stat().st_size
    if size < min_bytes:
        return False, f"too_small ({size} bytes)"
    head = path.read_bytes()[:256].lower()
    if b"<html" in head or b"<!doctype" in head:
        return False, "html_error_page"
    if head.startswith(b"version https://git-lfs.github.com"):
        return False, "git_lfs_pointer"
    return True, "ok"


def get_vision_status() -> dict:
    base = Path(current_app.config["BASE_DIR"])
    manifest_path = base / "app" / "static" / "models" / "manifest.json"
    if not manifest_path.is_file():
        return {
            "manifest_present": False,
            "browser_mediapipe_ready": False,
            "face_landmarker_ready": False,
            "object_detector_ready": False,
            "yunet_sface_ready": False,
            "assets": [],
            "note": "Model manifest not found. Run scripts/bootstrap_assets.py to fetch local assets.",
        }

    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except ValueError:
        return {
            "manifest_present": False,
            "browser_mediapipe_ready": False,
            "face_landmarker_ready": False,
            "object_detector_ready": False,
            "yunet_sface_ready": False,
            "assets": [],
            "note": "Model manifest is corrupt.",
        }

    assets_report = []
    ready_flags: dict[str, bool] = {}

    for item in manifest.get("assets", []):
        rel = item.get("local_path", "")
        target = (base / rel).resolve()
        if base.resolve() not in target.parents:
            assets_report.append({**item, "status": "invalid_path", "ready": False})
            ready_flags[item.get("id", rel)] = False
            continue
        ok, reason = is_valid_binary(target, min_bytes=int(item.get("min_bytes", 1024)))
        if ok and item.get("sha256"):
            actual = _sha256_file(target)
            if actual.lower() != item["sha256"].lower():
                ok = False
                reason = "checksum_mismatch"
        assets_report.append(
            {
                "id": item.get("id"),
                "name": item.get("name"),
                "local_path": rel,
                "license": item.get("license"),
                "version": item.get("version"),
                "size_bytes": target.stat().st_size if target.is_file() else 0,
                "status": "ready" if ok else reason,
                "ready": ok,
            }
        )
        ready_flags[item.get("id", rel)] = ok

    return {
        "manifest_present": True,
        "browser_mediapipe_ready": ready_flags.get("mediapipe_js", False) and ready_flags.get("mediapipe_wasm_internal", False),
        "face_landmarker_ready": ready_flags.get("face_landmarker", False),
        "object_detector_ready": ready_flags.get("object_detector", False),
        "yunet_sface_ready": ready_flags.get("yunet_face", False) and ready_flags.get("sface_rec", False),
        "assets": assets_report,
        "note": "All assets inspected locally; no runtime external AI calls are performed.",
    }
