"""QR attendance token signing/validation, OpenCV QR decoding, and manual fallback."""

from __future__ import annotations

import base64
import io
from datetime import datetime, timedelta, timezone

import cv2
import numpy as np
import qrcode
from flask import current_app
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from app.extensions import db
from app.models.offline import AttendanceRecord, SeatAssignment
from app.models.users import utcnow


def _serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="examguard-qr-attendance-v1")


def sign_attendance_token(seat_assignment: SeatAssignment) -> str:
    """Signs an unpredictable token containing NO sensitive personal student fields."""
    payload = {
        "e": seat_assignment.exam_id,
        "t": seat_assignment.qr_token,
    }
    return _serializer().dumps(payload)


def make_qr_png_data_uri(payload: str) -> str:
    img = qrcode.make(payload, box_size=5, border=2)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def decode_qr_from_image_bytes(image_bytes: bytes) -> list[str]:
    """Uses OpenCV QRCodeDetector to extract QR payload strings from an image."""
    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        return []
    detector = cv2.QRCodeDetector()
    ok, decoded_list, _, _ = detector.detectAndDecodeMulti(img)
    results: list[str] = []
    if ok and decoded_list:
        results.extend([s for s in decoded_list if s])
    if not results:
        single, _, _ = detector.detectAndDecode(img)
        if single:
            results.append(single)
    return results


def verify_and_record_qr_attendance(
    raw_token: str,
    *,
    expected_exam_id: int,
    recorded_by_id: int,
    event_kind: str = "check_in",
    max_age_seconds: int = 86400,
) -> tuple[bool, str, AttendanceRecord | None]:
    if event_kind not in ("check_in", "check_out"):
        return False, "Invalid attendance event kind.", None
    token_str = (raw_token or "").strip()
    if not token_str:
        return False, "Empty QR token.", None

    # Accept either signed wrapper or raw DB qr_token only when exam matches.
    raw_db_token = None
    try:
        data = _serializer().loads(token_str, max_age=max_age_seconds)
        if int(data.get("e", -1)) != expected_exam_id:
            return False, "QR token belongs to a different examination.", None
        raw_db_token = str(data.get("t", ""))
    except SignatureExpired:
        return False, "QR token has expired.", None
    except BadSignature:
        return False, "Invalid or tampered QR token signature.", None

    sa = SeatAssignment.query.filter_by(exam_id=expected_exam_id, qr_token=raw_db_token).first()
    if sa is None:
        return False, "Student seat assignment not found for this exam.", None

    if sa.qr_expires_at is not None:
        exp = sa.qr_expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if utcnow() > exp:
            return False, "QR token has expired for this exam session.", None

    # Replay / duplicate protection
    existing = AttendanceRecord.query.filter_by(
        exam_id=expected_exam_id, student_user_id=sa.student_user_id, event_kind=event_kind
    ).first()
    if existing is not None:
        return False, f"Duplicate {event_kind.replace('_', ' ')}: already recorded.", existing

    rec = AttendanceRecord(
        exam_id=expected_exam_id,
        hall_id=sa.hall_id,
        seat_id=sa.seat_id,
        student_user_id=sa.student_user_id,
        event_kind=event_kind,
        method="qr_scan",
        recorded_by_id=recorded_by_id,
        token_used=raw_db_token,
        notes="Verified via QR token",
    )
    db.session.add(rec)
    db.session.flush()
    return True, f"Attendance ({event_kind.replace('_', ' ')}) recorded.", rec


def record_manual_attendance(
    *,
    exam_id: int,
    student_user_id: int,
    recorded_by_id: int,
    hall_id: int | None = None,
    seat_id: int | None = None,
    event_kind: str = "check_in",
    notes: str = "",
) -> tuple[bool, str, AttendanceRecord | None]:
    if event_kind not in ("check_in", "check_out"):
        return False, "Invalid attendance event kind.", None
    existing = AttendanceRecord.query.filter_by(
        exam_id=exam_id, student_user_id=student_user_id, event_kind=event_kind
    ).first()
    if existing is not None:
        return False, f"Already marked for {event_kind.replace('_', ' ')}.", existing
    rec = AttendanceRecord(
        exam_id=exam_id,
        hall_id=hall_id,
        seat_id=seat_id,
        student_user_id=student_user_id,
        event_kind=event_kind,
        method="manual",
        recorded_by_id=recorded_by_id,
        notes=notes.strip()[:255] or "Manual invigilator check-in",
    )
    db.session.add(rec)
    db.session.flush()
    return True, f"Manual {event_kind.replace('_', ' ')} saved.", rec
