
import re
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from database import engine
from auth import require_role, password_hash


# --------------------------------------------------
# ROUTER CONFIGURATION
# --------------------------------------------------

router = APIRouter(
    prefix="/admins",
    tags=["Admin Management"]
)

TEMPORARY_PASSWORD_VALIDITY_DAYS = 7


def utc_now_naive():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def generate_temporary_password():
    return secrets.token_urlsafe(12)


# --------------------------------------------------
# REQUEST MODEL
# --------------------------------------------------

class AdminCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=100)
    email: str | None = Field(default=None, max_length=150)


# --------------------------------------------------
# CREATE ADMINISTRATOR
# SUPER_ADMIN ONLY
# --------------------------------------------------

@router.post(
    "/",
    dependencies=[Depends(require_role("SUPER_ADMIN"))]
)
def create_admin(admin: AdminCreate):

    full_name = admin.full_name.strip()
    email = admin.email.strip().lower() if admin.email else None

    if len(full_name) < 2:
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid administrator name"
        )

    if email == "":
        email = None

    if email and not re.fullmatch(
        r"[^@\s]+@[^@\s]+\.[^@\s]+",
        email
    ):
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid email address"
        )

    username_base = re.sub(
        r"[^a-zA-Z0-9_]",
        "_",
        full_name
    ).strip("_").lower()

    if not username_base:
        username_base = "administrator"

    username_base = f"admin_{username_base}"

    temporary_password = generate_temporary_password()
    hashed_password = password_hash.hash(temporary_password)

    expiry = utc_now_naive() + timedelta(
        days=TEMPORARY_PASSWORD_VALIDITY_DAYS
    )

    try:
        with engine.begin() as connection:

            if email:
                existing_email = connection.execute(
                    text("""
                        SELECT user_id
                        FROM users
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

            result = connection.execute(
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
                        'ADMIN',
                        NULL,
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
                    "full_name": full_name,
                    "email": email,
                    "expiry": expiry
                }
            )

            admin_id = result.lastrowid

            return {
                "message": "Administrator account created successfully",
                "admin": {
                    "user_id": admin_id,
                    "username": username,
                    "full_name": full_name,
                    "email": email,
                    "role": "ADMIN"
                },
                "login_credentials": {
                    "username": username,
                    "temporary_password": temporary_password,
                    "expires_in_days": TEMPORARY_PASSWORD_VALIDITY_DAYS
                }
            }

    except HTTPException:
        raise

    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail="This administrator email or username already exists"
        )

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not create the administrator account"
        )


# --------------------------------------------------
# VIEW ALL ADMINISTRATORS
# SUPER_ADMIN ONLY
# --------------------------------------------------

@router.get(
    "/",
    dependencies=[Depends(require_role("SUPER_ADMIN"))]
)
def get_admins():

    try:
        with engine.connect() as connection:

            result = connection.execute(
                text("""
                    SELECT
                        user_id,
                        username,
                        full_name,
                        email,
                        role,
                        created_at
                    FROM users
                    WHERE role IN ('SUPER_ADMIN', 'ADMIN')
                    ORDER BY user_id
                """)
            )

            admins = [
                dict(row._mapping)
                for row in result
            ]

            return {
                "count": len(admins),
                "admins": admins
            }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not retrieve administrator accounts"
        )


# --------------------------------------------------
# RESET ADMIN / STUDENT PASSWORD
#
# SUPER_ADMIN: ADMIN and STUDENT
# ADMIN: STUDENT only
# --------------------------------------------------

@router.post("/{admin_id}/reset-password")
def reset_admin_password(
    admin_id: int,
    current_user: dict = Depends(require_role("ADMIN"))
):

    temporary_password = generate_temporary_password()
    hashed_password = password_hash.hash(temporary_password)

    expiry = utc_now_naive() + timedelta(
        days=TEMPORARY_PASSWORD_VALIDITY_DAYS
    )

    try:
        with engine.begin() as connection:

            target_user = connection.execute(
                text("""
                    SELECT
                        user_id,
                        username,
                        full_name,
                        role
                    FROM users
                    WHERE user_id = :user_id
                    FOR UPDATE
                """),
                {"user_id": admin_id}
            ).mappings().first()

            if not target_user:
                raise HTTPException(
                    status_code=404,
                    detail="User account not found"
                )

            requester_role = current_user["role"]
            target_role = target_user["role"]

            # SUPER_ADMIN can reset ADMIN and STUDENT.
            if requester_role == "SUPER_ADMIN":

                if target_role not in ("ADMIN", "STUDENT"):
                    raise HTTPException(
                        status_code=403,
                        detail="SUPER_ADMIN accounts cannot be reset through this endpoint."
                    )

            # ADMIN can reset STUDENT only.
            elif requester_role == "ADMIN":

                if target_role != "STUDENT":
                    raise HTTPException(
                        status_code=403,
                        detail="Administrators can reset student passwords only."
                    )

            else:
                raise HTTPException(
                    status_code=403,
                    detail="You do not have permission to reset this password."
                )

            connection.execute(
                text("""
                    UPDATE users
                    SET
                        password_hash = :password_hash,
                        must_change_password = 1,
                        temporary_password_expires_at = :expiry,
                        token_version = token_version + 1
                    WHERE user_id = :user_id
                """),
                {
                    "password_hash": hashed_password,
                    "expiry": expiry,
                    "user_id": admin_id
                }
            )

            return {
                "message": "Temporary password generated successfully.",
                "user": {
                    "user_id": target_user["user_id"],
                    "username": target_user["username"],
                    "full_name": target_user["full_name"],
                    "role": target_role
                },
                "login_credentials": {
                    "username": target_user["username"],
                    "temporary_password": temporary_password,
                    "expires_in_days": TEMPORARY_PASSWORD_VALIDITY_DAYS
                }
            }

    except HTTPException:
        raise

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not reset the user password"
        )



# --------------------------------------------------
# RESET STUDENT PASSWORD USING STUDENT ID
#
# ADMIN and SUPER_ADMIN
# --------------------------------------------------

@router.post("/students/{student_id}/reset-password")
def reset_student_password(
    student_id: int,
    current_user: dict = Depends(require_role("ADMIN"))
):

    try:
        with engine.connect() as connection:

            student_user = connection.execute(
                text("""
                    SELECT user_id
                    FROM users
                    WHERE student_id = :student_id
                      AND role = 'STUDENT'
                    LIMIT 1
                """),
                {"student_id": student_id}
            ).mappings().first()

            if not student_user:
                raise HTTPException(
                    status_code=404,
                    detail="Student login account not found"
                )

            user_id = student_user["user_id"]

        # Reuse the existing password-reset logic.
        return reset_admin_password(
            user_id,
            current_user
        )

    except HTTPException:
        raise

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not find the student's login account"
        )
