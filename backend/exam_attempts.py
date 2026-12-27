
import traceback
from datetime import timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from database import engine
from auth import require_role


router = APIRouter(
    prefix="/attempts",
    tags=["Online Examination Attempts"]
)


# ---------------------------------------------------------
# REQUEST MODELS
# ---------------------------------------------------------

class StartAttemptRequest(BaseModel):
    exam_id: int


class SaveAnswerRequest(BaseModel):
    selected_option: str = Field(min_length=1, max_length=500)


class PublicationRequest(BaseModel):
    published: bool


# ---------------------------------------------------------
# EXAM SCHEDULE VALIDATION
# ---------------------------------------------------------

def iso_utc(value):
    """Serialize a naive UTC datetime from MySQL as an ISO-8601 Z string."""
    if value is None:
        return None
    return value.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")


def validate_exam_schedule(exam):

    with engine.connect() as connection:
        schedule = connection.execute(
            text("""
                SELECT
                    NOW() AS db_now,
                    (TIMESTAMP(exam_date, start_time) - INTERVAL 330 MINUTE) AS start_datetime,
                    (TIMESTAMP(exam_date, end_time) - INTERVAL 330 MINUTE) AS end_datetime
                FROM exams
                WHERE exam_id = :exam_id
            """),
            {"exam_id": exam["exam_id"]}
        ).mappings().first()

    if not schedule:
        raise HTTPException(
            status_code=404,
            detail="Examination not found"
        )

    if schedule["db_now"] < schedule["start_datetime"]:
        raise HTTPException(
            status_code=409,
            detail="The examination has not started yet"
        )

    if schedule["db_now"] >= schedule["end_datetime"]:
        raise HTTPException(
            status_code=409,
            detail="The examination time has ended"
        )


# ---------------------------------------------------------
# START OR RESUME EXAMINATION
# ---------------------------------------------------------

@router.post("/start")
def start_exam_attempt(
    request: StartAttemptRequest,
    current_user=Depends(require_role("STUDENT"))
):

    student_id = current_user["student_id"]

    try:
        with engine.begin() as connection:

            # Check examination
            exam = connection.execute(
                text("""
                    SELECT *
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": request.exam_id}
            ).mappings().first()

            if not exam:
                raise HTTPException(
                    status_code=404,
                    detail="Examination not found"
                )

            if exam["mode"] != "ONLINE":
                raise HTTPException(
                    status_code=400,
                    detail="This examination is not an online examination"
                )

            # Check examination schedule
            schedule = connection.execute(
                text("""
                    SELECT
                        NOW() AS db_now,
                        (TIMESTAMP(exam_date, start_time) - INTERVAL 330 MINUTE) AS start_datetime,
                        (TIMESTAMP(exam_date, end_time) - INTERVAL 330 MINUTE) AS end_datetime
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": request.exam_id}
            ).mappings().first()

            if not schedule:
                raise HTTPException(
                    status_code=404,
                    detail="Examination schedule not found"
                )

            if schedule["db_now"] < schedule["start_datetime"]:
                raise HTTPException(
                    status_code=409,
                    detail="The examination has not started yet"
                )

            if schedule["db_now"] >= schedule["end_datetime"]:
                raise HTTPException(
                    status_code=409,
                    detail="The examination time has ended"
                )

            # Check student registration
            registration = connection.execute(
                text("""
                    SELECT registration_id
                    FROM exam_registrations
                    WHERE exam_id = :exam_id
                    AND student_id = :student_id
                """),
                {
                    "exam_id": request.exam_id,
                    "student_id": student_id
                }
            ).first()

            if not registration:
                raise HTTPException(
                    status_code=403,
                    detail="You are not registered for this examination"
                )

            # Check available questions
            question_count = connection.execute(
                text("""
                    SELECT COUNT(*)
                    FROM questions
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": request.exam_id}
            ).scalar()

            if not question_count:
                raise HTTPException(
                    status_code=400,
                    detail="No questions are available for this examination"
                )

            # Check previous attempt
            existing_attempt = connection.execute(
                text("""
                    SELECT *
                    FROM exam_attempts
                    WHERE exam_id = :exam_id
                    AND student_id = :student_id
                    ORDER BY attempt_id DESC
                    LIMIT 1
                """),
                {
                    "exam_id": request.exam_id,
                    "student_id": student_id
                }
            ).mappings().first()

            if existing_attempt:

                if existing_attempt["status"] == "SUBMITTED":
                    raise HTTPException(
                        status_code=409,
                        detail="This examination has already been submitted"
                    )

                if existing_attempt["status"] == "IN_PROGRESS":
                    return {
                        "message": "Resuming existing examination",
                        "attempt_id": existing_attempt["attempt_id"],
                        "exam_id": request.exam_id,
                        "status": "IN_PROGRESS",
                        "server_now": iso_utc(schedule["db_now"]),
                        "ends_at": iso_utc(schedule["end_datetime"]),
                    }

                connection.execute(
                    text("""
                        UPDATE exam_attempts
                        SET status = 'IN_PROGRESS',
                            started_at = NOW(),
                            submitted_at = NULL,
                            score = NULL,
                            total_marks = NULL
                        WHERE attempt_id = :attempt_id
                    """),
                    {
                        "attempt_id": existing_attempt["attempt_id"]
                    }
                )

                return {
                    "message": "Examination restarted successfully",
                    "attempt_id": existing_attempt["attempt_id"],
                    "exam_id": request.exam_id,
                    "status": "IN_PROGRESS",
                    "server_now": iso_utc(schedule["db_now"]),
                    "ends_at": iso_utc(schedule["end_datetime"]),
                }

            # Create new attempt
            result = connection.execute(
                text("""
                    INSERT INTO exam_attempts
                    (
                        exam_id,
                        student_id,
                        started_at,
                        status
                    )
                    VALUES
                    (
                        :exam_id,
                        :student_id,
                        NOW(),
                        'IN_PROGRESS'
                    )
                """),
                {
                    "exam_id": request.exam_id,
                    "student_id": student_id
                }
            )

            attempt_id = result.lastrowid

        return {
            "message": "Examination started successfully",
            "attempt_id": attempt_id,
            "exam_id": request.exam_id,
            "status": "IN_PROGRESS",
            "server_now": iso_utc(schedule["db_now"]),
            "ends_at": iso_utc(schedule["end_datetime"]),
        }

    except SQLAlchemyError as e:

        print("EXAM ATTEMPT DATABASE ERROR:", repr(e))
        traceback.print_exc()

        raise HTTPException(
            status_code=500,
            detail="Database error while starting examination"
        )


# ---------------------------------------------------------
# GET CURRENT ATTEMPT AND SAVED ANSWERS
# ---------------------------------------------------------

@router.get("/{attempt_id}")
def get_exam_attempt(
    attempt_id: int,
    current_user=Depends(require_role("STUDENT"))
):

    student_id = current_user["student_id"]

    try:
        with engine.connect() as connection:

            attempt = connection.execute(
                text("""
                    SELECT
                        ea.attempt_id,
                        ea.exam_id,
                        ea.student_id,
                        ea.started_at,
                        ea.status
                    FROM exam_attempts ea
                    WHERE ea.attempt_id = :attempt_id
                    AND ea.student_id = :student_id
                """),
                {
                    "attempt_id": attempt_id,
                    "student_id": student_id
                }
            ).mappings().first()

            if not attempt:
                raise HTTPException(
                    status_code=404,
                    detail="Examination attempt not found"
                )

            if attempt["status"] != "IN_PROGRESS":
                raise HTTPException(
                    status_code=409,
                    detail="This examination attempt is not in progress"
                )

            schedule = connection.execute(
                text("""
                    SELECT
                        NOW() AS db_now,
                        (TIMESTAMP(exam_date, end_time) - INTERVAL 330 MINUTE) AS end_datetime
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": attempt["exam_id"]}
            ).mappings().first()

            if (
                not schedule
                or schedule["db_now"] >= schedule["end_datetime"]
            ):
                raise HTTPException(
                    status_code=409,
                    detail="The examination time has ended"
                )

            saved_answers = connection.execute(
                text("""
                    SELECT
                        question_id,
                        answer_text
                    FROM answers
                    WHERE attempt_id = :attempt_id
                """),
                {"attempt_id": attempt_id}
            ).mappings().all()

        return {
            "attempt_id": attempt["attempt_id"],
            "exam_id": attempt["exam_id"],
            "status": attempt["status"],
            "server_now": iso_utc(schedule["db_now"]),
            "ends_at": iso_utc(schedule["end_datetime"]),
            "saved_answers": {
                str(answer["question_id"]): answer["answer_text"]
                for answer in saved_answers
            }
        }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Database error while retrieving examination attempt"
        )


# ---------------------------------------------------------
# SAVE STUDENT ANSWER
# ---------------------------------------------------------

@router.put("/{attempt_id}/answers/{question_id}")
def save_exam_answer(
    attempt_id: int,
    question_id: int,
    request: SaveAnswerRequest,
    current_user=Depends(require_role("STUDENT"))
):

    student_id = current_user["student_id"]

    try:
        with engine.begin() as connection:

            attempt = connection.execute(
                text("""
                    SELECT
                        attempt_id,
                        exam_id,
                        status
                    FROM exam_attempts
                    WHERE attempt_id = :attempt_id
                    AND student_id = :student_id
                """),
                {
                    "attempt_id": attempt_id,
                    "student_id": student_id
                }
            ).mappings().first()

            if not attempt:
                raise HTTPException(
                    status_code=404,
                    detail="Examination attempt not found"
                )

            if attempt["status"] != "IN_PROGRESS":
                raise HTTPException(
                    status_code=409,
                    detail="This examination is not in progress"
                )

            schedule = connection.execute(
                text("""
                    SELECT
                        NOW() AS db_now,
                        (TIMESTAMP(exam_date, end_time) - INTERVAL 330 MINUTE) AS end_datetime
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": attempt["exam_id"]}
            ).mappings().first()

            if (
                not schedule
                or schedule["db_now"] >= schedule["end_datetime"]
            ):
                raise HTTPException(
                    status_code=409,
                    detail="The examination time has ended"
                )

            question = connection.execute(
                text("""
                    SELECT question_id
                    FROM questions
                    WHERE question_id = :question_id
                    AND exam_id = :exam_id
                """),
                {
                    "question_id": question_id,
                    "exam_id": attempt["exam_id"]
                }
            ).first()

            if not question:
                raise HTTPException(
                    status_code=404,
                    detail="Question not found for this examination"
                )

            existing_answer = connection.execute(
                text("""
                    SELECT answer_id
                    FROM answers
                    WHERE attempt_id = :attempt_id
                    AND question_id = :question_id
                """),
                {
                    "attempt_id": attempt_id,
                    "question_id": question_id
                }
            ).first()

            if existing_answer:

                connection.execute(
                    text("""
                        UPDATE answers
                        SET answer_text = :answer_text
                        WHERE attempt_id = :attempt_id
                        AND question_id = :question_id
                    """),
                    {
                        "answer_text": request.selected_option,
                        "attempt_id": attempt_id,
                        "question_id": question_id
                    }
                )

            else:

                connection.execute(
                    text("""
                        INSERT INTO answers
                        (
                            attempt_id,
                            question_id,
                            answer_text
                        )
                        VALUES
                        (
                            :attempt_id,
                            :question_id,
                            :answer_text
                        )
                    """),
                    {
                        "attempt_id": attempt_id,
                        "question_id": question_id,
                        "answer_text": request.selected_option
                    }
                )

        return {
            "message": "Answer saved successfully",
            "attempt_id": attempt_id,
            "question_id": question_id,
            "server_now": iso_utc(schedule["db_now"]),
            "ends_at": iso_utc(schedule["end_datetime"]),
        }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Database error while saving answer"
        )


# ---------------------------------------------------------
# SUBMIT EXAMINATION AND CALCULATE SCORE
# ---------------------------------------------------------

@router.post("/{attempt_id}/submit")
def submit_exam_attempt(
    attempt_id: int,
    current_user=Depends(require_role("STUDENT"))
):

    student_id = current_user["student_id"]

    try:
        with engine.begin() as connection:

            attempt = connection.execute(
                text("""
                    SELECT
                        attempt_id,
                        exam_id,
                        status
                    FROM exam_attempts
                    WHERE attempt_id = :attempt_id
                    AND student_id = :student_id
                """),
                {
                    "attempt_id": attempt_id,
                    "student_id": student_id
                }
            ).mappings().first()

            if not attempt:
                raise HTTPException(
                    status_code=404,
                    detail="Examination attempt not found"
                )

            if attempt["status"] == "SUBMITTED":
                raise HTTPException(
                    status_code=409,
                    detail="This examination has already been submitted"
                )

            if attempt["status"] != "IN_PROGRESS":
                raise HTTPException(
                    status_code=409,
                    detail="This examination cannot be submitted"
                )

            # Check examination end time.
            # IMPORTANT: Use attempt["exam_id"], not request.exam_id.
            schedule = connection.execute(
                text("""
                    SELECT
                        NOW() AS db_now,
                        (TIMESTAMP(exam_date, end_time) - INTERVAL 330 MINUTE) AS end_datetime
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {
                    "exam_id": attempt["exam_id"]
                }
            ).mappings().first()

            if (
                not schedule
                or schedule["db_now"] >= schedule["end_datetime"]
            ):
                raise HTTPException(
                    status_code=409,
                    detail="The examination time has ended"
                )

            # Calculate marks
            result = connection.execute(
                text("""
                    SELECT
                        COALESCE(
                            SUM(
                                CASE
                                    WHEN a.answer_text = q.correct_option
                                    THEN q.marks
                                    ELSE 0
                                END
                            ),
                            0
                        ) AS score,
                        COALESCE(SUM(q.marks), 0) AS total_marks
                    FROM questions q
                    LEFT JOIN answers a
                        ON a.question_id = q.question_id
                        AND a.attempt_id = :attempt_id
                    WHERE q.exam_id = :exam_id
                """),
                {
                    "attempt_id": attempt_id,
                    "exam_id": attempt["exam_id"]
                }
            ).mappings().first()

            score = result["score"]
            total_marks = result["total_marks"]

            # Update attempt status
            connection.execute(
                text("""
                    UPDATE exam_attempts
                    SET score = :score,
                        total_marks = :total_marks,
                        submitted_at = NOW(),
                        status = 'SUBMITTED'
                    WHERE attempt_id = :attempt_id
                """),
                {
                    "score": score,
                    "total_marks": total_marks,
                    "attempt_id": attempt_id
                }
            )

        percentage = (
            round(float(score) / float(total_marks) * 100, 2)
            if total_marks else 0
        )

        return {
            "message": "Examination submitted successfully",
            "attempt_id": attempt_id,
            "score": score,
            "total_marks": total_marks,
            "percentage": percentage,
            "status": "SUBMITTED"
        }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Database error while submitting examination"
        )


# ---------------------------------------------------------
# STUDENT: VIEW OWN EXAMINATION RESULT
# ---------------------------------------------------------

@router.get("/results/student/{exam_id}")
def get_student_exam_result(
    exam_id: int,
    current_user=Depends(require_role("STUDENT"))
):

    student_id = current_user["student_id"]

    try:
        with engine.connect() as connection:

            exam = connection.execute(
                text("""
                    SELECT
                        exam_id,
                        exam_name,
                        mode,
                        results_published
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": exam_id}
            ).mappings().first()

            if not exam:
                raise HTTPException(
                    status_code=404,
                    detail="Examination not found"
                )

            if not exam["results_published"]:
                raise HTTPException(
                    status_code=409,
                    detail="Results have not been published by the administrator yet"
                )

            registration = connection.execute(
                text("""
                    SELECT registration_id
                    FROM exam_registrations
                    WHERE exam_id = :exam_id
                    AND student_id = :student_id
                """),
                {
                    "exam_id": exam_id,
                    "student_id": student_id
                }
            ).first()

            if not registration:
                raise HTTPException(
                    status_code=403,
                    detail="You are not registered for this examination"
                )

            attempt = connection.execute(
                text("""
                    SELECT
                        attempt_id,
                        score,
                        total_marks,
                        started_at,
                        submitted_at,
                        status
                    FROM exam_attempts
                    WHERE exam_id = :exam_id
                    AND student_id = :student_id
                    ORDER BY attempt_id DESC
                    LIMIT 1
                """),
                {
                    "exam_id": exam_id,
                    "student_id": student_id
                }
            ).mappings().first()

        if not attempt:
            return {
                "exam_id": exam_id,
                "exam_name": exam["exam_name"],
                "status": "NOT_STARTED",
                "message": "You have not started this examination"
            }

        score = attempt["score"] or 0
        total_marks = attempt["total_marks"] or 0

        percentage = (
            round(float(score) / float(total_marks) * 100, 2)
            if total_marks else 0
        )

        return {
            "exam_id": exam_id,
            "exam_name": exam["exam_name"],
            "attempt_id": attempt["attempt_id"],
            "score": score,
            "total_marks": total_marks,
            "percentage": percentage,
            "started_at": attempt["started_at"],
            "submitted_at": attempt["submitted_at"],
            "status": attempt["status"]
        }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Database error while retrieving student result"
        )


# ---------------------------------------------------------
# ADMIN: VIEW ALL STUDENTS' EXAMINATION RESULTS
# ---------------------------------------------------------

@router.get("/results/{exam_id}")
def get_exam_results(
    exam_id: int,
    current_user=Depends(require_role("ADMIN"))
):

    try:
        with engine.connect() as connection:

            exam = connection.execute(
                text("""
                    SELECT
                        exam_id,
                        exam_name,
                        mode,
                        results_published
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": exam_id}
            ).mappings().first()

            if not exam:
                raise HTTPException(
                    status_code=404,
                    detail="Examination not found"
                )

            results = connection.execute(
                text("""
                    SELECT
                        er.registration_id,
                        s.student_id,
                        s.register_number,
                        s.full_name,
                        ea.attempt_id,
                        ea.score,
                        ea.total_marks,
                        ea.started_at,
                        ea.submitted_at,
                        COALESCE(ea.status, 'NOT_STARTED') AS status
                    FROM exam_registrations er
                    JOIN students s
                        ON s.student_id = er.student_id
                    LEFT JOIN exam_attempts ea
                        ON ea.exam_id = er.exam_id
                        AND ea.student_id = er.student_id
                    WHERE er.exam_id = :exam_id
                    AND (
                        ea.attempt_id IS NULL
                        OR ea.attempt_id = (
                            SELECT MAX(ea2.attempt_id)
                            FROM exam_attempts ea2
                            WHERE ea2.exam_id = er.exam_id
                            AND ea2.student_id = er.student_id
                        )
                    )
                    ORDER BY s.student_id
                """),
                {"exam_id": exam_id}
            ).mappings().all()

        student_results = []

        for row in results:

            score = row["score"] or 0
            total_marks = row["total_marks"] or 0

            percentage = (
                round(float(score) / float(total_marks) * 100, 2)
                if total_marks else 0
            )

            student_results.append({
                "registration_id": row["registration_id"],
                "student_id": row["student_id"],
                "register_number": row["register_number"],
                "student_name": row["full_name"],
                "attempt_id": row["attempt_id"],
                "score": score,
                "total_marks": total_marks,
                "percentage": percentage,
                "started_at": row["started_at"],
                "submitted_at": row["submitted_at"],
                "status": row["status"]
            })

        registered = len(student_results)

        submitted = sum(
            1 for student in student_results
            if student["status"] == "SUBMITTED"
        )

        pending = registered - submitted

        submission_rate = (
            round(submitted / registered * 100, 2)
            if registered else 0
        )

        return {
            "exam_id": exam_id,
            "exam_name": exam["exam_name"],
            "mode": exam["mode"],
            "results_published": bool(exam["results_published"]),
            "registered_students": registered,
            "submitted_students": submitted,
            "pending_students": pending,
            "submission_rate": submission_rate,
            "results": student_results
        }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Database error while retrieving examination results"
        )


# ---------------------------------------------------------
# ADMIN: PUBLISH OR UNPUBLISH EXAMINATION RESULTS
# ---------------------------------------------------------

@router.put("/results/{exam_id}/publication")
def update_result_publication(
    exam_id: int,
    request: PublicationRequest,
    current_user=Depends(require_role("ADMIN"))
):

    try:
        with engine.begin() as connection:

            exam = connection.execute(
                text("""
                    SELECT
                        exam_id,
                        exam_name
                    FROM exams
                    WHERE exam_id = :exam_id
                """),
                {"exam_id": exam_id}
            ).mappings().first()

            if not exam:
                raise HTTPException(
                    status_code=404,
                    detail="Examination not found"
                )

            connection.execute(
                text("""
                    UPDATE exams
                    SET results_published = :published
                    WHERE exam_id = :exam_id
                """),
                {
                    "published": request.published,
                    "exam_id": exam_id
                }
            )

        return {
            "exam_id": exam_id,
            "exam_name": exam["exam_name"],
            "results_published": request.published,
            "message": (
                "Results published successfully"
                if request.published
                else "Results unpublished successfully"
            )
        }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Database error while updating result publication"
        )
