"""Private evidence file storage outside app/static/ with random filenames,
magic-byte validation, SHA-256 checksums, and retention pruning.
"""

from __future__ import annotations

import base64
import hashlib
import os
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path

from flask import current_app

from app.extensions import db
from app.models.monitoring import EvidenceFile, Incident, IncidentEvent, ProctoringEvent
from app.models.ops import RetentionDeletionLog, SystemSetting

_ALLOWED_MEDIA_EXT = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "video/mp4": ".mp4",
    "video/x-msvideo": ".avi",
}


def validate_jpeg_bytes(data: bytes, max_bytes: int) -> tuple[bool, str]:
    if not data:
        return False, "Empty image payload."
    if len(data) > max_bytes:
        return False, f"Image exceeds max allowed size ({max_bytes} bytes)."
    # Check JPEG SOI and EOI magic bytes
    if not (data.startswith(b"\xff\xd8\xff") and data.endswith(b"\xff\xd9")):
        # Allow minor trailing padding on some canvas encoders while requiring SOI + JPEG marker
        if not data.startswith(b"\xff\xd8\xff"):
            return False, "Invalid JPEG header."
    return True, ""


def decode_data_url_image(data_url: str, max_bytes: int) -> tuple[bytes | None, str]:
    if not data_url or not isinstance(data_url, str):
        return None, "No image data."
    if not data_url.startswith("data:image/jpeg;base64,"):
        return None, "Only JPEG data URLs are accepted."
    b64_part = data_url.split(",", 1)[1]
    if len(b64_part) > int(max_bytes * 1.45):
        return None, "Image payload exceeds size limit."
    try:
        raw = base64.b64decode(b64_part, validate=True)
    except Exception:
        return None, "Malformed base64 image payload."
    ok, err = validate_jpeg_bytes(raw, max_bytes)
    if not ok:
        return None, err
    return raw, ""


def get_evidence_root() -> Path:
    root = Path(current_app.config["EVIDENCE_DIR"]).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def get_configured_retention_days() -> int:
    setting = SystemSetting.query.filter_by(key="evidence_retention_days").first()
    if setting:
        try:
            val = int(setting.value)
            if 1 <= val <= 3650:
                return val
        except ValueError:
            pass
    return int(current_app.config.get("EVIDENCE_RETENTION_DAYS", 30))


def save_evidence_bytes(
    data: bytes,
    media_type: str,
    *,
    source: str,
    exam_id: int | None = None,
    retention_days: int | None = None,
) -> EvidenceFile:
    if media_type not in _ALLOWED_MEDIA_EXT:
        raise ValueError(f"Unsupported evidence media type: {media_type}")
    max_bytes = int(current_app.config.get("EVIDENCE_MAX_BYTES", 2 * 1024 * 1024))
    if media_type == "video/mp4" or media_type == "video/x-msvideo":
        max_bytes = max(max_bytes, 20 * 1024 * 1024)
    if len(data) == 0 or len(data) > max_bytes:
        raise ValueError("Evidence payload size out of bounds.")
    if media_type == "image/jpeg":
        ok, err = validate_jpeg_bytes(data, max_bytes)
        if not ok:
            raise ValueError(err)

    ext = _ALLOWED_MEDIA_EXT[media_type]
    token = secrets.token_urlsafe(24)
    filename = f"{secrets.token_hex(16)}{ext}"
    target = (get_evidence_root() / filename).resolve()
    if get_evidence_root() not in target.parents:
        raise ValueError("Invalid storage path.")
    target.write_bytes(data)

    digest = hashlib.sha256(data).hexdigest()
    days = retention_days if retention_days is not None else get_configured_retention_days()
    expires = datetime.now(timezone.utc) + timedelta(days=days)

    record = EvidenceFile(
        public_token=token,
        stored_filename=filename,
        media_type=media_type,
        byte_size=len(data),
        sha256_hex=digest,
        source=source,
        exam_id=exam_id,
        retention_hold=False,
        expires_at=expires,
    )
    db.session.add(record)
    db.session.flush()
    return record


def resolve_evidence_path(record: EvidenceFile) -> Path | None:
    if record.deleted_at is not None:
        return None
    safe_name = os.path.basename(record.stored_filename)
    if safe_name != record.stored_filename:
        return None
    root = get_evidence_root()
    candidate = (root / safe_name).resolve()
    if root not in candidate.parents or not candidate.is_file():
        return None
    return candidate


def run_evidence_retention(
    *,
    now: datetime | None = None,
    run_by_user_id: int | None = None,
    dry_run: bool = False,
) -> dict:
    """Deletes expired evidence while EXCLUDING open/escalated incidents and retention holds."""
    ts = now or datetime.now(timezone.utc)
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=timezone.utc)

    protected_statuses = {"needs_review", "under_review", "escalated"}
    protected_file_ids: set[int] = set()
    active_links = (
        db.session.query(ProctoringEvent.evidence_file_id)
        .join(IncidentEvent, IncidentEvent.event_id == ProctoringEvent.id)
        .join(Incident, Incident.id == IncidentEvent.incident_id)
        .filter(
            ProctoringEvent.evidence_file_id.isnot(None),
            Incident.status.in_(protected_statuses),
        )
        .all()
    )
    for (fid,) in active_links:
        protected_file_ids.add(fid)

    candidates = EvidenceFile.query.filter(
        EvidenceFile.deleted_at.is_(None),
        EvidenceFile.expires_at.isnot(None),
    ).all()

    deleted = 0
    skipped_hold = 0
    skipped_incident = 0
    errors: list[str] = []

    for rec in candidates:
        exp = rec.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp > ts:
            continue
        if rec.retention_hold:
            skipped_hold += 1
            continue
        if rec.id in protected_file_ids:
            skipped_incident += 1
            continue
        if dry_run:
            deleted += 1
            continue
        path = resolve_evidence_path(rec)
        if path is not None:
            try:
                path.unlink()
            except OSError as exc:
                errors.append(f"{rec.public_token}: {exc}")
                continue
        rec.deleted_at = ts
        db.session.add(
            RetentionDeletionLog(
                evidence_public_token=rec.public_token,
                media_type=rec.media_type,
                byte_size=rec.byte_size,
                reason="retention_expired",
                run_by_user_id=run_by_user_id,
                deleted_at=ts,
            )
        )
        deleted += 1

    if not dry_run:
        db.session.commit()

    return {
        "deleted": deleted,
        "skipped_hold": skipped_hold,
        "skipped_active_incident": skipped_incident,
        "dry_run": dry_run,
        "errors": errors,
    }
