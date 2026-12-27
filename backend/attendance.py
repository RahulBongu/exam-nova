
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from database import engine
from auth import get_current_user, require_role


router = APIRouter(
    prefix="/attendance",
    tags=["Attendance"]
)


class ManualAttendanceRequest(BaseModel):
    exam_id: int = Field(gt=0)
    student_id: int = Field(gt=0)


class AttendanceCorrectionRequest(BaseModel):
    attendance_status: Literal["PRESENT", "ABSENT"]


# ======================================
# GET ALL ATTENDANCE RECORDS
# ADMIN ONLY
# ======================================

@router.get("/")
def get_attendance(
    exam_id: int | None = None,
    admin=Depends(require_role("ADMIN"))
):
    try:
        with engine.connect() as connection:

            query = """
                SELECT
                    attendance_id,
                    exam_id,
                    student_id,
                    checked_in_at,
                    verification_method,
                    attendance_status
                FROM attendance
            """

            parameters = {}

            if exam_id is not None:
                query += " WHERE exam_id = :exam_id"
                parameters["exam_id"] = exam_id

            query += " ORDER BY checked_in_at DESC"

            records = connection.execute(
                text(query),
                parameters
            ).mappings().all()

        return {
            "total_records": len(records),
            "attendance": [dict(record) for record in records]
        }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Unable to retrieve attendance records."
        )


# ======================================
# SHARED STUDENT ATTENDANCE QUERY HELPER
# ======================================

def _fetch_student_attendance(student_id: int, include_unrecorded_as_absent: bool):
    with engine.connect() as connection:
        student = connection.execute(
            text("""
                SELECT
                    student_id,
                    register_number,
                    full_name,
                    email
                FROM students
                WHERE student_id = :student_id
            """),
            {"student_id": student_id}
        ).mappings().first()

        if student is None:
            raise HTTPException(
                status_code=404,
                detail="Student not found."
            )

        records = connection.execute(
            text("""
                SELECT
                    er.registration_id,
                    e.exam_id,
                    e.exam_name,
                    e.subject,
                    e.exam_date,
                    e.start_time,
                    e.end_time,
                    e.mode,
                    r.room_name,
                    st.seat_number,
                    a.attendance_id,
                    a.attendance_status AS recorded_status,
                    COALESCE(
                        a.attendance_status,
                        'ABSENT'
                    ) AS attendance_status,
                    a.checked_in_at,
                    a.verification_method
                FROM exam_registrations er
                INNER JOIN exams e
                    ON er.exam_id = e.exam_id
                LEFT JOIN seating_assignments sa
                    ON sa.exam_id = er.exam_id
                    AND sa.student_id = er.student_id
                LEFT JOIN rooms r
                    ON r.room_id = sa.room_id
                LEFT JOIN seats st
                    ON st.seat_id = sa.seat_id
                    AND st.room_id = sa.room_id
                LEFT JOIN attendance a
                    ON a.exam_id = er.exam_id
                    AND a.student_id = er.student_id
                WHERE er.student_id = :student_id
                ORDER BY e.exam_date DESC, e.exam_id DESC
            """),
            {"student_id": student_id}
        ).mappings().all()

    history = []
    present_count = 0
    absent_count = 0
    recorded_count = 0

    for record in records:
        row = dict(record)
        recorded_status = row.pop("recorded_status")
        if recorded_status is not None:
            recorded_count += 1
            if recorded_status == "PRESENT":
                present_count += 1
            elif recorded_status == "ABSENT":
                absent_count += 1
        if not include_unrecorded_as_absent:
            row["attendance_status"] = recorded_status or "NOT_RECORDED"
        history.append(row)

    total_registered = len(history)

    if include_unrecorded_as_absent:
        legacy_absent = total_registered - present_count
        legacy_pct = (
            round((present_count / total_registered) * 100, 2)
            if total_registered > 0
            else 0.0
        )
        return {
            "student": dict(student),
            "summary": {
                "total_examinations": total_registered,
                "present": present_count,
                "absent": legacy_absent,
                "attendance_percentage": legacy_pct,
                "recorded_sessions": recorded_count,
                "unrecorded": total_registered - recorded_count,
            },
            "attendance_history": history,
        }

    unrecorded_count = total_registered - recorded_count
    attendance_percentage = (
        round((present_count / recorded_count) * 100, 2)
        if recorded_count > 0
        else None
    )

    return {
        "student": dict(student),
        "summary": {
            "total_examinations": total_registered,
            "recorded_sessions": recorded_count,
            "present": present_count,
            "absent": absent_count,
            "unrecorded": unrecorded_count,
            "attendance_percentage": attendance_percentage,
        },
        "attendance_history": history,
    }


# ======================================
# STUDENT: OWN ATTENDANCE HISTORY
# Identity derived strictly from session
# ======================================

@router.get("/student/me")
def get_my_attendance_history(
    current_user=Depends(require_role("STUDENT"))
):
    student_id = current_user.get("student_id")
    if student_id is None:
        raise HTTPException(
            status_code=403,
            detail="Your account is not linked to a student record."
        )

    try:
        return _fetch_student_attendance(
            student_id,
            include_unrecorded_as_absent=False,
        )
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Unable to retrieve your attendance history."
        )


# ======================================
# STUDENT-WISE ATTENDANCE HISTORY
# ADMIN: ANY STUDENT
# STUDENT: OWN RECORDS ONLY
# ======================================

@router.get("/student/{student_id}")
def get_student_attendance_history(
    student_id: int,
    current_user=Depends(get_current_user)
):

    if current_user.get("must_change_password"):
        raise HTTPException(
            status_code=403,
            detail=(
                "You must change your temporary password "
                "before accessing this resource."
            )
        )

    if current_user.get("role") not in ("ADMIN", "SUPER_ADMIN", "STUDENT"):
        raise HTTPException(
            status_code=403,
            detail="You do not have permission to access this resource."
        )

    if student_id <= 0:
        raise HTTPException(
            status_code=400,
            detail="Invalid student ID."
        )

    # Students can only access their own attendance.
    if current_user["role"] == "STUDENT":
        if current_user["student_id"] is None:
            raise HTTPException(
                status_code=403,
                detail="Your account is not linked to a student record."
            )

        if current_user["student_id"] != student_id:
            raise HTTPException(
                status_code=403,
                detail="You can only access your own attendance history."
            )

    try:
        return _fetch_student_attendance(
            student_id,
            include_unrecorded_as_absent=True,
        )
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Unable to retrieve student attendance history."
        )


# ======================================
# MANUAL ATTENDANCE
# ADMIN ONLY
# ======================================

@router.post("/manual")
def mark_manual_attendance(
    request: ManualAttendanceRequest,
    admin=Depends(require_role("ADMIN"))
):
    try:
        with engine.begin() as connection:

            registration = connection.execute(
                text("""
                    SELECT exam_id, student_id
                    FROM exam_registrations
                    WHERE exam_id = :exam_id
                    AND student_id = :student_id
                """),
                {
                    "exam_id": request.exam_id,
                    "student_id": request.student_id
                }
            ).first()

            if registration is None:
                raise HTTPException(
                    status_code=404,
                    detail="Student is not registered for this examination."
                )

            existing = connection.execute(
                text("""
                    SELECT attendance_id
                    FROM attendance
                    WHERE exam_id = :exam_id
                    AND student_id = :student_id
                """),
                {
                    "exam_id": request.exam_id,
                    "student_id": request.student_id
                }
            ).first()

            if existing is not None:
                raise HTTPException(
                    status_code=409,
                    detail="Attendance has already been recorded for this student."
                )

            connection.execute(
                text("""
                    INSERT INTO attendance (
                        exam_id,
                        student_id,
                        checked_in_at,
                        verification_method,
                        attendance_status
                    )
                    VALUES (
                        :exam_id,
                        :student_id,
                        CURRENT_TIMESTAMP,
                        'MANUAL',
                        'PRESENT'
                    )
                """),
                {
                    "exam_id": request.exam_id,
                    "student_id": request.student_id
                }
            )

            record = connection.execute(
                text("""
                    SELECT
                        attendance_id,
                        exam_id,
                        student_id,
                        checked_in_at,
                        verification_method,
                        attendance_status
                    FROM attendance
                    WHERE exam_id = :exam_id
                    AND student_id = :student_id
                """),
                {
                    "exam_id": request.exam_id,
                    "student_id": request.student_id
                }
            ).mappings().one()

        return {
            "message": "Manual attendance recorded successfully.",
            "attendance": dict(record)
        }

    except HTTPException:
        raise

    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail="Attendance already exists or the registration is invalid."
        )

    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Unable to record manual attendance."
        )


# ======================================
# CORRECT ATTENDANCE
# ADMIN ONLY
# ======================================

@router.put("/manual/{attendance_id}")
def correct_manual_attendance(
    attendance_id: int,
    request: AttendanceCorrectionRequest,
    admin=Depends(require_role("ADMIN"))
):
    if attendance_id <= 0:
        raise HTTPException(
            status_code=400,
            detail="Invalid attendance ID."
        )

    try:
        with engine.begin() as connection:

            existing = connection.execute(
                text("""
                    SELECT attendance_id
                    FROM attendance
                    WHERE attendance_id = :attendance_id
                """),
                {"attendance_id": attendance_id}
            ).first()

            if existing is None:
                raise HTTPException(
                    status_code=404,
                    detail="Attendance record not found."
                )

            if request.attendance_status == "PRESENT":
                connection.execute(
                    text("""
                        UPDATE attendance
                        SET
                            attendance_status = 'PRESENT',
                            checked_in_at = CURRENT_TIMESTAMP,
                            verification_method = 'MANUAL'
                        WHERE attendance_id = :attendance_id
                    """),
                    {"attendance_id": attendance_id}
                )

            else:
                connection.execute(
                    text("""
                        UPDATE attendance
                        SET
                            attendance_status = 'ABSENT',
                            checked_in_at = NULL,
                            verification_method = 'MANUAL'
                        WHERE attendance_id = :attendance_id
                    """),
                    {"attendance_id": attendance_id}
                )

            updated_record = connection.execute(
                text("""
                    SELECT
                        attendance_id,
                        exam_id,
                        student_id,
                        checked_in_at,
                        verification_method,
                        attendance_status
                    FROM attendance
                    WHERE attendance_id = :attendance_id
                """),
                {"attendance_id": attendance_id}
            ).mappings().one()

        return {
            "message": "Attendance status updated successfully.",
            "attendance": dict(updated_record)
        }

    except HTTPException:
        raise

    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Unable to update attendance status."
        )
