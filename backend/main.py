import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.exc import SQLAlchemyError

from admins import router as admins_router
from analytics import router as analytics_router
from attendance import router as attendance_router
from auth import require_role, router as auth_router
from auto_submission import auto_submit_expired_attempts
from database import test_db_connection
from exam_attempts import router as exam_attempts_router
from exams import router as exams_router
from password_reset import router as password_reset_router
from qr_codes import router as qr_codes_router
from questions import router as questions_router
from registrations import router as registrations_router
from rooms import router as rooms_router
from seating import router as seating_router
from students import router as students_router

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


async def automatic_submission_loop():
    """Checks for expired online examinations every 15 seconds."""
    while True:
        try:
            await asyncio.to_thread(auto_submit_expired_attempts)
        except Exception:
            logger.exception("Automatic examination submission failed")
        await asyncio.sleep(15)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("ExamNova API starting...")
    submission_task = asyncio.create_task(automatic_submission_loop())
    try:
        yield
    finally:
        submission_task.cancel()
        try:
            await submission_task
        except asyncio.CancelledError:
            pass
        logger.info("ExamNova API stopped.")


app = FastAPI(
    title="ExamNova API",
    description=(
        "Offline and Online Examination Management System with QR Verification, "
        "Attendance, Automatic Submission, Student Performance Analytics "
        "and Secure Authentication"
    ),
    version="1.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

admin_dependencies = [Depends(require_role("ADMIN"))]

app.include_router(seating_router)
app.include_router(exams_router, dependencies=admin_dependencies)
app.include_router(rooms_router, dependencies=admin_dependencies)
app.include_router(registrations_router)
app.include_router(students_router)
app.include_router(attendance_router)
app.include_router(qr_codes_router)
app.include_router(questions_router)
app.include_router(exam_attempts_router)
app.include_router(analytics_router)
app.include_router(admins_router)
app.include_router(auth_router)
app.include_router(password_reset_router)


@app.get("/")
def home():
    return {
        "message": "Welcome to ExamNova API",
        "status": "running",
        "application": "ExamNova",
        "version": "1.1.0",
    }


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "message": "ExamNova API is running",
    }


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
