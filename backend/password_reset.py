
import os
import re
import secrets
import smtplib
import ssl
import logging

from pathlib import Path
from datetime import datetime, timedelta
from email.message import EmailMessage

from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text

from database import engine
from auth import password_hash


# =========================================================
# CONFIGURATION
# =========================================================

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env", override=True)

router = APIRouter(
    prefix="/password-reset",
    tags=["Password Reset"]
)

logger = logging.getLogger("password_reset")

OTP_EXPIRY_MINUTES = 5
MAX_OTP_ATTEMPTS = 5
OTP_REQUEST_COOLDOWN_SECONDS = 60


# =========================================================
# REQUEST MODELS
# =========================================================

class RequestOTP(BaseModel):
    email: str


class VerifyOTP(BaseModel):
    email: str
    otp: str = Field(pattern=r"^\d{6}$")


class ResetPassword(BaseModel):
    email: str
    otp: str = Field(pattern=r"^\d{6}$")
    new_password: str = Field(min_length=8, max_length=128)


# =========================================================
# HELPER FUNCTIONS
# =========================================================

def utc_now():
    return datetime.utcnow()


def validate_email(email: str):

    email = email.strip().lower()

    pattern = r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$"

    if not re.match(pattern, email):
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid email address."
        )

    return email


# =========================================================
# SEND OTP EMAIL
# =========================================================

def send_otp_email(receiver_email: str, otp: str):

    SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com").strip()
    SMTP_PORT = int(os.getenv("SMTP_PORT", "465"))

    SMTP_USER = os.getenv("SMTP_USER", "").strip()
    SMTP_PASSWORD = os.getenv(
        "SMTP_PASSWORD", ""
    ).strip().replace(" ", "")

    SMTP_FROM_EMAIL = os.getenv(
        "SMTP_FROM_EMAIL",
        SMTP_USER
    ).strip()

    SMTP_USE_SSL = os.getenv(
        "SMTP_USE_SSL",
        "true"
    ).strip().lower() == "true"

    if not SMTP_USER or not SMTP_PASSWORD:
        raise RuntimeError(
            "SMTP_USER or SMTP_PASSWORD is missing in .env."
        )

    # Gmail sender must be the authenticated account.
    if SMTP_FROM_EMAIL.lower() != SMTP_USER.lower():

        raise RuntimeError(
            "SMTP_FROM_EMAIL must match SMTP_USER."
        )

    message = EmailMessage()

    message["Subject"] = "ExamNova - Password Reset OTP"
    message["From"] = SMTP_USER
    message["To"] = receiver_email

    message.set_content(
        f"""
Hello,

We received a request to reset your ExamNova account password.

Your One-Time Password (OTP) is:

{otp}

This OTP is valid for {OTP_EXPIRY_MINUTES} minutes.

For security reasons:
- Do not share this OTP with anyone.
- If you did not request a password reset, ignore this email.

Regards,
ExamNova Team
"""
    )

    ssl_context = ssl.create_default_context()

    server = None

    try:

        # -------------------------------------------------
        # CONNECT TO GMAIL
        # -------------------------------------------------

        if SMTP_USE_SSL:

            server = smtplib.SMTP_SSL(
                SMTP_HOST,
                SMTP_PORT,
                timeout=30,
                context=ssl_context
            )

        else:

            server = smtplib.SMTP(
                SMTP_HOST,
                SMTP_PORT,
                timeout=30
            )

            server.ehlo()

            server.starttls(context=ssl_context)

        # -------------------------------------------------
        # IDENTIFY SMTP SERVER
        # -------------------------------------------------

        ehlo_response = server.ehlo()

        if ehlo_response[0] != 250:

            raise RuntimeError(
                "Gmail EHLO identification failed."
            )

        # -------------------------------------------------
        # EXPLICIT GMAIL LOGIN AUTHENTICATION
        # -------------------------------------------------

        def smtp_login_auth(challenge=None):

            if challenge is None:
                return SMTP_USER

            return SMTP_PASSWORD

        auth_result = server.auth(
            "LOGIN",
            smtp_login_auth
        )

        print(
            "SMTP AUTHENTICATION STATUS:",
            auth_result[0]
        )

        if auth_result[0] != 235:

            raise RuntimeError(
                "Gmail SMTP authentication failed."
            )

        # -------------------------------------------------
        # SEND EMAIL USING AUTHENTICATED SENDER
        # -------------------------------------------------

        send_result = server.sendmail(
            SMTP_USER,
            [receiver_email],
            message.as_string()
        )

        print(
            "OTP EMAIL SEND RESULT:",
            send_result
        )

        if send_result:

            raise RuntimeError(
                "Gmail did not accept all email recipients."
            )

        logger.info("OTP email sent successfully.")

    except Exception as exc:

        print(
            "OTP EMAIL ERROR TYPE:",
            type(exc).__name__
        )

        print(
            "OTP EMAIL ERROR MESSAGE:",
            str(exc)
        )

        logger.exception(
            "Unable to send OTP email."
        )

        raise

    finally:

        if server is not None:

            try:
                server.quit()

            except Exception:
                try:
                    server.close()
                except Exception:
                    pass


# =========================================================
# 1. REQUEST OTP
# =========================================================

@router.post("/request-otp")
def request_otp(request: RequestOTP):

    email = validate_email(request.email)

    current_time = utc_now()

    otp = f"{secrets.randbelow(1000000):06d}"

    otp_hashed = password_hash.hash(otp)

    try:

        with engine.begin() as connection:

            # Find registered user.

            user = connection.execute(
                text("""
                    SELECT user_id
                    FROM users
                    WHERE LOWER(email) = :email
                    LIMIT 1
                """),
                {
                    "email": email
                }
            ).mappings().first()

            if not user:

                return {
                    "message": (
                        "If an account exists with this email, "
                        "an OTP will be sent."
                    )
                }

            user_id = user["user_id"]

            # Check request cooldown.

            latest_otp = connection.execute(
                text("""
                    SELECT created_at
                    FROM password_reset_otps
                    WHERE user_id = :user_id
                    ORDER BY otp_id DESC
                    LIMIT 1
                """),
                {
                    "user_id": user_id
                }
            ).mappings().first()

            if latest_otp:

                elapsed = (
                    current_time - latest_otp["created_at"]
                ).total_seconds()

                if elapsed < OTP_REQUEST_COOLDOWN_SECONDS:

                    raise HTTPException(
                        status_code=429,
                        detail=(
                            "Please wait before requesting another OTP."
                        )
                    )

            # Invalidate previous OTP records.

            connection.execute(
                text("""
                    UPDATE password_reset_otps
                    SET is_used = 1
                    WHERE user_id = :user_id
                      AND is_used = 0
                """),
                {
                    "user_id": user_id
                }
            )

            # Insert new OTP.

            connection.execute(
                text("""
                    INSERT INTO password_reset_otps (
                        user_id,
                        otp_hash,
                        expires_at,
                        attempts,
                        is_verified,
                        is_used
                    )
                    VALUES (
                        :user_id,
                        :otp_hash,
                        :expires_at,
                        0,
                        0,
                        0
                    )
                """),
                {
                    "user_id": user_id,
                    "otp_hash": otp_hashed,
                    "expires_at": (
                        current_time
                        + timedelta(minutes=OTP_EXPIRY_MINUTES)
                    )
                }
            )

            # Send OTP email.

            send_otp_email(email, otp)

        return {
            "message": "OTP sent successfully to your registered email address.",
            "expires_in_minutes": OTP_EXPIRY_MINUTES
        }

    except HTTPException:
        raise

    except Exception:

        logger.exception("OTP request failed.")

        raise HTTPException(
            status_code=503,
            detail=(
                "Unable to send the OTP email. "
                "Please check the backend terminal for details."
            )
        )


# =========================================================
# 2. VERIFY OTP
# =========================================================

@router.post("/verify-otp")
def verify_otp(request: VerifyOTP):

    email = validate_email(request.email)

    current_time = utc_now()

    outcome = None

    try:

        with engine.begin() as connection:

            user = connection.execute(
                text("""
                    SELECT user_id
                    FROM users
                    WHERE LOWER(email) = :email
                    LIMIT 1
                """),
                {
                    "email": email
                }
            ).mappings().first()

            if not user:

                outcome = "invalid"

            else:

                user_id = user["user_id"]

                otp_record = connection.execute(
                    text("""
                        SELECT *
                        FROM password_reset_otps
                        WHERE user_id = :user_id
                        ORDER BY otp_id DESC
                        LIMIT 1
                        FOR UPDATE
                    """),
                    {
                        "user_id": user_id
                    }
                ).mappings().first()

                if not otp_record:

                    outcome = "invalid"

                elif otp_record["is_used"]:

                    outcome = "used"

                elif otp_record["expires_at"] <= current_time:

                    connection.execute(
                        text("""
                            UPDATE password_reset_otps
                            SET is_used = 1
                            WHERE otp_id = :otp_id
                        """),
                        {
                            "otp_id": otp_record["otp_id"]
                        }
                    )

                    outcome = "expired"

                elif otp_record["attempts"] >= MAX_OTP_ATTEMPTS:

                    outcome = "attempts"

                elif not password_hash.verify(
                    request.otp,
                    otp_record["otp_hash"]
                ):

                    connection.execute(
                        text("""
                            UPDATE password_reset_otps
                            SET attempts = attempts + 1,
                                is_used = CASE
                                    WHEN attempts + 1 >= :max_attempts
                                    THEN 1
                                    ELSE is_used
                                END
                            WHERE otp_id = :otp_id
                        """),
                        {
                            "otp_id": otp_record["otp_id"],
                            "max_attempts": MAX_OTP_ATTEMPTS
                        }
                    )

                    outcome = "incorrect"

                else:

                    connection.execute(
                        text("""
                            UPDATE password_reset_otps
                            SET is_verified = 1,
                                verified_at = :verified_at
                            WHERE otp_id = :otp_id
                        """),
                        {
                            "otp_id": otp_record["otp_id"],
                            "verified_at": current_time
                        }
                    )

                    outcome = "success"

        # Handle outcomes after transaction commits.

        if outcome == "invalid":

            raise HTTPException(
                status_code=400,
                detail="Invalid email address or OTP."
            )

        if outcome == "used":

            raise HTTPException(
                status_code=400,
                detail="This OTP has already been used."
            )

        if outcome == "expired":

            raise HTTPException(
                status_code=400,
                detail="OTP has expired. Request a new OTP."
            )

        if outcome == "attempts":

            raise HTTPException(
                status_code=429,
                detail="Maximum OTP attempts exceeded."
            )

        if outcome == "incorrect":

            raise HTTPException(
                status_code=400,
                detail="Incorrect OTP. Please try again."
            )

        return {
            "message": "OTP verified successfully.",
            "verified": True
        }

    except HTTPException:
        raise

    except Exception:

        logger.exception("OTP verification failed.")

        raise HTTPException(
            status_code=500,
            detail="Unable to verify OTP."
        )


# =========================================================
# 3. RESET PASSWORD
# =========================================================

@router.post("/reset-password")
def reset_password(request: ResetPassword):

    email = validate_email(request.email)

    current_time = utc_now()

    outcome = None

    try:

        with engine.begin() as connection:

            user = connection.execute(
                text("""
                    SELECT user_id
                    FROM users
                    WHERE LOWER(email) = :email
                    LIMIT 1
                """),
                {
                    "email": email
                }
            ).mappings().first()

            if not user:

                outcome = "invalid"

            else:

                user_id = user["user_id"]

                otp_record = connection.execute(
                    text("""
                        SELECT *
                        FROM password_reset_otps
                        WHERE user_id = :user_id
                        ORDER BY otp_id DESC
                        LIMIT 1
                        FOR UPDATE
                    """),
                    {
                        "user_id": user_id
                    }
                ).mappings().first()

                if not otp_record:

                    outcome = "invalid"

                elif otp_record["is_used"]:

                    outcome = "used"

                elif otp_record["expires_at"] <= current_time:

                    connection.execute(
                        text("""
                            UPDATE password_reset_otps
                            SET is_used = 1
                            WHERE otp_id = :otp_id
                        """),
                        {
                            "otp_id": otp_record["otp_id"]
                        }
                    )

                    outcome = "expired"

                elif otp_record["attempts"] >= MAX_OTP_ATTEMPTS:

                    outcome = "attempts"

                elif not otp_record["is_verified"]:

                    outcome = "not_verified"

                elif not password_hash.verify(
                    request.otp,
                    otp_record["otp_hash"]
                ):

                    connection.execute(
                        text("""
                            UPDATE password_reset_otps
                            SET attempts = attempts + 1,
                                is_used = CASE
                                    WHEN attempts + 1 >= :max_attempts
                                    THEN 1
                                    ELSE is_used
                                END
                            WHERE otp_id = :otp_id
                        """),
                        {
                            "otp_id": otp_record["otp_id"],
                            "max_attempts": MAX_OTP_ATTEMPTS
                        }
                    )

                    outcome = "incorrect"

                else:

                    # Hash new password.

                    new_password_hash = password_hash.hash(
                        request.new_password
                    )

                    # Update user password.

                    connection.execute(
                        text("""
                            UPDATE users
                            SET password_hash = :password_hash,
                                must_change_password = 0,
                                token_version = token_version + 1
                            WHERE user_id = :user_id
                        """),
                        {
                            "password_hash": new_password_hash,
                            "user_id": user_id
                        }
                    )

                    # Mark OTP as used.

                    connection.execute(
                        text("""
                            UPDATE password_reset_otps
                            SET is_used = 1
                            WHERE otp_id = :otp_id
                        """),
                        {
                            "otp_id": otp_record["otp_id"]
                        }
                    )

                    outcome = "success"

        # Handle outcomes after transaction commits.

        if outcome == "invalid":

            raise HTTPException(
                status_code=400,
                detail="Invalid email address or OTP."
            )

        if outcome == "used":

            raise HTTPException(
                status_code=400,
                detail="This OTP has already been used."
            )

        if outcome == "expired":

            raise HTTPException(
                status_code=400,
                detail="OTP has expired. Request a new OTP."
            )

        if outcome == "attempts":

            raise HTTPException(
                status_code=429,
                detail="Maximum OTP attempts exceeded."
            )

        if outcome == "not_verified":

            raise HTTPException(
                status_code=400,
                detail="Please verify your OTP before resetting your password."
            )

        if outcome == "incorrect":

            raise HTTPException(
                status_code=400,
                detail="Incorrect OTP."
            )

        return {
            "message": "Password reset successfully.",
            "success": True
        }

    except HTTPException:
        raise

    except Exception:

        logger.exception("Password reset failed.")

        raise HTTPException(
            status_code=500,
            detail="Unable to reset password."
        )
