
import os
import smtplib

from email.message import EmailMessage
from dotenv import load_dotenv

# Load credentials from backend/.env
load_dotenv()


def send_otp_email(receiver_email: str, otp: str):
    """
    Send an ExamNova password-reset OTP through Gmail SMTP.
    """

    mail_username = os.getenv("MAIL_USERNAME")
    mail_password = os.getenv("MAIL_PASSWORD")
    mail_from = os.getenv("MAIL_FROM")
    mail_server = os.getenv("MAIL_SERVER", "smtp.gmail.com")
    mail_port = int(os.getenv("MAIL_PORT", "587"))

    if not all([mail_username, mail_password, mail_from]):
        raise ValueError(
            "Email configuration is missing. Check your backend .env file."
        )

    message = EmailMessage()
    message["Subject"] = "ExamNova - Password Reset OTP"
    message["From"] = mail_from
    message["To"] = receiver_email

    message.set_content(f"""
Hello,

We received a request to reset your ExamNova password.

Your verification OTP is: {otp}

This OTP is valid for 5 minutes.

If you did not request this password reset, please ignore this email.

Regards,
ExamNova Support Team
""")

    try:
        with smtplib.SMTP(mail_server, mail_port, timeout=20) as server:
            server.ehlo()
            server.starttls()
            server.ehlo()

            server.login(mail_username, mail_password)
            server.send_message(message)

        return True

    except Exception as error:
        print("ExamNova email sending failed:", str(error))
        raise
