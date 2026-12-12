from datetime import date, time
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from database import engine

router = APIRouter(prefix="/exams", tags=["Exams"])


class ExamBase(BaseModel):
    exam_name: str = Field(min_length=1, max_length=150)
    subject: str = Field(min_length=1, max_length=100)
    exam_date: date
    start_time: time
    end_time: time
    mode: Literal["OFFLINE", "ONLINE"]

    @model_validator(mode="after")
    def validate_exam_times(self):
        if not self.exam_name.strip() or not self.subject.strip():
            raise ValueError("Exam name and subject are required")
        if self.end_time <= self.start_time:
            raise ValueError("End time must be later than start time")
        return self


class ExamCreate(ExamBase):
    pass


class ExamUpdate(ExamBase):
    pass


@router.get("/")
def get_exams():
    try:
        with engine.connect() as connection:
            result = connection.execute(
                text("""
                    SELECT
                        e.exam_id,
                        e.exam_name,
                        e.subject,
                        e.exam_date,
                        e.start_time,
                        e.end_time,
                        e.mode,
                        COALESCE(e.results_published, 0) AS results_published,
                        COUNT(DISTINCT er.registration_id) AS registered_count,
                        COUNT(DISTINCT q.question_id) AS question_count
                    FROM exams e
                    LEFT JOIN exam_registrations er
                        ON er.exam_id = e.exam_id
                    LEFT JOIN questions q
                        ON q.exam_id = e.exam_id
                    GROUP BY
                        e.exam_id,
                        e.exam_name,
                        e.subject,
                        e.exam_date,
                        e.start_time,
                        e.end_time,
                        e.mode,
                        e.results_published
                    ORDER BY e.exam_date, e.start_time
                """)
            )

            exams = [dict(row._mapping) for row in result]
            return {
                "count": len(exams),
                "exams": exams,
            }
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not retrieve exams from the database",
        )


@router.post("/")
def create_exam(exam: ExamCreate):
    try:
        with engine.begin() as connection:
            result = connection.execute(
                text("""
                    INSERT INTO exams (
                        exam_name,
                        subject,
                        exam_date,
                        start_time,
                        end_time,
                        mode
                    )
                    VALUES (
                        :exam_name,
                        :subject,
                        :exam_date,
                        :start_time,
                        :end_time,
                        :mode
                    )
                """),
                {
                    "exam_name": exam.exam_name.strip(),
                    "subject": exam.subject.strip(),
                    "exam_date": exam.exam_date,
                    "start_time": exam.start_time,
                    "end_time": exam.end_time,
                    "mode": exam.mode,
                },
            )

            new_exam_id = result.lastrowid
            new_exam = connection.execute(
                text("""
                    SELECT
                        exam_id,
                        exam_name,
                        subject,
                        exam_date,
                        start_time,
                        end_time,
                        mode,
                        COALESCE(results_published, 0) AS results_published
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": new_exam_id},
            ).mappings().first()

            return {
                "message": "Examination created successfully",
                "exam": dict(new_exam),
            }
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not create examination. Please check the database.",
        )


@router.put("/{exam_id}")
def update_exam(exam_id: int, exam: ExamUpdate):
    if exam_id <= 0:
        raise HTTPException(status_code=400, detail="Invalid exam ID")

    try:
        with engine.begin() as connection:
            existing = connection.execute(
                text("""
                    SELECT exam_id, mode
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": exam_id},
            ).mappings().first()

            if not existing:
                raise HTTPException(status_code=404, detail="Examination not found")

            if existing["mode"] != exam.mode:
                if exam.mode == "ONLINE":
                    has_seating = connection.execute(
                        text("""
                            SELECT assignment_id
                            FROM seating_assignments
                            WHERE exam_id = :exam_id
                            LIMIT 1
                        """),
                        {"exam_id": exam_id},
                    ).first()
                    if has_seating:
                        raise HTTPException(
                            status_code=409,
                            detail="Clear seating assignments before switching this exam to ONLINE mode",
                        )
                else:
                    has_questions = connection.execute(
                        text("""
                            SELECT question_id
                            FROM questions
                            WHERE exam_id = :exam_id
                            LIMIT 1
                        """),
                        {"exam_id": exam_id},
                    ).first()
                    has_attempts = connection.execute(
                        text("""
                            SELECT attempt_id
                            FROM exam_attempts
                            WHERE exam_id = :exam_id
                            LIMIT 1
                        """),
                        {"exam_id": exam_id},
                    ).first()
                    if has_questions or has_attempts:
                        raise HTTPException(
                            status_code=409,
                            detail="Cannot switch to OFFLINE mode when questions or online attempts exist",
                        )

            connection.execute(
                text("""
                    UPDATE exams
                    SET
                        exam_name = :exam_name,
                        subject = :subject,
                        exam_date = :exam_date,
                        start_time = :start_time,
                        end_time = :end_time,
                        mode = :mode
                    WHERE exam_id = :exam_id
                """),
                {
                    "exam_name": exam.exam_name.strip(),
                    "subject": exam.subject.strip(),
                    "exam_date": exam.exam_date,
                    "start_time": exam.start_time,
                    "end_time": exam.end_time,
                    "mode": exam.mode,
                    "exam_id": exam_id,
                },
            )

            updated = connection.execute(
                text("""
                    SELECT
                        exam_id,
                        exam_name,
                        subject,
                        exam_date,
                        start_time,
                        end_time,
                        mode,
                        COALESCE(results_published, 0) AS results_published
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": exam_id},
            ).mappings().first()

        return {
            "message": "Examination updated successfully",
            "exam": dict(updated),
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not update examination",
        )


@router.delete("/{exam_id}")
def delete_exam(exam_id: int):
    if exam_id <= 0:
        raise HTTPException(status_code=400, detail="Invalid exam ID")

    try:
        with engine.begin() as connection:
            existing = connection.execute(
                text("SELECT exam_id FROM exams WHERE exam_id = :exam_id"),
                {"exam_id": exam_id},
            ).first()

            if not existing:
                raise HTTPException(status_code=404, detail="Examination not found")

            has_registrations = connection.execute(
                text("""
                    SELECT registration_id
                    FROM exam_registrations
                    WHERE exam_id = :exam_id
                    LIMIT 1
                """),
                {"exam_id": exam_id},
            ).first()

            has_attempts = connection.execute(
                text("""
                    SELECT attempt_id
                    FROM exam_attempts
                    WHERE exam_id = :exam_id
                    LIMIT 1
                """),
                {"exam_id": exam_id},
            ).first()

            if has_registrations or has_attempts:
                raise HTTPException(
                    status_code=409,
                    detail="Cannot delete examination with existing student registrations or attempts",
                )

            connection.execute(
                text("DELETE FROM questions WHERE exam_id = :exam_id"),
                {"exam_id": exam_id},
            )
            connection.execute(
                text("DELETE FROM exams WHERE exam_id = :exam_id"),
                {"exam_id": exam_id},
            )

        return {
            "message": "Examination deleted successfully",
            "exam_id": exam_id,
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not delete examination",
        )
