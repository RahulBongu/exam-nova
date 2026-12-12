import re
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from auth import password_hash, require_role
from database import engine

router = APIRouter(
    prefix="/students",
    tags=["Students"],
)

TEMPORARY_PASSWORD_VALIDITY_DAYS = 7


def utc_now_naive():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def normalize_optional_email(email: str | None) -> str | None:
    if email is None:
        return None
    cleaned = email.strip().lower()
    if not cleaned:
        return None
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", cleaned):
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid email address",
        )
    return cleaned


class StudentCreate(BaseModel):
    register_number: str = Field(min_length=1, max_length=30)
    full_name: str = Field(min_length=2, max_length=100)
    email: str | None = Field(default=None, max_length=150)


class StudentUpdate(BaseModel):
    register_number: str = Field(min_length=1, max_length=30)
    full_name: str = Field(min_length=2, max_length=100)
    email: str | None = Field(default=None, max_length=150)


@router.post(
    "/",
    dependencies=[Depends(require_role("ADMIN"))],
)
def create_student(student: StudentCreate):
    register_number = student.register_number.strip()
    full_name = student.full_name.strip()
    email = normalize_optional_email(student.email)

    if not register_number or len(full_name) < 2:
        raise HTTPException(
            status_code=400,
            detail="Register number and a valid full name are required",
        )

    username_base = (
        re.sub(r"[^a-zA-Z0-9_]", "_", register_number)
        .strip("_")
        .lower()
        or "student"
    )
    username_base = f"student_{username_base}"

    temporary_password = secrets.token_urlsafe(12)
    hashed_password = password_hash.hash(temporary_password)
    expiry = utc_now_naive() + timedelta(days=TEMPORARY_PASSWORD_VALIDITY_DAYS)

    try:
        with engine.begin() as connection:
            existing_student = connection.execute(
                text("""
                    SELECT student_id
                    FROM students
                    WHERE register_number = :register_number
                    LIMIT 1
                """),
                {"register_number": register_number},
            ).first()

            if existing_student:
                raise HTTPException(
                    status_code=409,
                    detail="This register number already exists",
                )

            if email:
                existing_student_email = connection.execute(
                    text("""
                        SELECT student_id
                        FROM students
                        WHERE LOWER(email) = :email
                        LIMIT 1
                    """),
                    {"email": email},
                ).first()

                existing_user_email = connection.execute(
                    text("""
                        SELECT user_id
                        FROM users
                        WHERE LOWER(email) = :email
                        LIMIT 1
                    """),
                    {"email": email},
                ).first()

                if existing_student_email or existing_user_email:
                    raise HTTPException(
                        status_code=409,
                        detail="This email address is already registered",
                    )

            username = username_base
            suffix = 1
            while connection.execute(
                text("""
                    SELECT user_id
                    FROM users
                    WHERE username = :username
                    LIMIT 1
                """),
                {"username": username},
            ).first():
                username = f"{username_base}_{suffix}"
                suffix += 1

            student_result = connection.execute(
                text("""
                    INSERT INTO students (
                        register_number,
                        full_name,
                        email
                    )
                    VALUES (
                        :register_number,
                        :full_name,
                        :email
                    )
                """),
                {
                    "register_number": register_number,
                    "full_name": full_name,
                    "email": email,
                },
            )
            student_id = student_result.lastrowid

            connection.execute(
                text("""
                    INSERT INTO users (
                        username,
                        password_hash,
                        role,
                        student_id,
                        full_name,
                        email,
                        must_change_password,
                        temporary_password_expires_at,
                        token_version
                    )
                    VALUES (
                        :username,
                        :password_hash,
                        'STUDENT',
                        :student_id,
                        :full_name,
                        :email,
                        1,
                        :expiry,
                        0
                    )
                """),
                {
                    "username": username,
                    "password_hash": hashed_password,
                    "student_id": student_id,
                    "full_name": full_name,
                    "email": email,
                    "expiry": expiry,
                },
            )

            return {
                "message": "Student and login account created successfully",
                "student": {
                    "student_id": student_id,
                    "register_number": register_number,
                    "full_name": full_name,
                    "email": email,
                    "username": username,
                },
                "login_credentials": {
                    "username": username,
                    "temporary_password": temporary_password,
                    "expires_in_days": TEMPORARY_PASSWORD_VALIDITY_DAYS,
                },
            }

    except HTTPException:
        raise
    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail="A student with these details or username already exists",
        )
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not create the student account",
        )


@router.get(
    "/",
    dependencies=[Depends(require_role("ADMIN"))],
)
def get_students():
    try:
        with engine.connect() as connection:
            result = connection.execute(
                text("""
                    SELECT
                        s.student_id,
                        s.register_number,
                        s.full_name,
                        s.email,
                        u.username,
                        COALESCE(u.must_change_password, 0) AS must_change_password,
                        COUNT(DISTINCT er.registration_id) AS registered_exams
                    FROM students s
                    LEFT JOIN users u
                        ON u.student_id = s.student_id
                        AND u.role = 'STUDENT'
                    LEFT JOIN exam_registrations er
                        ON er.student_id = s.student_id
                    GROUP BY
                        s.student_id,
                        s.register_number,
                        s.full_name,
                        s.email,
                        u.username,
                        u.must_change_password
                    ORDER BY s.student_id
                """)
            )

            students = [dict(row._mapping) for row in result]
            return {
                "count": len(students),
                "students": students,
            }
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not retrieve students from the database",
        )


@router.put(
    "/{student_id}",
    dependencies=[Depends(require_role("ADMIN"))],
)
def update_student(student_id: int, student: StudentUpdate):
    if student_id <= 0:
        raise HTTPException(status_code=400, detail="Invalid student ID")

    register_number = student.register_number.strip()
    full_name = student.full_name.strip()
    email = normalize_optional_email(student.email)

    if not register_number or len(full_name) < 2:
        raise HTTPException(
            status_code=400,
            detail="Register number and a valid full name are required",
        )

    try:
        with engine.begin() as connection:
            existing = connection.execute(
                text("""
                    SELECT student_id
                    FROM students
                    WHERE student_id = :student_id
                """),
                {"student_id": student_id},
            ).first()

            if not existing:
                raise HTTPException(status_code=404, detail="Student not found")

            duplicate_reg = connection.execute(
                text("""
                    SELECT student_id
                    FROM students
                    WHERE register_number = :register_number
                      AND student_id != :student_id
                    LIMIT 1
                """),
                {"register_number": register_number, "student_id": student_id},
            ).first()

            if duplicate_reg:
                raise HTTPException(
                    status_code=409,
                    detail="Another student already uses this register number",
                )

            if email:
                duplicate_email = connection.execute(
                    text("""
                        SELECT student_id
                        FROM students
                        WHERE LOWER(email) = :email
                          AND student_id != :student_id
                        LIMIT 1
                    """),
                    {"email": email, "student_id": student_id},
                ).first()

                duplicate_user_email = connection.execute(
                    text("""
                        SELECT user_id
                        FROM users
                        WHERE LOWER(email) = :email
                          AND (student_id IS NULL OR student_id != :student_id)
                        LIMIT 1
                    """),
                    {"email": email, "student_id": student_id},
                ).first()

                if duplicate_email or duplicate_user_email:
                    raise HTTPException(
                        status_code=409,
                        detail="This email address is already registered",
                    )

            connection.execute(
                text("""
                    UPDATE students
                    SET
                        register_number = :register_number,
                        full_name = :full_name,
                        email = :email
                    WHERE student_id = :student_id
                """),
                {
                    "register_number": register_number,
                    "full_name": full_name,
                    "email": email,
                    "student_id": student_id,
                },
            )

            connection.execute(
                text("""
                    UPDATE users
                    SET
                        full_name = :full_name,
                        email = :email
                    WHERE student_id = :student_id
                      AND role = 'STUDENT'
                """),
                {
                    "full_name": full_name,
                    "email": email,
                    "student_id": student_id,
                },
            )

            updated = connection.execute(
                text("""
                    SELECT student_id, register_number, full_name, email
                    FROM students
                    WHERE student_id = :student_id
                """),
                {"student_id": student_id},
            ).mappings().first()

        return {
            "message": "Student updated successfully",
            "student": dict(updated),
        }
    except HTTPException:
        raise
    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail="A student with these details already exists",
        )
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not update the student record",
        )


@router.delete(
    "/{student_id}",
    dependencies=[Depends(require_role("ADMIN"))],
)
def delete_student(student_id: int):
    if student_id <= 0:
        raise HTTPException(status_code=400, detail="Invalid student ID")

    try:
        with engine.begin() as connection:
            existing = connection.execute(
                text("SELECT student_id FROM students WHERE student_id = :student_id"),
                {"student_id": student_id},
            ).first()

            if not existing:
                raise HTTPException(status_code=404, detail="Student not found")

            has_registrations = connection.execute(
                text("""
                    SELECT registration_id
                    FROM exam_registrations
                    WHERE student_id = :student_id
                    LIMIT 1
                """),
                {"student_id": student_id},
            ).first()

            has_attempts = connection.execute(
                text("""
                    SELECT attempt_id
                    FROM exam_attempts
                    WHERE student_id = :student_id
                    LIMIT 1
                """),
                {"student_id": student_id},
            ).first()

            if has_registrations or has_attempts:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        "Cannot delete student because they have existing "
                        "exam registrations or examination attempts."
                    ),
                )

            connection.execute(
                text("DELETE FROM users WHERE student_id = :student_id"),
                {"student_id": student_id},
            )
            connection.execute(
                text("DELETE FROM students WHERE student_id = :student_id"),
                {"student_id": student_id},
            )

        return {
            "message": "Student deleted successfully",
            "student_id": student_id,
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not delete the student record",
        )


@router.get("/me")
def get_my_profile(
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
                        student_id,
                        register_number,
                        full_name,
                        email
                    FROM students
                    WHERE student_id = :student_id
                    LIMIT 1
                """),
                {"student_id": student_id},
            ).mappings().first()

            if not result:
                raise HTTPException(
                    status_code=404,
                    detail="Student profile not found",
                )

            return {
                "student": dict(result),
                "username": current_user["username"],
                "role": current_user["role"],
            }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not retrieve your student profile",
        )
