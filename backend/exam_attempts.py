
import traceback
from datetime import timezone
from typing import Literal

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


PROCTORING_EVENT_TYPES = Literal[
    "LOOKING_AWAY",
    "NO_FACE",
    "MULTIPLE_FACES",
    "CAMERA_DENIED",
    "CAMERA_UNAVAILABLE",
    "CAMERA_STOPPED",
    "MONITOR_UNAVAILABLE",
]

WARNING_EVENT_TYPES = {"LOOKING_AWAY", "NO_FACE", "MULTIPLE_FACES"}


class ProctoringEventRequest(BaseModel):
    event_type: PROCTORING_EVENT_TYPES
    detail: str | None = Field(default=None, max_length=255)


def ensure_proctoring_table(connection):
    connection.execute(
        text("""
            CREATE TABLE IF NOT EXISTS proctoring_events (
                event_id BIGINT AUTO_INCREMENT PRIMARY KEY,
                attempt_id INT NOT NULL,
                exam_id INT NOT NULL,
                student_id INT NOT NULL,
                event_type VARCHAR(40) NOT NULL,
                detail VARCHAR(255) NULL,
                warning_number INT NOT NULL DEFAULT 0,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_proctoring_exam (exam_id),
                INDEX idx_proctoring_attempt (attempt_id)
            )
        """)
    )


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
# STUDENT: OWN PUBLISHED RESULTS LIST
# Must stay above GET /{attempt_id}
# ---------------------------------------------------------

@router.get("/student/me/results")
def get_my_published_results(
    current_user=Depends(require_role("STUDENT"))
):
    student_id = current_user.get("student_id")
    if student_id is None:
        raise HTTPException(
            status_code=403,
            detail="Your account is not linked to a student record"
        )

    passing_percentage = 40.0

    try:
        with engine.connect() as connection:
            rows = connection.execute(
                text("""
                    SELECT
                        e.exam_id,
                        e.exam_name,
                        e.subject,
                        e.exam_date,
                        e.start_time,
                        e.end_time,
                        e.mode,
                        ea.attempt_id,
                        ea.score,
                        ea.total_marks,
                        ea.started_at,
                        ea.submitted_at,
                        COALESCE(ea.status, 'NOT_STARTED') AS status
                    FROM exam_registrations er
                    JOIN exams e
                        ON e.exam_id = er.exam_id
                    LEFT JOIN (
                        SELECT ea1.*
                        FROM exam_attempts ea1
                        INNER JOIN (
                            SELECT exam_id, student_id, MAX(attempt_id) AS latest_attempt_id
                            FROM exam_attempts
                            WHERE student_id = :student_id
                            GROUP BY exam_id, student_id
                        ) latest
                            ON latest.latest_attempt_id = ea1.attempt_id
                    ) ea
                        ON ea.exam_id = er.exam_id
                        AND ea.student_id = er.student_id
                    WHERE er.student_id = :student_id
                      AND COALESCE(e.results_published, 0) = 1
                    ORDER BY e.exam_date DESC, e.exam_id DESC
                """),
                {"student_id": student_id}
            ).mappings().all()

        results = []
        percentages = []
        pass_count = 0

        for row in rows:
            status_val = row["status"]
            submitted = status_val == "SUBMITTED"
            score = float(row["score"]) if submitted and row["score"] is not None else None
            total_marks = float(row["total_marks"]) if submitted and row["total_marks"] is not None else None
            if submitted and total_marks is not None and total_marks > 0:
                percentage = round((score / total_marks) * 100, 2)
                passed = percentage >= passing_percentage
                percentages.append(percentage)
                if passed:
                    pass_count += 1
            else:
                percentage = None
                passed = None

            results.append({
                "exam_id": row["exam_id"],
                "exam_name": row["exam_name"],
                "subject": row["subject"],
                "exam_date": row["exam_date"],
                "start_time": row["start_time"],
                "end_time": row["end_time"],
                "mode": row["mode"],
                "results_published": True,
                "attempt_id": row["attempt_id"],
                "score": score,
                "total_marks": total_marks,
                "percentage": percentage,
                "passed": passed,
                "started_at": iso_utc(row["started_at"]),
                "submitted_at": iso_utc(row["submitted_at"]),
                "status": status_val,
            })

        average_percentage = (
            round(sum(percentages) / len(percentages), 2)
            if percentages
            else None
        )

        return {
            "passing_percentage": passing_percentage,
            "published_count": len(results),
            "submitted_count": len(percentages),
            "pass_count": pass_count,
            "average_percentage": average_percentage,
            "results": results,
        }
    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Database error while retrieving published results"
        )


# ---------------------------------------------------------
# STUDENT: OWN EXAM HISTORY (ONLINE + OFFLINE)
# Never leaks unpublished marks
# Must stay above GET /{attempt_id}
# ---------------------------------------------------------

@router.get("/student/me/history")
def get_my_exam_history(
    current_user=Depends(require_role("STUDENT"))
):
    student_id = current_user.get("student_id")
    if student_id is None:
        raise HTTPException(
            status_code=403,
            detail="Your account is not linked to a student record"
        )

    try:
        with engine.connect() as connection:
            db_now = connection.execute(text("SELECT NOW()")).scalar()
            rows = connection.execute(
                text("""
                    SELECT
                        er.registration_id,
                        er.registered_at,
                        e.exam_id,
                        e.exam_name,
                        e.subject,
                        e.exam_date,
                        e.start_time,
                        e.end_time,
                        e.mode,
                        COALESCE(e.results_published, 0) AS results_published,
                        (TIMESTAMP(e.exam_date, e.start_time) - INTERVAL 330 MINUTE) AS start_datetime,
                        (TIMESTAMP(e.exam_date, e.end_time) - INTERVAL 330 MINUTE) AS end_datetime,
                        ea.attempt_id,
                        ea.status AS attempt_status,
                        ea.started_at,
                        ea.submitted_at,
                        ea.score,
                        ea.total_marks,
                        r.room_name,
                        st.seat_number,
                        a.attendance_status,
                        a.checked_in_at,
                        a.verification_method
                    FROM exam_registrations er
                    JOIN exams e
                        ON e.exam_id = er.exam_id
                    LEFT JOIN (
                        SELECT ea1.*
                        FROM exam_attempts ea1
                        INNER JOIN (
                            SELECT exam_id, student_id, MAX(attempt_id) AS latest_attempt_id
                            FROM exam_attempts
                            WHERE student_id = :student_id
                            GROUP BY exam_id, student_id
                        ) latest
                            ON latest.latest_attempt_id = ea1.attempt_id
                    ) ea
                        ON ea.exam_id = er.exam_id
                        AND ea.student_id = er.student_id
                    LEFT JOIN seating_assignments sa
                        ON sa.exam_id = er.exam_id
                        AND sa.student_id = er.student_id
                    LEFT JOIN rooms r
                        ON r.room_id = sa.room_id
                    LEFT JOIN seats st
                        ON st.seat_id = sa.seat_id
                        AND st.room_id = sa.room_id
                    LEFT JOIN attendance a
                        ON a.exam_id = er.exam_id
                        AND a.student_id = er.student_id
                    WHERE er.student_id = :student_id
                    ORDER BY e.exam_date DESC, e.start_time DESC, e.exam_id DESC
                """),
                {"student_id": student_id}
            ).mappings().all()

        history = []
        for row in rows:
            published = bool(row["results_published"])
            mode = str(row["mode"] or "").upper()
            attempt_status = row["attempt_status"]
            start_dt = row["start_datetime"]
            end_dt = row["end_datetime"]

            if mode == "OFFLINE":
                display_status = "OFFLINE"
            elif published and attempt_status == "SUBMITTED":
                display_status = "RESULTS_PUBLISHED"
            elif attempt_status == "SUBMITTED":
                display_status = "SUBMITTED"
            elif attempt_status == "IN_PROGRESS" and end_dt is not None and db_now < end_dt:
                display_status = "IN_PROGRESS"
            elif start_dt is not None and db_now < start_dt:
                display_status = "UPCOMING"
            elif end_dt is not None and db_now < end_dt:
                display_status = "AVAILABLE"
            else:
                display_status = "ENDED"

            expose_score = published and attempt_status == "SUBMITTED"
            score = float(row["score"]) if expose_score and row["score"] is not None else None
            total_marks = float(row["total_marks"]) if expose_score and row["total_marks"] is not None else None
            percentage = (
                round((score / total_marks) * 100, 2)
                if expose_score and total_marks is not None and total_marks > 0
                else None
            )

            history.append({
                "registration_id": row["registration_id"],
                "registered_at": iso_utc(row["registered_at"]),
                "exam_id": row["exam_id"],
                "exam_name": row["exam_name"],
                "subject": row["subject"],
                "exam_date": row["exam_date"],
                "start_time": row["start_time"],
                "end_time": row["end_time"],
                "mode": mode,
                "results_published": published,
                "display_status": display_status,
                "attempt_id": row["attempt_id"],
                "attempt_status": attempt_status,
                "started_at": iso_utc(row["started_at"]),
                "submitted_at": iso_utc(row["submitted_at"]),
                "score": score,
                "total_marks": total_marks,
                "percentage": percentage,
                "room_name": row["room_name"],
                "seat_number": row["seat_number"],
                "attendance_status": row["attendance_status"],
                "checked_in_at": iso_utc(row["checked_in_at"]),
                "verification_method": row["verification_method"],
                "start_datetime": iso_utc(start_dt),
                "end_datetime": iso_utc(end_dt),
            })

        return {
            "server_now": iso_utc(db_now),
            "count": len(history),
            "history": history,
        }
    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Database error while retrieving examination history"
        )


# ---------------------------------------------------------
# ADMIN: VIEW PROCTORING / CAMERA CHECK EVENTS FOR AN EXAM
# Must stay above GET /{attempt_id}
# ---------------------------------------------------------

@router.get("/proctoring/{exam_id}")
def get_exam_proctoring_events(
    exam_id: int,
    current_user=Depends(require_role("ADMIN"))
):
    try:
        with engine.begin() as connection:
            ensure_proctoring_table(connection)
            rows = connection.execute(
                text("""
                    SELECT
                        pe.event_id,
                        pe.attempt_id,
                        pe.exam_id,
                        pe.student_id,
                        s.register_number,
                        s.full_name,
                        pe.event_type,
                        pe.detail,
                        pe.warning_number,
                        pe.created_at
                    FROM proctoring_events pe
                    JOIN students s ON s.student_id = pe.student_id
                    WHERE pe.exam_id = :exam_id
                    ORDER BY pe.created_at DESC, pe.event_id DESC
                """),
                {"exam_id": exam_id},
            ).mappings().all()

        by_student = {}
        events = []
        for row in rows:
            sid = int(row["student_id"])
            entry = by_student.setdefault(
                sid,
                {
                    "student_id": sid,
                    "register_number": row["register_number"],
                    "full_name": row["full_name"],
                    "total_warnings": 0,
                    "looking_away_count": 0,
                    "no_face_count": 0,
                    "multiple_faces_count": 0,
                    "camera_issue_count": 0,
                },
            )
            etype = row["event_type"]
            if etype in WARNING_EVENT_TYPES:
                entry["total_warnings"] += 1
            if etype == "LOOKING_AWAY":
                entry["looking_away_count"] += 1
            elif etype == "NO_FACE":
                entry["no_face_count"] += 1
            elif etype == "MULTIPLE_FACES":
                entry["multiple_faces_count"] += 1
            else:
                entry["camera_issue_count"] += 1

            events.append({
                "event_id": row["event_id"],
                "attempt_id": row["attempt_id"],
                "student_id": sid,
                "register_number": row["register_number"],
                "full_name": row["full_name"],
                "event_type": etype,
                "detail": row["detail"],
                "warning_number": int(row["warning_number"] or 0),
                "created_at": iso_utc(row["created_at"]),
            })

        return {
            "exam_id": exam_id,
            "total_events": len(events),
            "summaries": list(by_student.values()),
            "events": events,
        }
    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Database error while retrieving camera check events",
        )


# ---------------------------------------------------------
# STUDENT: LOG CAMERA / FACE CHECK EVENT DURING EXAM
# ---------------------------------------------------------

@router.post("/{attempt_id}/proctoring-event")
def record_proctoring_event(
    attempt_id: int,
    request: ProctoringEventRequest,
    current_user=Depends(require_role("STUDENT"))
):
    student_id = current_user.get("student_id")
    if student_id is None:
        raise HTTPException(
            status_code=403,
            detail="Your account is not linked to a student record",
        )

    try:
        with engine.begin() as connection:
            ensure_proctoring_table(connection)
            attempt = connection.execute(
                text("""
                    SELECT attempt_id, exam_id, status
                    FROM exam_attempts
                    WHERE attempt_id = :attempt_id
                      AND student_id = :student_id
                """),
                {"attempt_id": attempt_id, "student_id": student_id},
            ).mappings().first()

            if not attempt:
                raise HTTPException(
                    status_code=404,
                    detail="Examination attempt not found",
                )

            if attempt["status"] != "IN_PROGRESS":
                raise HTTPException(
                    status_code=409,
                    detail="This examination attempt is not in progress",
                )

            warning_count = int(
                connection.execute(
                    text("""
                        SELECT COUNT(*)
                        FROM proctoring_events
                        WHERE attempt_id = :attempt_id
                          AND event_type IN ('LOOKING_AWAY', 'NO_FACE', 'MULTIPLE_FACES')
                    """),
                    {"attempt_id": attempt_id},
                ).scalar()
                or 0
            )

            is_warning = request.event_type in WARNING_EVENT_TYPES
            next_warning_number = warning_count + 1 if is_warning else warning_count
            detail_clean = request.detail.strip() if request.detail else None

            res = connection.execute(
                text("""
                    INSERT INTO proctoring_events (
                        attempt_id,
                        exam_id,
                        student_id,
                        event_type,
                        detail,
                        warning_number
                    )
                    VALUES (
                        :attempt_id,
                        :exam_id,
                        :student_id,
                        :event_type,
                        :detail,
                        :warning_number
                    )
                """),
                {
                    "attempt_id": attempt_id,
                    "exam_id": attempt["exam_id"],
                    "student_id": student_id,
                    "event_type": request.event_type,
                    "detail": detail_clean,
                    "warning_number": next_warning_number if is_warning else 0,
                },
            )

        return {
            "event_id": res.lastrowid,
            "attempt_id": attempt_id,
            "event_type": request.event_type,
            "warning_count": next_warning_number,
        }
    except HTTPException:
        raise
    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Database error while recording camera check event",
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
                    LEFT JOIN (
                        SELECT ea1.*
                        FROM exam_attempts ea1
                        INNER JOIN (
                            SELECT exam_id, student_id, MAX(attempt_id) AS latest_attempt_id
                            FROM exam_attempts
                            WHERE exam_id = :exam_id
                            GROUP BY exam_id, student_id
                        ) latest
                            ON latest.latest_attempt_id = ea1.attempt_id
                    ) ea
                        ON ea.exam_id = er.exam_id
                        AND ea.student_id = er.student_id
                    WHERE er.exam_id = :exam_id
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
