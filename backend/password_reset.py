import logging
import os
import re
import secrets
import smtplib
import ssl
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path

from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text

from auth import password_hash
from database import engine

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env", override=True)

router = APIRouter(
    prefix="/password-reset",
    tags=["Password Reset"],
)

logger = logging.getLogger("password_reset")

OTP_EXPIRY_MINUTES = 5
MAX_OTP_ATTEMPTS = 5
OTP_REQUEST_COOLDOWN_SECONDS = 60


class RequestOTP(BaseModel):
    email: str


class VerifyOTP(BaseModel):
    email: str
    otp: str = Field(pattern=r"^\d{6}$")


class ResetPassword(BaseModel):
    email: str
    otp: str = Field(pattern=r"^\d{6}$")
    new_password: str = Field(min_length=8, max_length=128)


def utc_now_naive():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def validate_email(email: str):
    email = email.strip().lower()
    pattern = r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$"
    if not re.match(pattern, email):
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid email address.",
        )
    return email


def send_otp_email(receiver_email: str, otp: str):
    smtp_host = os.getenv("SMTP_HOST", "smtp.gmail.com").strip()
    smtp_port = int(os.getenv("SMTP_PORT", "465"))
    smtp_user = os.getenv("SMTP_USER", "").strip()
    smtp_password = os.getenv("SMTP_PASSWORD", "").strip().replace(" ", "")
    smtp_from = os.getenv("SMTP_FROM_EMAIL", smtp_user).strip()
    smtp_use_ssl = os.getenv("SMTP_USE_SSL", "true").strip().lower() == "true"

    if not smtp_user or not smtp_password:
        raise RuntimeError("SMTP_USER or SMTP_PASSWORD is missing in .env.")

    if smtp_from.lower() != smtp_user.lower():
        raise RuntimeError("SMTP_FROM_EMAIL must match SMTP_USER.")

    message = EmailMessage()
    message["Subject"] = "ExamNova - Password Reset OTP"
    message["From"] = smtp_user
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
        if smtp_use_ssl:
            server = smtplib.SMTP_SSL(
                smtp_host,
                smtp_port,
                timeout=30,
                context=ssl_context,
            )
        else:
            server = smtplib.SMTP(smtp_host, smtp_port, timeout=30)
            server.ehlo()
            server.starttls(context=ssl_context)

        ehlo_response = server.ehlo()
        if ehlo_response[0] != 250:
            raise RuntimeError("SMTP EHLO identification failed.")

        def smtp_login_auth(challenge=None):
            return smtp_user if challenge is None else smtp_password

        auth_result = server.auth("LOGIN", smtp_login_auth)
        if auth_result[0] != 235:
            raise RuntimeError("SMTP authentication failed.")

        send_result = server.sendmail(
            smtp_user,
            [receiver_email],
            message.as_string(),
        )
        if send_result:
            raise RuntimeError("SMTP server did not accept all email recipients.")

        logger.info("OTP email sent successfully.")
    except Exception:
        logger.exception("Unable to send OTP email.")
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


@router.post("/request-otp")
def request_otp(request: RequestOTP):
    email = validate_email(request.email)
    current_time = utc_now_naive()
    otp = f"{secrets.randbelow(1000000):06d}"
    otp_hashed = password_hash.hash(otp)

    try:
        with engine.begin() as connection:
            user = connection.execute(
                text("""
                    SELECT user_id
                    FROM users
                    WHERE LOWER(email) = :email
                    LIMIT 1
                """),
                {"email": email},
            ).mappings().first()

            if not user:
                return {
                    "message": (
                        "If an account exists with this email, "
                        "an OTP will be sent."
                    )
                }

            user_id = user["user_id"]

            latest_otp = connection.execute(
                text("""
                    SELECT created_at
                    FROM password_reset_otps
                    WHERE user_id = :user_id
                    ORDER BY otp_id DESC
                    LIMIT 1
                """),
                {"user_id": user_id},
            ).mappings().first()

            if latest_otp:
                elapsed = (current_time - latest_otp["created_at"]).total_seconds()
                if elapsed < OTP_REQUEST_COOLDOWN_SECONDS:
                    raise HTTPException(
                        status_code=429,
                        detail="Please wait before requesting another OTP.",
                    )

            connection.execute(
                text("""
                    UPDATE password_reset_otps
                    SET is_used = 1
                    WHERE user_id = :user_id AND is_used = 0
                """),
                {"user_id": user_id},
            )

            connection.execute(
                text("""
                    INSERT INTO password_reset_otps (
                        user_id, otp_hash, expires_at, attempts, is_verified, is_used
                    )
                    VALUES (
                        :user_id, :otp_hash, :expires_at, 0, 0, 0
                    )
                """),
                {
                    "user_id": user_id,
                    "otp_hash": otp_hashed,
                    "expires_at": current_time + timedelta(minutes=OTP_EXPIRY_MINUTES),
                },
            )

            send_otp_email(email, otp)

        return {
            "message": "OTP sent successfully to your registered email address.",
            "expires_in_minutes": OTP_EXPIRY_MINUTES,
        }
    except HTTPException:
        raise
    except Exception:
        logger.exception("OTP request failed.")
        raise HTTPException(
            status_code=503,
            detail="Unable to send the OTP email. Please check email configuration.",
        )


@router.post("/verify-otp")
def verify_otp(request: VerifyOTP):
    email = validate_email(request.email)
    current_time = utc_now_naive()
    outcome = None

    try:
        with engine.begin() as connection:
            user = connection.execute(
                text("SELECT user_id FROM users WHERE LOWER(email) = :email LIMIT 1"),
                {"email": email},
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
                    {"user_id": user_id},
                ).mappings().first()

                if not otp_record:
                    outcome = "invalid"
                elif otp_record["is_used"]:
                    outcome = "used"
                elif otp_record["expires_at"] <= current_time:
                    connection.execute(
                        text("UPDATE password_reset_otps SET is_used = 1 WHERE otp_id = :otp_id"),
                        {"otp_id": otp_record["otp_id"]},
                    )
                    outcome = "expired"
                elif otp_record["attempts"] >= MAX_OTP_ATTEMPTS:
                    outcome = "attempts"
                elif not password_hash.verify(request.otp, otp_record["otp_hash"]):
                    connection.execute(
                        text("""
                            UPDATE password_reset_otps
                            SET attempts = attempts + 1,
                                is_used = CASE
                                    WHEN attempts + 1 >= :max_attempts THEN 1
                                    ELSE is_used
                                END
                            WHERE otp_id = :otp_id
                        """),
                        {"otp_id": otp_record["otp_id"], "max_attempts": MAX_OTP_ATTEMPTS},
                    )
                    outcome = "incorrect"
                else:
                    connection.execute(
                        text("""
                            UPDATE password_reset_otps
                            SET is_verified = 1, verified_at = :verified_at
                            WHERE otp_id = :otp_id
                        """),
                        {"otp_id": otp_record["otp_id"], "verified_at": current_time},
                    )
                    outcome = "success"

        if outcome == "invalid":
            raise HTTPException(status_code=400, detail="Invalid email address or OTP.")
        if outcome == "used":
            raise HTTPException(status_code=400, detail="This OTP has already been used.")
        if outcome == "expired":
            raise HTTPException(status_code=400, detail="OTP has expired. Request a new OTP.")
        if outcome == "attempts":
            raise HTTPException(status_code=429, detail="Maximum OTP attempts exceeded.")
        if outcome == "incorrect":
            raise HTTPException(status_code=400, detail="Incorrect OTP. Please try again.")

        return {
            "message": "OTP verified successfully.",
            "verified": True,
        }
    except HTTPException:
        raise
    except Exception:
        logger.exception("OTP verification failed.")
        raise HTTPException(status_code=500, detail="Unable to verify OTP.")


@router.post("/reset-password")
def reset_password(request: ResetPassword):
    email = validate_email(request.email)
    current_time = utc_now_naive()
    outcome = None

    try:
        with engine.begin() as connection:
            user = connection.execute(
                text("SELECT user_id FROM users WHERE LOWER(email) = :email LIMIT 1"),
                {"email": email},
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
                    {"user_id": user_id},
                ).mappings().first()

                if not otp_record:
                    outcome = "invalid"
                elif otp_record["is_used"]:
                    outcome = "used"
                elif otp_record["expires_at"] <= current_time:
                    connection.execute(
                        text("UPDATE password_reset_otps SET is_used = 1 WHERE otp_id = :otp_id"),
                        {"otp_id": otp_record["otp_id"]},
                    )
                    outcome = "expired"
                elif otp_record["attempts"] >= MAX_OTP_ATTEMPTS:
                    outcome = "attempts"
                elif not otp_record["is_verified"]:
                    outcome = "not_verified"
                elif not password_hash.verify(request.otp, otp_record["otp_hash"]):
                    connection.execute(
                        text("""
                            UPDATE password_reset_otps
                            SET attempts = attempts + 1,
                                is_used = CASE
                                    WHEN attempts + 1 >= :max_attempts THEN 1
                                    ELSE is_used
                                END
                            WHERE otp_id = :otp_id
                        """),
                        {"otp_id": otp_record["otp_id"], "max_attempts": MAX_OTP_ATTEMPTS},
                    )
                    outcome = "incorrect"
                else:
                    new_password_hash = password_hash.hash(request.new_password)
                    connection.execute(
                        text("""
                            UPDATE users
                            SET password_hash = :password_hash,
                                must_change_password = 0,
                                temporary_password_expires_at = NULL,
                                token_version = token_version + 1
                            WHERE user_id = :user_id
                        """),
                        {"password_hash": new_password_hash, "user_id": user_id},
                    )
                    connection.execute(
                        text("UPDATE password_reset_otps SET is_used = 1 WHERE otp_id = :otp_id"),
                        {"otp_id": otp_record["otp_id"]},
                    )
                    outcome = "success"

        if outcome == "invalid":
            raise HTTPException(status_code=400, detail="Invalid email address or OTP.")
        if outcome == "used":
            raise HTTPException(status_code=400, detail="This OTP has already been used.")
        if outcome == "expired":
            raise HTTPException(status_code=400, detail="OTP has expired. Request a new OTP.")
        if outcome == "attempts":
            raise HTTPException(status_code=429, detail="Maximum OTP attempts exceeded.")
        if outcome == "not_verified":
            raise HTTPException(
                status_code=400,
                detail="Please verify your OTP before resetting your password.",
            )
        if outcome == "incorrect":
            raise HTTPException(status_code=400, detail="Incorrect OTP.")

        return {
            "message": "Password reset successfully.",
            "success": True,
        }
    except HTTPException:
        raise
    except Exception:
        logger.exception("Password reset failed.")
        raise HTTPException(status_code=500, detail="Unable to reset password.")
