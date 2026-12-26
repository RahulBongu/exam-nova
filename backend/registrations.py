
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError, IntegrityError

from database import engine
from auth import require_role

router = APIRouter(
    prefix="/registrations",
    tags=["Exam Registrations"]
)


# Request model for creating a registration
class RegistrationCreate(BaseModel):
    exam_id: int = Field(gt=0)
    student_id: int = Field(gt=0)


# ADMIN: Retrieve all registrations
@router.get("/", dependencies=[Depends(require_role("ADMIN"))])
def get_registrations(exam_id: int | None = None):
    query = """
        SELECT
            er.registration_id,
            er.exam_id,
            e.exam_name,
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

            registrations = [
                dict(row._mapping)
                for row in result
            ]

            return {
                "count": len(registrations),
                "registrations": registrations
            }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not retrieve exam registrations"
        )


# STUDENT: Retrieve only their own examination registrations
@router.get("/student/me")
def get_my_registrations(
    current_user: dict = Depends(require_role("STUDENT"))
):
    student_id = current_user["student_id"]

    if student_id is None:
        raise HTTPException(
            status_code=403,
            detail="No student profile is linked to this account"
        )

    try:
        with engine.connect() as connection:
            result = connection.execute(
                text("""
                    SELECT
                        er.registration_id,
                        er.exam_id,
                        e.exam_name,
                        e.exam_date,
                        e.start_time,
                        e.end_time,
                        e.mode,
                        er.registered_at
                    FROM exam_registrations er
                    JOIN exams e
                        ON er.exam_id = e.exam_id
                    WHERE er.student_id = :student_id
                    ORDER BY e.exam_date, e.start_time
                """),
                {"student_id": student_id}
            )

            registrations = [
                dict(row._mapping)
                for row in result
            ]

            return {
                "student_id": student_id,
                "count": len(registrations),
                "registrations": registrations
            }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not retrieve your examination registrations"
        )


# ADMIN: Register a student for an examination
@router.post(
    "/",
    dependencies=[Depends(require_role("ADMIN"))]
)
def create_registration(registration: RegistrationCreate):
    try:
        with engine.begin() as connection:

            # Check whether the examination exists
            exam = connection.execute(
                text("""
                    SELECT exam_id
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": registration.exam_id}
            ).first()

            if not exam:
                raise HTTPException(
                    status_code=404,
                    detail="Examination not found"
                )

            # Check whether the student exists
            student = connection.execute(
                text("""
                    SELECT student_id
                    FROM students
                    WHERE student_id = :student_id
                """),
                {"student_id": registration.student_id}
            ).first()

            if not student:
                raise HTTPException(
                    status_code=404,
                    detail="Student not found"
                )

            # Prevent duplicate registrations
            existing = connection.execute(
                text("""
                    SELECT registration_id
                    FROM exam_registrations
                    WHERE exam_id = :exam_id
                    AND student_id = :student_id
                """),
                {
                    "exam_id": registration.exam_id,
                    "student_id": registration.student_id
                }
            ).first()

            if existing:
                raise HTTPException(
                    status_code=409,
                    detail="Student is already registered for this examination"
                )

            # Insert registration
            result = connection.execute(
                text("""
                    INSERT INTO exam_registrations (
                        exam_id,
                        student_id
                    )
                    VALUES (
                        :exam_id,
                        :student_id
                    )
                """),
                {
                    "exam_id": registration.exam_id,
                    "student_id": registration.student_id
                }
            )

            registration_id = result.lastrowid

            # Retrieve the newly created registration
            new_registration = connection.execute(
                text("""
                    SELECT
                        er.registration_id,
                        er.exam_id,
                        e.exam_name,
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
                    WHERE er.registration_id = :registration_id
                """),
                {"registration_id": registration_id}
            ).mappings().first()

            return {
                "message": "Student registered successfully",
                "registration": dict(new_registration)
            }

    except HTTPException:
        raise

    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail="This student is already registered for this examination"
        )

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not create exam registration"
        )


# ADMIN: Delete a registration
@router.delete(
    "/{registration_id}",
    dependencies=[Depends(require_role("ADMIN"))]
)
def delete_registration(registration_id: int):
    try:
        with engine.begin() as connection:
            result = connection.execute(
                text("""
                    DELETE FROM exam_registrations
                    WHERE registration_id = :registration_id
                """),
                {"registration_id": registration_id}
            )

            if result.rowcount == 0:
                raise HTTPException(
                    status_code=404,
                    detail="Registration not found"
                )

            return {
                "message": "Registration deleted successfully",
                "registration_id": registration_id
            }

    except HTTPException:
        raise

    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail=(
                "This registration cannot be deleted because related "
                "records (seating, attendance, QR codes or attempts) "
                "reference it."
            )
        )

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not delete exam registration"
        )
