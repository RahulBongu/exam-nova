from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from auth import require_role
from database import engine

router = APIRouter(
    prefix="/questions",
    tags=["Question Management"],
)


class QuestionInput(BaseModel):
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
    def validate_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be empty")
        return value


class QuestionCreate(QuestionInput):
    exam_id: int = Field(gt=0)


class QuestionBulkCreate(BaseModel):
    exam_id: int = Field(gt=0)
    questions: list[QuestionInput] = Field(min_length=1, max_length=200)


@router.post("/")
def create_question(
    question: QuestionCreate,
    admin=Depends(require_role("ADMIN")),
):
    try:
        with engine.begin() as connection:
            exam = connection.execute(
                text("SELECT exam_id FROM exams WHERE exam_id = :exam_id"),
                {"exam_id": question.exam_id},
            ).first()
            if not exam:
                raise HTTPException(status_code=404, detail="Examination not found")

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
        raise HTTPException(status_code=503, detail="Database operation failed")


@router.post("/bulk")
def create_questions_bulk(
    payload: QuestionBulkCreate,
    admin=Depends(require_role("ADMIN")),
):
    try:
        with engine.begin() as connection:
            exam = connection.execute(
                text("SELECT exam_id FROM exams WHERE exam_id = :exam_id"),
                {"exam_id": payload.exam_id},
            ).first()
            if not exam:
                raise HTTPException(status_code=404, detail="Examination not found")

            created_ids = []
            for item in payload.questions:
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
                        "exam_id": payload.exam_id,
                        "question_text": item.question_text,
                        "option_a": item.option_a,
                        "option_b": item.option_b,
                        "option_c": item.option_c,
                        "option_d": item.option_d,
                        "correct_option": item.correct_option,
                        "marks": item.marks,
                    },
                )
                created_ids.append(result.lastrowid)

        return {
            "message": f"Added {len(created_ids)} question(s) successfully",
            "exam_id": payload.exam_id,
            "created_count": len(created_ids),
            "question_ids": created_ids,
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail="Database operation failed")


@router.put("/{question_id}")
def update_question(
    question_id: int,
    question: QuestionInput,
    admin=Depends(require_role("ADMIN")),
):
    if question_id <= 0:
        raise HTTPException(status_code=400, detail="Invalid question ID")

    try:
        with engine.begin() as connection:
            existing = connection.execute(
                text("SELECT question_id, exam_id FROM questions WHERE question_id = :question_id"),
                {"question_id": question_id},
            ).mappings().first()
            if not existing:
                raise HTTPException(status_code=404, detail="Question not found")

            has_answers = connection.execute(
                text("SELECT answer_id FROM answers WHERE question_id = :question_id LIMIT 1"),
                {"question_id": question_id},
            ).first()
            if has_answers:
                raise HTTPException(
                    status_code=409,
                    detail="This question already has student answers and cannot be modified.",
                )

            connection.execute(
                text("""
                    UPDATE questions
                    SET
                        question_text = :question_text,
                        option_a = :option_a,
                        option_b = :option_b,
                        option_c = :option_c,
                        option_d = :option_d,
                        correct_option = :correct_option,
                        marks = :marks
                    WHERE question_id = :question_id
                """),
                {
                    "question_text": question.question_text,
                    "option_a": question.option_a,
                    "option_b": question.option_b,
                    "option_c": question.option_c,
                    "option_d": question.option_d,
                    "correct_option": question.correct_option,
                    "marks": question.marks,
                    "question_id": question_id,
                },
            )

        return {
            "message": "Question updated successfully",
            "question_id": question_id,
            "exam_id": existing["exam_id"],
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail="Database operation failed")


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
                {"exam_id": exam_id, "student_id": student_id},
            ).first()

            if not registration:
                raise HTTPException(
                    status_code=403,
                    detail="You are not registered for this examination",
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

            questions = [dict(row) for row in result.mappings().all()]

        return {
            "exam_id": exam_id,
            "total_questions": len(questions),
            "questions": questions,
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail="Database operation failed")


@router.get("/exam/{exam_id}")
def get_exam_questions(
    exam_id: int,
    admin=Depends(require_role("ADMIN")),
):
    try:
        with engine.connect() as connection:
            exam = connection.execute(
                text("SELECT exam_id FROM exams WHERE exam_id = :exam_id"),
                {"exam_id": exam_id},
            ).first()

            if not exam:
                raise HTTPException(status_code=404, detail="Examination not found")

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

            questions = [dict(row) for row in result.mappings().all()]

        total_marks = sum(float(q["marks"] or 0) for q in questions)

        return {
            "exam_id": exam_id,
            "total_questions": len(questions),
            "total_marks": total_marks,
            "questions": questions,
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail="Database operation failed")


@router.delete("/{question_id}")
def delete_question(
    question_id: int,
    admin=Depends(require_role("ADMIN")),
):
    try:
        with engine.begin() as connection:
            question = connection.execute(
                text("SELECT question_id FROM questions WHERE question_id = :question_id"),
                {"question_id": question_id},
            ).first()

            if not question:
                raise HTTPException(status_code=404, detail="Question not found")

            existing_answer = connection.execute(
                text("SELECT answer_id FROM answers WHERE question_id = :question_id LIMIT 1"),
                {"question_id": question_id},
            ).first()

            if existing_answer:
                raise HTTPException(
                    status_code=409,
                    detail="This question has student answers and cannot be deleted.",
                )

            connection.execute(
                text("DELETE FROM questions WHERE question_id = :question_id"),
                {"question_id": question_id},
            )

        return {
            "message": "Question deleted successfully",
            "question_id": question_id,
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail="Database operation failed")
