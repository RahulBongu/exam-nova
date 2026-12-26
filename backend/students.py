
import re
import secrets

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError, IntegrityError

from fastapi import (
    APIRouter,
    HTTPException,
    Depends,
)

from pydantic import BaseModel, Field

from database import engine
from auth import (
    get_current_user,
    require_role,
    password_hash,
)


router = APIRouter(
    prefix="/students",
    tags=["Students"]
)


# ==================================================
# 1. STUDENT CREATION REQUEST MODEL
# ==================================================

class StudentCreate(BaseModel):

    register_number: str = Field(
        min_length=1,
        max_length=30
    )

    full_name: str = Field(
        min_length=2,
        max_length=100
    )

    email: str | None = Field(
        default=None,
        max_length=150
    )


# ==================================================
# 2. ADMIN: CREATE NEW STUDENT AND LOGIN ACCOUNT
# ==================================================

@router.post(
    "/",
    dependencies=[Depends(require_role("ADMIN"))]
)
def create_student(student: StudentCreate):

    register_number = student.register_number.strip()
    full_name = student.full_name.strip()
    email = student.email.strip() if student.email else None

    if not register_number or not full_name:
        raise HTTPException(
            status_code=400,
            detail="Register number and full name are required"
        )

    if email == "":
        email = None

    # Generate a username based on the register number.

    username_base = re.sub(
        r"[^a-zA-Z0-9_]",
        "_",
        register_number
    ).strip("_").lower()

    if not username_base:
        username_base = "student"

    username_base = f"student_{username_base}"

    temporary_password = secrets.token_urlsafe(12)

    hashed_password = password_hash.hash(
        temporary_password
    )

    try:

        with engine.begin() as connection:

            # Check duplicate register number.

            existing_student = connection.execute(
                text("""
                    SELECT student_id
                    FROM students
                    WHERE register_number = :register_number
                    LIMIT 1
                """),
                {
                    "register_number": register_number
                }
            ).first()

            if existing_student:
                raise HTTPException(
                    status_code=409,
                    detail="This register number already exists"
                )

            # Check duplicate email.

            if email:

                existing_email = connection.execute(
                    text("""
                        SELECT student_id
                        FROM students
                        WHERE email = :email
                        LIMIT 1
                    """),
                    {"email": email}
                ).first()

                if existing_email:
                    raise HTTPException(
                        status_code=409,
                        detail="This email address is already registered"
                    )

            # Generate a unique username.

            username = username_base
            suffix = 1

            while connection.execute(
                text("""
                    SELECT user_id
                    FROM users
                    WHERE username = :username
                    LIMIT 1
                """),
                {"username": username}
            ).first():

                username = f"{username_base}_{suffix}"
                suffix += 1

            # Insert student record.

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
                    "email": email
                }
            )

            student_id = student_result.lastrowid

            # Insert login account.

            connection.execute(
                text("""
                    INSERT INTO users (
                        username,
                        password_hash,
                        role,
                        student_id
                    )
                    VALUES (
                        :username,
                        :password_hash,
                        'STUDENT',
                        :student_id
                    )
                """),
                {
                    "username": username,
                    "password_hash": hashed_password,
                    "student_id": student_id
                }
            )

            return {
                "message": "Student and login account created successfully",
                "student": {
                    "student_id": student_id,
                    "register_number": register_number,
                    "full_name": full_name,
                    "email": email
                },
                "login_credentials": {
                    "username": username,
                    "temporary_password": temporary_password
                }
            }

    except HTTPException:
        raise

    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail="A student with these details or username already exists"
        )

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not create the student account"
        )


# ==================================================
# 3. ADMIN: RETRIEVE ALL STUDENTS
# ==================================================

@router.get(
    "/",
    dependencies=[Depends(require_role("ADMIN"))]
)
def get_students():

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
                    ORDER BY student_id
                """)
            )

            students = [
                dict(row._mapping)
                for row in result
            ]

            return {
                "count": len(students),
                "students": students
            }

    except SQLAlchemyError:

        raise HTTPException(
            status_code=503,
            detail="Could not retrieve students from the database"
        )


# ==================================================
# 3A. ADMIN: UPDATE A STUDENT RECORD
# ==================================================

class StudentUpdate(BaseModel):

    register_number: str = Field(
        min_length=1,
        max_length=30
    )

    full_name: str = Field(
        min_length=2,
        max_length=100
    )

    email: str | None = Field(
        default=None,
        max_length=150
    )


@router.put(
    "/{student_id}",
    dependencies=[Depends(require_role("ADMIN"))]
)
def update_student(student_id: int, student: StudentUpdate):

    register_number = student.register_number.strip()
    full_name = student.full_name.strip()
    email = student.email.strip() if student.email else None

    if not register_number or not full_name:
        raise HTTPException(
            status_code=400,
            detail="Register number and full name are required"
        )

    if email == "":
        email = None

    try:

        with engine.begin() as connection:

            existing = connection.execute(
                text("""
                    SELECT student_id
                    FROM students
                    WHERE student_id = :student_id
                    LIMIT 1
                """),
                {"student_id": student_id}
            ).first()

            if not existing:
                raise HTTPException(
                    status_code=404,
                    detail="Student not found"
                )

            duplicate_register = connection.execute(
                text("""
                    SELECT student_id
                    FROM students
                    WHERE register_number = :register_number
                      AND student_id != :student_id
                    LIMIT 1
                """),
                {
                    "register_number": register_number,
                    "student_id": student_id
                }
            ).first()

            if duplicate_register:
                raise HTTPException(
                    status_code=409,
                    detail="This register number already exists"
                )

            if email:
                duplicate_email = connection.execute(
                    text("""
                        SELECT student_id
                        FROM students
                        WHERE email = :email
                          AND student_id != :student_id
                        LIMIT 1
                    """),
                    {
                        "email": email,
                        "student_id": student_id
                    }
                ).first()

                if duplicate_email:
                    raise HTTPException(
                        status_code=409,
                        detail="This email address is already registered"
                    )

            connection.execute(
                text("""
                    UPDATE students
                    SET register_number = :register_number,
                        full_name = :full_name,
                        email = :email
                    WHERE student_id = :student_id
                """),
                {
                    "register_number": register_number,
                    "full_name": full_name,
                    "email": email,
                    "student_id": student_id
                }
            )

            updated_student = connection.execute(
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
                {"student_id": student_id}
            ).mappings().first()

            return {
                "message": "Student updated successfully",
                "student": dict(updated_student)
            }

    except HTTPException:
        raise

    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail="A student with these details already exists"
        )

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not update the student record"
        )


# ==================================================
# 3B. ADMIN: DELETE A STUDENT AND THEIR LOGIN ACCOUNT
# ==================================================

@router.delete(
    "/{student_id}",
    dependencies=[Depends(require_role("ADMIN"))]
)
def delete_student(student_id: int):

    try:

        with engine.begin() as connection:

            existing = connection.execute(
                text("""
                    SELECT student_id
                    FROM students
                    WHERE student_id = :student_id
                    LIMIT 1
                """),
                {"student_id": student_id}
            ).first()

            if not existing:
                raise HTTPException(
                    status_code=404,
                    detail="Student not found"
                )

            connection.execute(
                text("""
                    DELETE FROM users
                    WHERE student_id = :student_id
                """),
                {"student_id": student_id}
            )

            connection.execute(
                text("""
                    DELETE FROM students
                    WHERE student_id = :student_id
                """),
                {"student_id": student_id}
            )

            return {
                "message": "Student deleted successfully",
                "student_id": student_id
            }

    except HTTPException:
        raise

    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail=(
                "This student cannot be deleted because records such as "
                "registrations, seating, attendance or attempts reference "
                "them. Remove those records first."
            )
        )

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not delete the student record"
        )


# ==================================================
# 4. STUDENT: RETRIEVE ONLY THEIR OWN PROFILE
# ==================================================

@router.get("/me")
def get_my_profile(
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
                        student_id,
                        register_number,
                        full_name,
                        email
                    FROM students
                    WHERE student_id = :student_id
                    LIMIT 1
                """),
                {"student_id": student_id}
            ).mappings().first()

            if not result:

                raise HTTPException(
                    status_code=404,
                    detail="Student profile not found"
                )

            return {
                "student": dict(result),
                "username": current_user["username"],
                "role": current_user["role"]
            }

    except SQLAlchemyError:

        raise HTTPException(
            status_code=503,
            detail="Could not retrieve your student profile"
        )
