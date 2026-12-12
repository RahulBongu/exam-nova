import base64
import hashlib
import secrets
from datetime import datetime, timezone
from io import BytesIO

import qrcode
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from auth import require_role
from database import engine

router = APIRouter(prefix="/qr", tags=["QR Codes"])


class QRVerifyRequest(BaseModel):
    token: str


def utc_now_naive():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_qr_image(token: str) -> str:
    qr = qrcode.QRCode(
        version=None,
        box_size=8,
        border=4,
    )
    qr.add_data(token)
    qr.make(fit=True)

    image = qr.make_image(
        fill_color="black",
        back_color="white",
    )

    image_buffer = BytesIO()
    image.save(image_buffer, format="PNG")

    return base64.b64encode(image_buffer.getvalue()).decode("utf-8")


@router.get("/{exam_id}")
def get_qr_status_for_exam(
    exam_id: int,
    admin=Depends(require_role("ADMIN")),
):
    if exam_id <= 0:
        raise HTTPException(status_code=400, detail="Invalid exam ID")

    try:
        with engine.connect() as connection:
            exam = connection.execute(
                text("""
                    SELECT exam_id, exam_name, subject, exam_date, mode
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": exam_id},
            ).mappings().first()

            if not exam:
                raise HTTPException(status_code=404, detail="Examination not found.")

            rows = connection.execute(
                text("""
                    SELECT
                        s.student_id,
                        s.register_number,
                        s.full_name,
                        q.qr_id,
                        COALESCE(q.is_active, 0) AS is_active,
                        q.expires_at
                    FROM exam_registrations er
                    JOIN students s
                        ON s.student_id = er.student_id
                    LEFT JOIN qr_credentials q
                        ON q.exam_id = er.exam_id
                        AND q.student_id = er.student_id
                    WHERE er.exam_id = :exam_id
                    ORDER BY s.register_number
                """),
                {"exam_id": exam_id},
            ).mappings().all()

        credentials = [
            {
                "student_id": row["student_id"],
                "register_number": row["register_number"],
                "full_name": row["full_name"],
                "qr_id": row["qr_id"],
                "issued": row["qr_id"] is not None,
                "is_active": bool(row["is_active"]),
                "expires_at": row["expires_at"],
            }
            for row in rows
        ]

        return {
            "exam": dict(exam),
            "total_registered": len(credentials),
            "issued_count": sum(1 for item in credentials if item["issued"]),
            "credentials": credentials,
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve QR status for this examination.",
        )


@router.post("/generate/{exam_id}")
def generate_qr_codes(
    exam_id: int,
    admin=Depends(require_role("ADMIN")),
):
    generated_codes = []

    try:
        with engine.begin() as connection:
            exam = connection.execute(
                text("""
                    SELECT exam_id, exam_name
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": exam_id},
            ).mappings().first()

            if not exam:
                raise HTTPException(
                    status_code=404,
                    detail="Examination not found.",
                )

            registrations = connection.execute(
                text("""
                    SELECT
                        er.student_id,
                        s.register_number,
                        s.full_name
                    FROM exam_registrations er
                    JOIN students s ON s.student_id = er.student_id
                    WHERE er.exam_id = :exam_id
                    ORDER BY s.register_number
                """),
                {"exam_id": exam_id},
            ).mappings().all()

            if not registrations:
                raise HTTPException(
                    status_code=404,
                    detail="No students are registered for this exam.",
                )

            for registration in registrations:
                student_id = registration["student_id"]
                token = secrets.token_urlsafe(32)
                token_hash = hash_token(token)

                existing = connection.execute(
                    text("""
                        SELECT qr_id
                        FROM qr_credentials
                        WHERE exam_id = :exam_id
                          AND student_id = :student_id
                    """),
                    {"exam_id": exam_id, "student_id": student_id},
                ).mappings().first()

                if existing:
                    connection.execute(
                        text("""
                            UPDATE qr_credentials
                            SET token_hash = :token_hash,
                                is_active = 1,
                                expires_at = NULL
                            WHERE qr_id = :qr_id
                        """),
                        {"token_hash": token_hash, "qr_id": existing["qr_id"]},
                    )
                    qr_id = existing["qr_id"]
                else:
                    result = connection.execute(
                        text("""
                            INSERT INTO qr_credentials
                                (exam_id, student_id, token_hash, is_active)
                            VALUES
                                (:exam_id, :student_id, :token_hash, 1)
                        """),
                        {
                            "exam_id": exam_id,
                            "student_id": student_id,
                            "token_hash": token_hash,
                        },
                    )
                    qr_id = result.lastrowid

                qr_image = create_qr_image(token)
                generated_codes.append({
                    "qr_id": qr_id,
                    "exam_id": exam_id,
                    "student_id": student_id,
                    "register_number": registration["register_number"],
                    "full_name": registration["full_name"],
                    "token": token,
                    "image_base64": qr_image,
                })

        return {
            "message": "QR codes generated successfully.",
            "exam_id": exam_id,
            "exam_name": exam["exam_name"],
            "total_generated": len(generated_codes),
            "qr_codes": generated_codes,
        }
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Unable to generate QR codes. Check backend logs.",
        )


@router.post("/verify")
def verify_qr_code(
    request: QRVerifyRequest,
    admin=Depends(require_role("ADMIN")),
):
    token = request.token.strip()

    if not token:
        raise HTTPException(
            status_code=400,
            detail="QR token cannot be empty.",
        )

    try:
        with engine.begin() as connection:
            credential = connection.execute(
                text("""
                    SELECT
                        q.qr_id,
                        q.exam_id,
                        q.student_id,
                        q.expires_at,
                        q.is_active,
                        s.register_number,
                        s.full_name,
                        e.exam_name,
                        e.subject,
                        e.mode
                    FROM qr_credentials q
                    JOIN students s ON s.student_id = q.student_id
                    JOIN exams e ON e.exam_id = q.exam_id
                    WHERE q.token_hash = :token_hash
                    LIMIT 1
                """),
                {"token_hash": hash_token(token)},
            ).mappings().first()

            if not credential or not credential["is_active"]:
                raise HTTPException(
                    status_code=401,
                    detail="Invalid or inactive QR code.",
                )

            expires_at = credential["expires_at"]
            if expires_at is not None and expires_at <= utc_now_naive():
                raise HTTPException(
                    status_code=401,
                    detail="This QR code has expired.",
                )

            exam_id = credential["exam_id"]
            student_id = credential["student_id"]

            attendance_result = connection.execute(
                text("""
                    INSERT IGNORE INTO attendance
                        (exam_id, student_id, verification_method)
                    VALUES
                        (:exam_id, :student_id, 'QR')
                """),
                {"exam_id": exam_id, "student_id": student_id},
            )
            attendance_recorded = attendance_result.rowcount == 1

            attendance = connection.execute(
                text("""
                    SELECT
                        attendance_id,
                        checked_in_at,
                        verification_method,
                        attendance_status
                    FROM attendance
                    WHERE exam_id = :exam_id
                      AND student_id = :student_id
                """),
                {"exam_id": exam_id, "student_id": student_id},
            ).mappings().first()

            seating = connection.execute(
                text("""
                    SELECT
                        r.room_name,
                        st.seat_number
                    FROM seating_assignments sa
                    JOIN rooms r ON r.room_id = sa.room_id
                    JOIN seats st ON st.seat_id = sa.seat_id
                    WHERE sa.exam_id = :exam_id
                      AND sa.student_id = :student_id
                    LIMIT 1
                """),
                {"exam_id": exam_id, "student_id": student_id},
            ).mappings().first()

        return {
            "valid": True,
            "message": (
                "QR verified and attendance recorded successfully."
                if attendance_recorded
                else "QR verified. Attendance was already recorded."
            ),
            "exam_id": exam_id,
            "exam_name": credential["exam_name"],
            "subject": credential["subject"],
            "mode": credential["mode"],
            "student_id": student_id,
            "register_number": credential["register_number"],
            "student_name": credential["full_name"],
            "room_name": seating["room_name"] if seating else None,
            "seat_number": seating["seat_number"] if seating else None,
            "attendance_recorded": attendance_recorded,
            "attendance_id": attendance["attendance_id"],
            "checked_in_at": attendance["checked_in_at"],
            "verification_method": attendance["verification_method"],
            "attendance_status": attendance["attendance_status"],
        }
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Unable to verify QR code or record attendance. Check backend logs.",
        )
