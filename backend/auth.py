
import os
import re
from pathlib import Path
from datetime import datetime, timedelta, timezone

from dotenv import load_dotenv
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import APIKeyHeader
from jose import JWTError, jwt
from pydantic import BaseModel, Field
from pwdlib import PasswordHash
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from database import engine


# --------------------------------------------------
# ENVIRONMENT CONFIGURATION
# --------------------------------------------------

load_dotenv(Path(__file__).resolve().parent / ".env")

AUTH_SECRET_KEY = os.getenv("AUTH_SECRET_KEY")

if not AUTH_SECRET_KEY:
    raise RuntimeError(
        "AUTH_SECRET_KEY is missing from the backend .env file."
    )

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60
TEMPORARY_PASSWORD_VALIDITY_DAYS = 7


# --------------------------------------------------
# INITIALIZE AUTHENTICATION
# --------------------------------------------------

router = APIRouter(tags=["Authentication"])

password_hash = PasswordHash.recommended()

token_header = APIKeyHeader(
    name="X-ExamNova-Token",
    scheme_name="ExamNova Authentication",
    auto_error=False
)


def utc_now_naive():
    return datetime.now(timezone.utc).replace(tzinfo=None)


# --------------------------------------------------
# REQUEST MODELS
# --------------------------------------------------

class LoginRequest(BaseModel):
    username: str
    password: str


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=100)
    register_number: str = Field(min_length=1, max_length=30)
    username: str = Field(min_length=3, max_length=100)
    email: str | None = Field(default=None, max_length=150)
    password: str = Field(min_length=8, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1)
    new_password: str = Field(min_length=8, max_length=128)


# --------------------------------------------------
# CREATE JWT ACCESS TOKEN
# --------------------------------------------------

def create_access_token(
    data: dict,
    expires_delta: timedelta | None = None
):

    to_encode = data.copy()

    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(
            minutes=ACCESS_TOKEN_EXPIRE_MINUTES
        )

    to_encode.update({"exp": expire})

    return jwt.encode(
        to_encode,
        AUTH_SECRET_KEY,
        algorithm=ALGORITHM
    )


# --------------------------------------------------
# LOGIN ENDPOINT
# --------------------------------------------------

@router.post("/auth/login")
def login(request: LoginRequest):

    try:
        with engine.connect() as connection:

            user = connection.execute(
                text("""
                    SELECT
                        user_id,
                        username,
                        password_hash,
                        role,
                        student_id,
                        must_change_password,
                        temporary_password_expires_at,
                        token_version
                    FROM users
                    WHERE username = :username
                """),
                {"username": request.username.strip()}
            ).mappings().first()

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not access the user account."
        )

    if not user:
        raise HTTPException(
            status_code=401,
            detail="Invalid username or password."
        )

    try:
        password_valid = password_hash.verify(
            request.password,
            user["password_hash"]
        )
    except Exception:
        password_valid = False

    if not password_valid:
        raise HTTPException(
            status_code=401,
            detail="Invalid username or password."
        )

    must_change_password = bool(
        user["must_change_password"]
    )

    expiry = user["temporary_password_expires_at"]

    if (
        must_change_password
        and expiry is not None
        and expiry <= utc_now_naive()
    ):
        raise HTTPException(
            status_code=403,
            detail=(
                "Your temporary password has expired. "
                "Please contact an administrator to generate a new one."
            )
        )

    access_token = create_access_token(
        data={
            "sub": str(user["user_id"]),
            "username": user["username"],
            "role": user["role"],
            "student_id": user["student_id"],
            "password_change_only": must_change_password,
            "token_version": user["token_version"]
        }
    )

    return {
        "message": "Login successful",
        "access_token": access_token,
        "token_type": "bearer",
        "must_change_password": must_change_password,
        "user": {
            "user_id": user["user_id"],
            "username": user["username"],
            "role": user["role"],
            "student_id": user["student_id"],
            "must_change_password": must_change_password
        }
    }


# --------------------------------------------------
# STUDENT SELF-REGISTRATION (SIGN UP) ENDPOINT
# --------------------------------------------------

@router.post("/auth/register", status_code=201)
def register_student_account(request: RegisterRequest):
    full_name = request.full_name.strip()
    register_number = request.register_number.strip()
    username = request.username.strip()
    email = request.email.strip().lower() if request.email else None

    if len(full_name) < 2 or not register_number or len(username) < 3:
        raise HTTPException(
            status_code=400,
            detail="Full name, register number, and username (min 3 characters) are required.",
        )

    if not re.fullmatch(r"[A-Za-z0-9_.-]+", username):
        raise HTTPException(
            status_code=400,
            detail="Username may only contain letters, numbers, underscores, dots, or hyphens.",
        )

    if email == "":
        email = None

    if email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid email address.",
        )

    hashed_password = password_hash.hash(request.password)

    try:
        with engine.begin() as connection:
            if connection.execute(
                text("SELECT user_id FROM users WHERE username = :username LIMIT 1"),
                {"username": username},
            ).first():
                raise HTTPException(
                    status_code=409,
                    detail="This username is already taken.",
                )

            if connection.execute(
                text("SELECT student_id FROM students WHERE register_number = :reg LIMIT 1"),
                {"reg": register_number},
            ).first():
                raise HTTPException(
                    status_code=409,
                    detail="A student with this register number is already registered.",
                )

            if email:
                email_taken_student = connection.execute(
                    text("SELECT student_id FROM students WHERE LOWER(email) = :email LIMIT 1"),
                    {"email": email},
                ).first()
                email_taken_user = connection.execute(
                    text("SELECT user_id FROM users WHERE LOWER(email) = :email LIMIT 1"),
                    {"email": email},
                ).first()
                if email_taken_student or email_taken_user:
                    raise HTTPException(
                        status_code=409,
                        detail="This email address is already registered.",
                    )

            student_res = connection.execute(
                text("""
                    INSERT INTO students (register_number, full_name, email)
                    VALUES (:register_number, :full_name, :email)
                """),
                {
                    "register_number": register_number,
                    "full_name": full_name,
                    "email": email,
                },
            )
            student_id = student_res.lastrowid

            user_res = connection.execute(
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
                        0,
                        NULL,
                        0
                    )
                """),
                {
                    "username": username,
                    "password_hash": hashed_password,
                    "student_id": student_id,
                    "full_name": full_name,
                    "email": email,
                },
            )
            user_id = user_res.lastrowid

        access_token = create_access_token(
            data={
                "sub": str(user_id),
                "username": username,
                "role": "STUDENT",
                "student_id": student_id,
                "password_change_only": False,
                "token_version": 0,
            }
        )

        return {
            "message": "Student account created successfully.",
            "access_token": access_token,
            "token_type": "bearer",
            "must_change_password": False,
            "user": {
                "user_id": user_id,
                "username": username,
                "role": "STUDENT",
                "student_id": student_id,
                "must_change_password": False,
            },
        }
    except HTTPException:
        raise
    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail="Username, register number, or email already exists.",
        )
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not register student account.",
        )


# --------------------------------------------------
# GET CURRENT LOGGED-IN USER
# --------------------------------------------------

def get_current_user(
    token: str | None = Depends(token_header)
):

    if not token:
        raise HTTPException(
            status_code=401,
            detail="Authentication token is missing."
        )

    if token.lower().startswith("bearer "):
        token = token[7:].strip()

    try:
        payload = jwt.decode(
            token,
            AUTH_SECRET_KEY,
            algorithms=[ALGORITHM]
        )

        user_id = payload.get("sub")
        token_version = payload.get("token_version")

        if user_id is None or token_version is None:
            raise HTTPException(
                status_code=401,
                detail="Invalid authentication token."
            )

        user_id = int(user_id)
        token_version = int(token_version)

    except (JWTError, ValueError, TypeError):
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired authentication token."
        )

    try:
        with engine.connect() as connection:

            user = connection.execute(
                text("""
                    SELECT
                        user_id,
                        username,
                        role,
                        student_id,
                        must_change_password,
                        temporary_password_expires_at,
                        token_version
                    FROM users
                    WHERE user_id = :user_id
                """),
                {"user_id": user_id}
            ).mappings().first()

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not verify the user account."
        )

    if not user:
        raise HTTPException(
            status_code=401,
            detail="User account not found."
        )

    # Reject tokens issued before the latest password reset/change.
    if token_version != user["token_version"]:
        raise HTTPException(
            status_code=401,
            detail=(
                "Your session is no longer valid. "
                "Please log in again."
            )
        )

    must_change = bool(user["must_change_password"])
    expiry = user["temporary_password_expires_at"]

    if (
        must_change
        and expiry is not None
        and expiry <= utc_now_naive()
    ):
        raise HTTPException(
            status_code=403,
            detail=(
                "Your temporary password has expired. "
                "Please contact an administrator."
            )
        )

    return {
        "user_id": user["user_id"],
        "username": user["username"],
        "role": user["role"],
        "student_id": user["student_id"],
        "must_change_password": must_change
    }


# --------------------------------------------------
# CURRENT USER ENDPOINT
# --------------------------------------------------

@router.get("/auth/me")
def get_me(
    current_user: dict = Depends(get_current_user)
):
    return current_user


# --------------------------------------------------
# CHANGE PASSWORD ENDPOINT
# --------------------------------------------------

@router.post("/auth/change-password")
def change_password(
    request: ChangePasswordRequest,
    current_user: dict = Depends(get_current_user)
):

    if request.current_password == request.new_password:
        raise HTTPException(
            status_code=400,
            detail="New password must be different from the current password."
        )

    try:
        with engine.begin() as connection:

            user = connection.execute(
                text("""
                    SELECT
                        user_id,
                        username,
                        role,
                        student_id,
                        password_hash,
                        must_change_password,
                        temporary_password_expires_at,
                        token_version
                    FROM users
                    WHERE user_id = :user_id
                    FOR UPDATE
                """),
                {"user_id": current_user["user_id"]}
            ).mappings().first()

            if not user:
                raise HTTPException(
                    status_code=404,
                    detail="User account not found."
                )

            expiry = user["temporary_password_expires_at"]

            if (
                bool(user["must_change_password"])
                and expiry is not None
                and expiry <= utc_now_naive()
            ):
                raise HTTPException(
                    status_code=403,
                    detail=(
                        "Your temporary password has expired. "
                        "Please contact an administrator for a new one."
                    )
                )

            try:
                password_valid = password_hash.verify(
                    request.current_password,
                    user["password_hash"]
                )
            except Exception:
                password_valid = False

            if not password_valid:
                raise HTTPException(
                    status_code=400,
                    detail="Current password is incorrect."
                )

            new_hashed_password = password_hash.hash(
                request.new_password
            )

            new_token_version = user["token_version"] + 1

            connection.execute(
                text("""
                    UPDATE users
                    SET
                        password_hash = :password_hash,
                        must_change_password = 0,
                        temporary_password_expires_at = NULL,
                        token_version = :token_version
                    WHERE user_id = :user_id
                """),
                {
                    "password_hash": new_hashed_password,
                    "token_version": new_token_version,
                    "user_id": user["user_id"]
                }
            )

            replacement_token = create_access_token(
                data={
                    "sub": str(user["user_id"]),
                    "username": user["username"],
                    "role": user["role"],
                    "student_id": user["student_id"],
                    "password_change_only": False,
                    "token_version": new_token_version
                }
            )

        return {
            "message": "Password changed successfully.",
            "access_token": replacement_token,
            "token_type": "bearer",
            "must_change_password": False,
            "user": {
                "user_id": user["user_id"],
                "username": user["username"],
                "role": user["role"],
                "student_id": user["student_id"],
                "must_change_password": False
            }
        }

    except HTTPException:
        raise

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not update the password."
        )


# --------------------------------------------------
# ROLE-BASED ACCESS CONTROL
# --------------------------------------------------

def require_role(required_role: str):

    def role_checker(
        current_user: dict = Depends(get_current_user)
    ):

        if current_user["must_change_password"]:
            raise HTTPException(
                status_code=403,
                detail=(
                    "You must change your temporary password "
                    "before accessing this resource."
                )
            )

        current_role = current_user["role"]

        if required_role == "ADMIN":
            allowed_roles = {
                "SUPER_ADMIN",
                "ADMIN"
            }

        elif required_role == "SUPER_ADMIN":
            allowed_roles = {
                "SUPER_ADMIN"
            }

        else:
            allowed_roles = {
                required_role
            }

        if current_role not in allowed_roles:
            raise HTTPException(
                status_code=403,
                detail="You do not have permission to access this resource."
            )

        return current_user

    return role_checker
