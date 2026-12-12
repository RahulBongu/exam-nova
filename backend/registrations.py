from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from auth import require_role
from database import engine

router = APIRouter(
    prefix="/registrations",
    tags=["Exam Registrations"],
)


class RegistrationCreate(BaseModel):
    exam_id: int = Field(gt=0)
    student_id: int = Field(gt=0)


class BulkRegistrationCreate(BaseModel):
    exam_id: int = Field(gt=0)
    student_ids: list[int] = Field(min_length=1)


@router.get("/", dependencies=[Depends(require_role("ADMIN"))])
def get_registrations(exam_id: int | None = None):
    query = """
        SELECT
            er.registration_id,
            er.exam_id,
            e.exam_name,
            e.subject,
            e.mode,
            s.student_id,
            s.register_number,
            s.full_name,
            s.email,
            er.registered_at
        FROM exam_registrations er
        JOIN exams e
            ON er.exam_id = e.exam_id
        JOIN students s
            ON er.student_id = s.student_id
    """

    params = {}
    if exam_id is not None:
        query += " WHERE er.exam_id = :exam_id"
        params["exam_id"] = exam_id

    query += " ORDER BY er.exam_id, s.register_number"

    try:
        with engine.connect() as connection:
            result = connection.execute(text(query), params)
            registrations = [dict(row._mapping) for row in result]
            return {
                "count": len(registrations),
                "registrations": registrations,
            }
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not retrieve exam registrations",
        )


@router.get("/student/me")
def get_my_registrations(
    current_user: dict = Depends(require_role("STUDENT")),
):
    student_id = current_user["student_id"]

    if student_id is None:
        raise HTTPException(
            status_code=403,
            detail="No student profile is linked to this account",
        )

    try:
        with engine.connect() as connection:
            result = connection.execute(
                text("""
                    SELECT
                        er.registration_id,
                        er.exam_id,
                        e.exam_name,
                        e.subject,
                        e.exam_date,
                        e.start_time,
                        e.end_time,
                        e.mode,
                        COALESCE(e.results_published, 0) AS results_published,
                        er.registered_at,
                        ea.attempt_id,
                        COALESCE(ea.status, 'NOT_STARTED') AS attempt_status,
                        CASE
                            WHEN COALESCE(e.results_published, 0) = 1 THEN ea.score
                            ELSE NULL
                        END AS score,
                        CASE
                            WHEN COALESCE(e.results_published, 0) = 1 THEN ea.total_marks
                            ELSE NULL
                        END AS total_marks,
                        r.room_name,
                        st.seat_number,
                        COALESCE(att.attendance_status, 'ABSENT') AS attendance_status
                    FROM exam_registrations er
                    JOIN exams e
                        ON er.exam_id = e.exam_id
                    LEFT JOIN (
                        SELECT ea1.*
                        FROM exam_attempts ea1
                        INNER JOIN (
                            SELECT exam_id, student_id, MAX(attempt_id) AS latest_attempt_id
                            FROM exam_attempts
                            GROUP BY exam_id, student_id
                        ) latest
                            ON latest.latest_attempt_id = ea1.attempt_id
                    ) ea
                        ON ea.exam_id = er.exam_id
                        AND ea.student_id = er.student_id
                    LEFT JOIN seating_assignments sa
                        ON sa.exam_id = er.exam_id
                        AND sa.student_id = er.student_id
                    LEFT JOIN rooms r
                        ON r.room_id = sa.room_id
                    LEFT JOIN seats st
                        ON st.seat_id = sa.seat_id
                    LEFT JOIN attendance att
                        ON att.exam_id = er.exam_id
                        AND att.student_id = er.student_id
                    WHERE er.student_id = :student_id
                    ORDER BY e.exam_date, e.start_time
                """),
                {"student_id": student_id},
            )

            registrations = [dict(row._mapping) for row in result]
            return {
                "student_id": student_id,
                "count": len(registrations),
                "registrations": registrations,
            }
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not retrieve your examination registrations",
        )


@router.post(
    "/",
    dependencies=[Depends(require_role("ADMIN"))],
)
def create_registration(registration: RegistrationCreate):
    try:
        with engine.begin() as connection:
            exam = connection.execute(
                text("SELECT exam_id FROM exams WHERE exam_id = :exam_id"),
                {"exam_id": registration.exam_id},
            ).first()
            if not exam:
                raise HTTPException(status_code=404, detail="Examination not found")

            student = connection.execute(
                text("SELECT student_id FROM students WHERE student_id = :student_id"),
                {"student_id": registration.student_id},
            ).first()
            if not student:
                raise HTTPException(status_code=404, detail="Student not found")

            existing = connection.execute(
                text("""
                    SELECT registration_id
                    FROM exam_registrations
                    WHERE exam_id = :exam_id AND student_id = :student_id
                """),
                {"exam_id": registration.exam_id, "student_id": registration.student_id},
            ).first()
            if existing:
                raise HTTPException(
                    status_code=409,
                    detail="Student is already registered for this examination",
                )

            result = connection.execute(
                text("""
                    INSERT INTO exam_registrations (exam_id, student_id)
                    VALUES (:exam_id, :student_id)
                """),
                {"exam_id": registration.exam_id, "student_id": registration.student_id},
            )
            registration_id = result.lastrowid

            new_registration = connection.execute(
                text("""
                    SELECT
                        er.registration_id,
                        er.exam_id,
                        e.exam_name,
                        e.subject,
                        e.mode,
                        s.student_id,
                        s.register_number,
                        s.full_name,
                        s.email,
                        er.registered_at
                    FROM exam_registrations er
                    JOIN exams e ON er.exam_id = e.exam_id
                    JOIN students s ON er.student_id = s.student_id
                    WHERE er.registration_id = :registration_id
                """),
                {"registration_id": registration_id},
            ).mappings().first()

            return {
                "message": "Student registered successfully",
                "registration": dict(new_registration),
            }
    except HTTPException:
        raise
    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail="This student is already registered for this examination",
        )
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not create exam registration",
        )


@router.post(
    "/bulk",
    dependencies=[Depends(require_role("ADMIN"))],
)
def bulk_create_registrations(payload: BulkRegistrationCreate):
    unique_student_ids = list(dict.fromkeys(id_ for id_ in payload.student_ids if id_ > 0))
    if not unique_student_ids:
        raise HTTPException(status_code=400, detail="Select at least one valid student")

    try:
        with engine.begin() as connection:
            exam = connection.execute(
                text("SELECT exam_id, exam_name FROM exams WHERE exam_id = :exam_id"),
                {"exam_id": payload.exam_id},
            ).mappings().first()
            if not exam:
                raise HTTPException(status_code=404, detail="Examination not found")

            created_count = 0
            skipped_count = 0

            for student_id in unique_student_ids:
                student_exists = connection.execute(
                    text("SELECT student_id FROM students WHERE student_id = :student_id"),
                    {"student_id": student_id},
                ).first()
                if not student_exists:
                    skipped_count += 1
                    continue

                already_registered = connection.execute(
                    text("""
                        SELECT registration_id
                        FROM exam_registrations
                        WHERE exam_id = :exam_id AND student_id = :student_id
                    """),
                    {"exam_id": payload.exam_id, "student_id": student_id},
                ).first()
                if already_registered:
                    skipped_count += 1
                    continue

                connection.execute(
                    text("""
                        INSERT INTO exam_registrations (exam_id, student_id)
                        VALUES (:exam_id, :student_id)
                    """),
                    {"exam_id": payload.exam_id, "student_id": student_id},
                )
                created_count += 1

        return {
            "message": f"Registered {created_count} student(s) ({skipped_count} skipped).",
            "exam_id": payload.exam_id,
            "created_count": created_count,
            "skipped_count": skipped_count,
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not complete bulk exam registration",
        )


@router.delete(
    "/{registration_id}",
    dependencies=[Depends(require_role("ADMIN"))],
)
def delete_registration(registration_id: int):
    if registration_id <= 0:
        raise HTTPException(status_code=400, detail="Invalid registration ID")

    try:
        with engine.begin() as connection:
            reg = connection.execute(
                text("""
                    SELECT registration_id, exam_id, student_id
                    FROM exam_registrations
                    WHERE registration_id = :registration_id
                """),
                {"registration_id": registration_id},
            ).mappings().first()

            if not reg:
                raise HTTPException(status_code=404, detail="Registration not found")

            has_attempt = connection.execute(
                text("""
                    SELECT attempt_id
                    FROM exam_attempts
                    WHERE exam_id = :exam_id AND student_id = :student_id
                    LIMIT 1
                """),
                {"exam_id": reg["exam_id"], "student_id": reg["student_id"]},
            ).first()

            has_attendance = connection.execute(
                text("""
                    SELECT attendance_id
                    FROM attendance
                    WHERE exam_id = :exam_id AND student_id = :student_id
                    LIMIT 1
                """),
                {"exam_id": reg["exam_id"], "student_id": reg["student_id"]},
            ).first()

            if has_attempt or has_attendance:
                raise HTTPException(
                    status_code=409,
                    detail="Cannot remove registration because attendance or exam attempt records exist",
                )

            connection.execute(
                text("""
                    DELETE FROM seating_assignments
                    WHERE exam_id = :exam_id AND student_id = :student_id
                """),
                {"exam_id": reg["exam_id"], "student_id": reg["student_id"]},
            )
            connection.execute(
                text("DELETE FROM exam_registrations WHERE registration_id = :registration_id"),
                {"registration_id": registration_id},
            )

        return {
            "message": "Registration removed successfully",
            "registration_id": registration_id,
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not delete registration",
        )
