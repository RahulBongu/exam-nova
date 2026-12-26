from datetime import date, time
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from database import engine

router = APIRouter(prefix="/exams", tags=["Exams"])


# Request model for creating an examination
class ExamCreate(BaseModel):
    exam_name: str = Field(min_length=1, max_length=150)
    subject: str = Field(min_length=1, max_length=100)
    exam_date: date
    start_time: time
    end_time: time
    mode: Literal["OFFLINE", "ONLINE"]

    @model_validator(mode="after")
    def validate_exam_times(self):
        if self.end_time <= self.start_time:
            raise ValueError("End time must be later than start time")
        return self


# GET: Retrieve all examinations
@router.get("/")
def get_exams():
    try:
        with engine.connect() as connection:
            result = connection.execute(
                text("""
                    SELECT
                        exam_id,
                        exam_name,
                        subject,
                        exam_date,
                        start_time,
                        end_time,
                        mode
                    FROM exams
                    ORDER BY exam_date, start_time
                """)
            )

            exams = [
                dict(row._mapping)
                for row in result
            ]

            return {
                "count": len(exams),
                "exams": exams
            }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not retrieve exams from the database"
        )


# POST: Create a new examination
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
                    "mode": exam.mode
                }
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
                        mode
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": new_exam_id}
            ).mappings().first()

            return {
                "message": "Examination created successfully",
                "exam": dict(new_exam)
            }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not create examination. Please check the database."
        )


# PUT: Update an existing examination
@router.put("/{exam_id}")
def update_exam(exam_id: int, exam: ExamCreate):
    try:
        with engine.begin() as connection:
            result = connection.execute(
                text("""
                    UPDATE exams
                    SET exam_name = :exam_name,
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
                    "exam_id": exam_id
                }
            )

            if result.rowcount == 0:
                raise HTTPException(
                    status_code=404,
                    detail="Examination not found"
                )

            updated_exam = connection.execute(
                text("""
                    SELECT
                        exam_id,
                        exam_name,
                        subject,
                        exam_date,
                        start_time,
                        end_time,
                        mode,
                        results_published
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": exam_id}
            ).mappings().first()

            return {
                "message": "Examination updated successfully",
                "exam": dict(updated_exam)
            }

    except HTTPException:
        raise

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not update examination. Please check the database."
        )


# DELETE: Delete an examination
@router.delete("/{exam_id}")
def delete_exam(exam_id: int):
    try:
        with engine.begin() as connection:
            result = connection.execute(
                text("DELETE FROM exams WHERE exam_id = :exam_id"),
                {"exam_id": exam_id}
            )

            if result.rowcount == 0:
                raise HTTPException(
                    status_code=404,
                    detail="Examination not found"
                )

            return {
                "message": "Examination deleted successfully",
                "exam_id": exam_id
            }

    except HTTPException:
        raise

    except IntegrityError:
        raise HTTPException(
            status_code=409,
            detail=(
                "This examination cannot be deleted because it is "
                "referenced by registrations, questions or attempts. "
                "Remove those records first."
            )
        )

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Could not delete examination. Please check the database."
        )