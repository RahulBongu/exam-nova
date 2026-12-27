
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from database import engine
from auth import get_current_user, require_role


router = APIRouter(
    prefix="/questions",
    tags=["Question Management"],
)


class QuestionCreate(BaseModel):
    exam_id: int = Field(gt=0)
    question_text: str = Field(min_length=1)
    option_a: str = Field(min_length=1)
    option_b: str = Field(min_length=1)
    option_c: str = Field(min_length=1)
    option_d: str = Field(min_length=1)
    correct_option: Literal["A", "B", "C", "D"]
    marks: Decimal = Field(
        default=Decimal("1.00"),
        gt=0,
        max_digits=6,
        decimal_places=2,
    )

    @field_validator(
        "question_text",
        "option_a",
        "option_b",
        "option_c",
        "option_d",
    )
    @classmethod
    def validate_text(cls, value):
        value = value.strip()

        if not value:
            raise ValueError("This field cannot be empty")

        return value


# --------------------------------------------------
# ADMIN: CREATE QUESTION
# --------------------------------------------------

@router.post("/")
def create_question(
    question: QuestionCreate,
    admin=Depends(require_role("ADMIN")),
):
    try:
        with engine.begin() as connection:

            exam = connection.execute(
                text("""
                    SELECT exam_id
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": question.exam_id},
            ).first()

            if not exam:
                raise HTTPException(
                    status_code=404,
                    detail="Examination not found",
                )

            result = connection.execute(
                text("""
                    INSERT INTO questions (
                        exam_id,
                        question_text,
                        option_a,
                        option_b,
                        option_c,
                        option_d,
                        correct_option,
                        marks
                    )
                    VALUES (
                        :exam_id,
                        :question_text,
                        :option_a,
                        :option_b,
                        :option_c,
                        :option_d,
                        :correct_option,
                        :marks
                    )
                """),
                {
                    "exam_id": question.exam_id,
                    "question_text": question.question_text,
                    "option_a": question.option_a,
                    "option_b": question.option_b,
                    "option_c": question.option_c,
                    "option_d": question.option_d,
                    "correct_option": question.correct_option,
                    "marks": question.marks,
                },
            )

            question_id = result.lastrowid

        return {
            "message": "Question created successfully",
            "question_id": question_id,
            "exam_id": question.exam_id,
        }

    except HTTPException:
        raise

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Database operation failed",
        )


# --------------------------------------------------
# STUDENT: GET QUESTIONS FOR REGISTERED ONLINE EXAM
# --------------------------------------------------

@router.get("/student/exam/{exam_id}")
def get_student_exam_questions(
    exam_id: int,
    current_user=Depends(require_role("STUDENT")),
):
    student_id = current_user.get("student_id")

    if not student_id:
        raise HTTPException(
            status_code=403,
            detail="This account is not linked to a student record",
        )

    try:
        with engine.connect() as connection:

            exam = connection.execute(
                text("""
                    SELECT exam_id
                    FROM exams
                    WHERE exam_id = :exam_id
                      AND mode = 'ONLINE'
                """),
                {"exam_id": exam_id},
            ).first()

            if not exam:
                raise HTTPException(
                    status_code=404,
                    detail="Online examination not found",
                )

            registration = connection.execute(
                text("""
                    SELECT exam_id, student_id
                    FROM exam_registrations
                    WHERE exam_id = :exam_id
                      AND student_id = :student_id
                    LIMIT 1
                """),
                {
                    "exam_id": exam_id,
                    "student_id": student_id,
                },
            ).first()

            if not registration:
                raise HTTPException(
                    status_code=403,
                    detail="You are not registered for this examination",
                )

            attempt_window = connection.execute(
                text("""
                    SELECT
                        ea.attempt_id,
                        NOW() AS db_now,
                        (TIMESTAMP(e.exam_date, e.start_time) - INTERVAL 330 MINUTE) AS start_datetime,
                        (TIMESTAMP(e.exam_date, e.end_time) - INTERVAL 330 MINUTE) AS end_datetime
                    FROM exams e
                    LEFT JOIN exam_attempts ea
                        ON ea.exam_id = e.exam_id
                        AND ea.student_id = :student_id
                        AND ea.status = 'IN_PROGRESS'
                    WHERE e.exam_id = :exam_id
                """),
                {"exam_id": exam_id, "student_id": student_id},
            ).mappings().first()

            if not attempt_window or attempt_window["attempt_id"] is None:
                raise HTTPException(
                    status_code=403,
                    detail="Start an in-progress examination attempt before viewing questions",
                )
            if attempt_window["db_now"] < attempt_window["start_datetime"]:
                raise HTTPException(
                    status_code=409,
                    detail="The examination has not started yet",
                )
            if attempt_window["db_now"] >= attempt_window["end_datetime"]:
                raise HTTPException(
                    status_code=409,
                    detail="The examination time has ended",
                )

            result = connection.execute(
                text("""
                    SELECT
                        question_id,
                        exam_id,
                        question_text,
                        option_a,
                        option_b,
                        option_c,
                        option_d,
                        marks
                    FROM questions
                    WHERE exam_id = :exam_id
                    ORDER BY question_id
                """),
                {"exam_id": exam_id},
            )

            questions = [
                dict(row)
                for row in result.mappings().all()
            ]

        return {
            "exam_id": exam_id,
            "total_questions": len(questions),
            "questions": questions,
        }

    except HTTPException:
        raise

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Database operation failed",
        )


# --------------------------------------------------
# ADMIN: VIEW ALL QUESTIONS INCLUDING ANSWER KEY
# --------------------------------------------------

@router.get("/exam/{exam_id}")
def get_exam_questions(
    exam_id: int,
    admin=Depends(require_role("ADMIN")),
):
    try:
        with engine.connect() as connection:

            exam = connection.execute(
                text("""
                    SELECT exam_id
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": exam_id},
            ).first()

            if not exam:
                raise HTTPException(
                    status_code=404,
                    detail="Examination not found",
                )

            result = connection.execute(
                text("""
                    SELECT
                        question_id,
                        exam_id,
                        question_text,
                        option_a,
                        option_b,
                        option_c,
                        option_d,
                        correct_option,
                        marks
                    FROM questions
                    WHERE exam_id = :exam_id
                    ORDER BY question_id
                """),
                {"exam_id": exam_id},
            )

            questions = [
                dict(row)
                for row in result.mappings().all()
            ]

        return {
            "exam_id": exam_id,
            "total_questions": len(questions),
            "questions": questions,
        }

    except HTTPException:
        raise

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Database operation failed",
        )


# --------------------------------------------------
# ADMIN: DELETE QUESTION
# --------------------------------------------------

@router.delete("/{question_id}")
def delete_question(
    question_id: int,
    admin=Depends(require_role("ADMIN")),
):
    try:
        with engine.begin() as connection:

            question = connection.execute(
                text("""
                    SELECT question_id
                    FROM questions
                    WHERE question_id = :question_id
                """),
                {"question_id": question_id},
            ).first()

            if not question:
                raise HTTPException(
                    status_code=404,
                    detail="Question not found",
                )

            # Protect questions that already have answers.
            existing_answer = connection.execute(
                text("""
                    SELECT answer_id
                    FROM answers
                    WHERE question_id = :question_id
                    LIMIT 1
                """),
                {"question_id": question_id},
            ).first()

            if existing_answer:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        "This question has student answers "
                        "and cannot be deleted."
                    ),
                )

            connection.execute(
                text("""
                    DELETE FROM questions
                    WHERE question_id = :question_id
                """),
                {"question_id": question_id},
            )

        return {
            "message": "Question deleted successfully",
            "question_id": question_id,
        }

    except HTTPException:
        raise

    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Database operation failed",
        )
