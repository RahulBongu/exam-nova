
import asyncio
import logging
import os

from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.exc import SQLAlchemyError

from database import test_db_connection

# ==================================================
# EXISTING ROUTERS
# ==================================================

from attendance import router as attendance_router
from seating import router as seating_router
from registrations import router as registrations_router
from exams import router as exams_router
from rooms import router as rooms_router
from students import router as students_router
from qr_codes import router as qr_codes_router
from questions import router as questions_router
from exam_attempts import router as exam_attempts_router

# ==================================================
# AUTHENTICATION AND PASSWORD RESET
# ==================================================

from auth import router as auth_router, require_role
from password_reset import router as password_reset_router

# ==================================================
# STUDENT PERFORMANCE ANALYTICS
# ==================================================

from analytics import router as analytics_router

# ==================================================
# ADMIN MANAGEMENT
# ==================================================

from admins import router as admins_router

# ==================================================
# AUTOMATIC EXAMINATION SUBMISSION
# ==================================================

from auto_submission import auto_submit_expired_attempts


# ==================================================
# LOGGING CONFIGURATION
# ==================================================

logging.basicConfig(level=logging.INFO)

logger = logging.getLogger(__name__)


# ==================================================
# AUTOMATIC EXAMINATION SUBMISSION
# ==================================================

async def automatic_submission_loop():
    """
    Checks for expired online examinations every 15 seconds.
    """

    while True:

        try:

            await asyncio.to_thread(
                auto_submit_expired_attempts
            )

        except Exception:

            logger.exception(
                "Automatic examination submission failed"
            )

        await asyncio.sleep(15)


# ==================================================
# APPLICATION LIFESPAN
# ==================================================

@asynccontextmanager
async def lifespan(app: FastAPI):

    logger.info("ExamNova API starting...")

    # Start automatic submission in the background.
    submission_task = asyncio.create_task(
        automatic_submission_loop()
    )

    try:

        yield

    finally:

        # Stop the background task when the API shuts down.
        submission_task.cancel()

        try:

            await submission_task

        except asyncio.CancelledError:

            pass

        logger.info("ExamNova API stopped.")


# ==================================================
# CREATE FASTAPI APPLICATION
# ==================================================

app = FastAPI(

    title="ExamNova API",

    description=(
        "Offline and Online Examination Management System "
        "with QR Verification, Attendance, "
        "Automatic Submission, Student Performance Analytics "
        "and Secure Authentication"
    ),

    version="1.0.0",

    lifespan=lifespan,

)


# ==================================================
# CORS CONFIGURATION
# ==================================================

# Comma-separated list of allowed browser origins. Local development
# defaults to the Vite dev server; in production set ALLOWED_ORIGINS to
# your deployed frontend URL(s), e.g. https://examnova.vercel.app
allowed_origins = [
    origin.strip()
    for origin in os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]

app.add_middleware(

    CORSMiddleware,

    allow_origins=allowed_origins,

    allow_credentials=True,

    allow_methods=["*"],

    allow_headers=["*"],

)


# ==================================================
# ADMINISTRATOR ACCESS DEPENDENCY
# ==================================================

admin_dependencies = [
    Depends(require_role("ADMIN"))
]


# ==================================================
# REGISTER ADMINISTRATOR ROUTERS
# ==================================================

app.include_router(

    seating_router,

    dependencies=admin_dependencies

)

app.include_router(

    exams_router,

    dependencies=admin_dependencies

)

app.include_router(

    rooms_router,

    dependencies=admin_dependencies

)


# ==================================================
# REGISTER GENERAL ROUTERS
# ==================================================

app.include_router(registrations_router)

app.include_router(students_router)

app.include_router(attendance_router)

app.include_router(qr_codes_router)

app.include_router(questions_router)


# ==================================================
# ONLINE EXAMINATION ATTEMPTS
# ==================================================

app.include_router(
    exam_attempts_router
)


# ==================================================
# STUDENT PERFORMANCE ANALYTICS
# ==================================================

app.include_router(
    analytics_router
)


# ==================================================
# ADMIN MANAGEMENT
# ==================================================

app.include_router(
    admins_router
)


# ==================================================
# AUTHENTICATION ROUTES
# ==================================================

app.include_router(
    auth_router
)


# ==================================================
# PASSWORD RESET ROUTES
# ==================================================

app.include_router(
    password_reset_router
)


# ==================================================
# HOME API
# ==================================================

@app.get("/")
def home():

    return {

        "message": "Welcome to ExamNova API",

        "status": "running",

        "application": "ExamNova",

        "version": "1.0.0",

    }


# ==================================================
# HEALTH CHECK API
# ==================================================

@app.get("/health")
def health_check():

    return {

        "status": "ok",

        "message": "ExamNova API is running",

    }


# ==================================================
# DATABASE HEALTH CHECK API
# ==================================================

@app.get("/db-health")
def database_health_check():

    try:

        database_name = test_db_connection()

        return {

            "status": "connected",

            "database": database_name,

        }

    except SQLAlchemyError:

        raise HTTPException(

            status_code=503,

            detail="Database connection failed",

        )
