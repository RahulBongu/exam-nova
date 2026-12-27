
import base64
import hashlib
import re
import secrets
import zipfile
from datetime import datetime, timezone
from io import BytesIO

import qrcode
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy import text

from database import engine
from auth import require_role

router = APIRouter(prefix="/qr", tags=["QR Codes"])


class QRVerifyRequest(BaseModel):
    token: str
    exam_id: int | None = None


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
        back_color="white"
    )

    image_buffer = BytesIO()
    image.save(image_buffer, format="PNG")

    return base64.b64encode(
        image_buffer.getvalue()
    ).decode("utf-8")


def safe_filename(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_-]+", "_", value or "").strip("_")
    return cleaned or "student"


def issue_qr_codes(connection, exam_id: int):
    """
    Issue a fresh QR token for every registered student of an exam.
    Existing credentials are rotated (old tokens stop working).
    Returns (exam_row, generated_codes).
    """

    exam = connection.execute(
        text("""
            SELECT exam_id, exam_name
            FROM exams
            WHERE exam_id = :exam_id
        """),
        {"exam_id": exam_id}
    ).mappings().first()

    if not exam:
        raise HTTPException(
            status_code=404,
            detail="Examination not found."
        )

    registrations = connection.execute(
        text("""
            SELECT
                er.student_id,
                s.register_number,
                s.full_name
            FROM exam_registrations er
            JOIN students s
                ON s.student_id = er.student_id
            WHERE er.exam_id = :exam_id
            ORDER BY er.student_id
        """),
        {"exam_id": exam_id}
    ).mappings().all()

    if not registrations:
        raise HTTPException(
            status_code=404,
            detail="No students are registered for this exam."
        )

    generated_codes = []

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
            {
                "exam_id": exam_id,
                "student_id": student_id
            }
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
                {
                    "token_hash": token_hash,
                    "qr_id": existing["qr_id"]
                }
            )

            qr_id = existing["qr_id"]

        else:

            result = connection.execute(
                text("""
                    INSERT INTO qr_credentials
                        (
                            exam_id,
                            student_id,
                            token_hash,
                            is_active
                        )
                    VALUES
                        (
                            :exam_id,
                            :student_id,
                            :token_hash,
                            1
                        )
                """),
                {
                    "exam_id": exam_id,
                    "student_id": student_id,
                    "token_hash": token_hash
                }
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
            "image_base64": qr_image
        })

    return exam, generated_codes


# --------------------------------------------------
# GENERATE QR CODES FOR REGISTERED STUDENTS
# ADMIN ONLY
# --------------------------------------------------

@router.post("/generate/{exam_id}")
def generate_qr_codes(
    exam_id: int,
    admin=Depends(require_role("ADMIN"))
):

    try:
        with engine.begin() as connection:

            exam, generated_codes = issue_qr_codes(connection, exam_id)

        return {
            "message": "QR codes generated successfully.",
            "exam_id": exam_id,
            "exam_name": exam["exam_name"],
            "total_generated": len(generated_codes),
            "qr_codes": generated_codes
        }

    except HTTPException:
        raise

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Unable to generate QR codes. Check backend logs."
        )


# --------------------------------------------------
# LIST QR CREDENTIALS FOR AN EXAM (METADATA ONLY)
# ADMIN ONLY
# --------------------------------------------------

@router.get("/{exam_id}")
def get_qr_codes(
    exam_id: int,
    admin=Depends(require_role("ADMIN"))
):
    try:
        with engine.connect() as connection:

            exam = connection.execute(
                text("""
                    SELECT exam_id, exam_name
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": exam_id}
            ).mappings().first()

            if not exam:
                raise HTTPException(
                    status_code=404,
                    detail="Examination not found."
                )

            rows = connection.execute(
                text("""
                    SELECT
                        qc.qr_id,
                        qc.exam_id,
                        qc.student_id,
                        s.register_number,
                        s.full_name,
                        qc.is_active,
                        qc.expires_at
                    FROM qr_credentials qc
                    JOIN students s
                        ON s.student_id = qc.student_id
                    WHERE qc.exam_id = :exam_id
                    ORDER BY s.register_number
                """),
                {"exam_id": exam_id}
            ).mappings().all()

        qr_codes = [dict(row) for row in rows]

        return {
            "message": "QR codes retrieved successfully.",
            "exam_id": exam_id,
            "exam_name": exam["exam_name"],
            "count": len(qr_codes),
            "qr_codes": qr_codes
        }

    except HTTPException:
        raise

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Unable to retrieve QR codes. Check backend logs."
        )


# --------------------------------------------------
# DOWNLOAD QR CODES AS A ZIP OF PNGs
# Regenerates (rotates) tokens, then zips fresh images.
# ADMIN ONLY
# --------------------------------------------------

@router.get("/download/{exam_id}")
def download_qr_codes(
    exam_id: int,
    admin=Depends(require_role("ADMIN"))
):
    try:
        with engine.begin() as connection:

            exam, generated_codes = issue_qr_codes(connection, exam_id)

        zip_buffer = BytesIO()

        with zipfile.ZipFile(zip_buffer, "w", zipfile.ZIP_DEFLATED) as archive:
            for code in generated_codes:
                filename = (
                    f"{safe_filename(code['register_number'])}_"
                    f"{safe_filename(code['full_name'])}.png"
                )
                png_bytes = base64.b64decode(code["image_base64"])
                archive.writestr(filename, png_bytes)

        zip_buffer.seek(0)

        return Response(
            content=zip_buffer.getvalue(),
            media_type="application/zip",
            headers={
                "Content-Disposition": (
                    f'attachment; filename="examnova-qr-{exam_id}.zip"'
                )
            }
        )

    except HTTPException:
        raise

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Unable to download QR codes. Check backend logs."
        )


# --------------------------------------------------
# VERIFY QR TOKEN AND RECORD ATTENDANCE
# ADMIN ONLY
# --------------------------------------------------

@router.post("/verify")
def verify_qr_code(
    request: QRVerifyRequest,
    admin=Depends(require_role("ADMIN"))
):

    token = request.token.strip()

    if not token:
        raise HTTPException(
            status_code=400,
            detail="QR token cannot be empty."
        )

    try:
        with engine.begin() as connection:

            credential = connection.execute(
                text("""
                    SELECT
                        qr_id,
                        exam_id,
                        student_id,
                        expires_at,
                        is_active
                    FROM qr_credentials
                    WHERE token_hash = :token_hash
                    LIMIT 1
                """),
                {
                    "token_hash": hash_token(token)
                }
            ).mappings().first()

            if not credential or not credential["is_active"]:
                raise HTTPException(
                    status_code=401,
                    detail="Invalid or inactive QR code."
                )

            expires_at = credential["expires_at"]
            now_utc = datetime.now(timezone.utc).replace(tzinfo=None)

            if expires_at is not None and expires_at <= now_utc:
                raise HTTPException(
                    status_code=401,
                    detail="This QR code has expired."
                )

            exam_id = credential["exam_id"]
            student_id = credential["student_id"]

            if request.exam_id is not None and int(exam_id) != int(request.exam_id):
                raise HTTPException(
                    status_code=400,
                    detail="This QR code belongs to a different examination."
                )

            attendance_result = connection.execute(
                text("""
                    INSERT IGNORE INTO attendance
                        (
                            exam_id,
                            student_id,
                            verification_method
                        )
                    VALUES
                        (
                            :exam_id,
                            :student_id,
                            'QR'
                        )
                """),
                {
                    "exam_id": exam_id,
                    "student_id": student_id
                }
            )

            attendance_recorded = (
                attendance_result.rowcount == 1
            )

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
                {
                    "exam_id": exam_id,
                    "student_id": student_id
                }
            ).mappings().first()

        return {
            "valid": True,
            "message": (
                "QR verified and attendance recorded successfully."
                if attendance_recorded
                else "QR verified. Attendance was already recorded."
            ),
            "exam_id": exam_id,
            "student_id": student_id,
            "attendance_recorded": attendance_recorded,
            "attendance_id": attendance["attendance_id"],
            "checked_in_at": attendance["checked_in_at"],
            "verification_method": attendance["verification_method"],
            "attendance_status": attendance["attendance_status"]
        }

    except HTTPException:
        raise

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Unable to verify QR code or record attendance. Check backend logs."
        )
