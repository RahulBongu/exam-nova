
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from database import engine
from auth import require_role


router = APIRouter(
    prefix="/analytics",
    tags=["Student Performance Analytics"]
)


# ---------------------------------------------------------
# HELPER: CALCULATE PERCENTAGE
# ---------------------------------------------------------

def calculate_percentage(score, total_marks):
    score = float(score or 0)
    total_marks = float(total_marks or 0)

    if total_marks <= 0:
        return 0.0

    return round((score / total_marks) * 100, 2)


# ---------------------------------------------------------
# HELPER: GET LATEST ATTEMPT FOR EACH STUDENT AND EXAM
# ---------------------------------------------------------

LATEST_ATTEMPTS_QUERY = """
    SELECT ea.*
    FROM exam_attempts ea
    INNER JOIN (
        SELECT
            exam_id,
            student_id,
            MAX(attempt_id) AS latest_attempt_id
        FROM exam_attempts
        GROUP BY exam_id, student_id
    ) latest
        ON latest.latest_attempt_id = ea.attempt_id
"""


# ---------------------------------------------------------
# 1. OVERALL PERFORMANCE OVERVIEW
# ---------------------------------------------------------

@router.get("/overview")
def get_analytics_overview(
    passing_percentage: float = Query(
        default=40,
        ge=0,
        le=100
    ),
    current_user=Depends(require_role("ADMIN"))
):
    try:
        with engine.connect() as connection:

            rows = connection.execute(
                text("""
                    SELECT
                        er.exam_id,
                        er.student_id,
                        ea.attempt_id,
                        ea.score,
                        ea.total_marks,
                        ea.status
                    FROM exam_registrations er
                    INNER JOIN exams e
                        ON e.exam_id = er.exam_id
                    LEFT JOIN (
                        SELECT ea1.*
                        FROM exam_attempts ea1
                        INNER JOIN (
                            SELECT
                                exam_id,
                                student_id,
                                MAX(attempt_id) AS latest_attempt_id
                            FROM exam_attempts
                            GROUP BY exam_id, student_id
                        ) latest
                            ON latest.latest_attempt_id = ea1.attempt_id
                    ) ea
                        ON ea.exam_id = er.exam_id
                        AND ea.student_id = er.student_id
                    WHERE e.mode = 'ONLINE'
                    ORDER BY er.exam_id, er.student_id
                """)
            ).mappings().all()

        total_registered = len(rows)

        submitted_rows = [
            row for row in rows
            if row["status"] == "SUBMITTED"
        ]

        percentages = [
            calculate_percentage(row["score"], row["total_marks"])
            for row in submitted_rows
            if float(row["total_marks"] or 0) > 0
        ]

        submitted_count = len(submitted_rows)
        pending_count = total_registered - submitted_count

        passed_count = sum(
            1 for percentage in percentages
            if percentage >= passing_percentage
        )

        failed_count = len(percentages) - passed_count

        average_percentage = (
            round(sum(percentages) / len(percentages), 2)
            if percentages else 0
        )

        highest_percentage = (
            max(percentages) if percentages else 0
        )

        lowest_percentage = (
            min(percentages) if percentages else 0
        )

        submission_rate = (
            round(submitted_count / total_registered * 100, 2)
            if total_registered else 0
        )

        return {
            "total_registered": total_registered,
            "submitted_count": submitted_count,
            "pending_count": pending_count,
            "submission_rate": submission_rate,
            "passed_count": passed_count,
            "failed_count": failed_count,
            "passing_percentage": passing_percentage,
            "average_percentage": average_percentage,
            "highest_percentage": highest_percentage,
            "lowest_percentage": lowest_percentage
        }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Database error while retrieving analytics overview"
        )


# ---------------------------------------------------------
# 2. EXAM-WISE PERFORMANCE ANALYTICS
# ---------------------------------------------------------

@router.get("/exams/{exam_id}")
def get_exam_performance(
    exam_id: int,
    passing_percentage: float = Query(
        default=40,
        ge=0,
        le=100
    ),
    current_user=Depends(require_role("ADMIN"))
):
    try:
        with engine.connect() as connection:

            exam = connection.execute(
                text("""
                    SELECT
                        exam_id,
                        exam_name,
                        subject,
                        exam_date,
                        mode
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

            rows = connection.execute(
                text("""
                    SELECT
                        s.student_id,
                        s.register_number,
                        s.full_name,
                        ea.attempt_id,
                        ea.score,
                        ea.total_marks,
                        ea.status,
                        ea.started_at,
                        ea.submitted_at
                    FROM exam_registrations er
                    INNER JOIN students s
                        ON s.student_id = er.student_id
                    LEFT JOIN (
                        SELECT ea1.*
                        FROM exam_attempts ea1
                        INNER JOIN (
                            SELECT
                                exam_id,
                                student_id,
                                MAX(attempt_id) AS latest_attempt_id
                            FROM exam_attempts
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

        for row in rows:

            percentage = calculate_percentage(
                row["score"],
                row["total_marks"]
            )

            status = row["status"] or "NOT_STARTED"

            passed = (
                status == "SUBMITTED"
                and float(row["total_marks"] or 0) > 0
                and percentage >= passing_percentage
            )

            student_results.append({
                "student_id": row["student_id"],
                "register_number": row["register_number"],
                "student_name": row["full_name"],
                "attempt_id": row["attempt_id"],
                "score": row["score"] or 0,
                "total_marks": row["total_marks"] or 0,
                "percentage": percentage,
                "status": status,
                "result": (
                    "PASS" if passed
                    else "FAIL" if status == "SUBMITTED"
                    and float(row["total_marks"] or 0) > 0
                    else "PENDING"
                ),
                "started_at": row["started_at"],
                "submitted_at": row["submitted_at"]
            })

        submitted = [
            student for student in student_results
            if student["status"] == "SUBMITTED"
        ]

        valid_results = [
            student for student in submitted
            if float(student["total_marks"]) > 0
        ]

        percentages = [
            student["percentage"]
            for student in valid_results
        ]

        passed_count = sum(
            1 for student in valid_results
            if student["percentage"] >= passing_percentage
        )

        failed_count = len(valid_results) - passed_count

        average_percentage = (
            round(sum(percentages) / len(percentages), 2)
            if percentages else 0
        )

        return {
            "exam_id": exam["exam_id"],
            "exam_name": exam["exam_name"],
            "subject": exam["subject"],
            "exam_date": exam["exam_date"],
            "mode": exam["mode"],
            "passing_percentage": passing_percentage,
            "total_registered": len(student_results),
            "submitted_count": len(submitted),
            "pending_count": len(student_results) - len(submitted),
            "passed_count": passed_count,
            "failed_count": failed_count,
            "average_percentage": average_percentage,
            "highest_percentage": (
                max(percentages) if percentages else 0
            ),
            "lowest_percentage": (
                min(percentages) if percentages else 0
            ),
            "students": student_results
        }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Database error while retrieving exam performance"
        )


# ---------------------------------------------------------
# 3. INDIVIDUAL STUDENT PERFORMANCE
# ---------------------------------------------------------

@router.get("/students/{student_id}")
def get_student_performance(
    student_id: int,
    current_user=Depends(require_role("ADMIN"))
):
    try:
        with engine.connect() as connection:

            student = connection.execute(
                text("""
                    SELECT
                        student_id,
                        register_number,
                        full_name,
                        email
                    FROM students
                    WHERE student_id = :student_id
                """),
                {"student_id": student_id}
            ).mappings().first()

            if not student:
                raise HTTPException(
                    status_code=404,
                    detail="Student not found"
                )

            rows = connection.execute(
                text("""
                    SELECT
                        e.exam_id,
                        e.exam_name,
                        e.subject,
                        e.exam_date,
                        e.mode,
                        ea.attempt_id,
                        ea.score,
                        ea.total_marks,
                        ea.status,
                        ea.started_at,
                        ea.submitted_at
                    FROM exam_registrations er
                    INNER JOIN exams e
                        ON e.exam_id = er.exam_id
                    LEFT JOIN (
                        SELECT ea1.*
                        FROM exam_attempts ea1
                        INNER JOIN (
                            SELECT
                                exam_id,
                                student_id,
                                MAX(attempt_id) AS latest_attempt_id
                            FROM exam_attempts
                            GROUP BY exam_id, student_id
                        ) latest
                            ON latest.latest_attempt_id = ea1.attempt_id
                    ) ea
                        ON ea.exam_id = er.exam_id
                        AND ea.student_id = er.student_id
                    WHERE er.student_id = :student_id
                    ORDER BY e.exam_date DESC, e.exam_id DESC
                """),
                {"student_id": student_id}
            ).mappings().all()

        exam_results = []

        for row in rows:

            percentage = calculate_percentage(
                row["score"],
                row["total_marks"]
            )

            exam_results.append({
                "exam_id": row["exam_id"],
                "exam_name": row["exam_name"],
                "subject": row["subject"],
                "exam_date": row["exam_date"],
                "mode": row["mode"],
                "attempt_id": row["attempt_id"],
                "score": row["score"] or 0,
                "total_marks": row["total_marks"] or 0,
                "percentage": percentage,
                "status": row["status"] or "NOT_STARTED",
                "started_at": row["started_at"],
                "submitted_at": row["submitted_at"]
            })

        submitted = [
            result for result in exam_results
            if result["status"] == "SUBMITTED"
            and float(result["total_marks"]) > 0
        ]

        percentages = [
            result["percentage"]
            for result in submitted
        ]

        return {
            "student_id": student["student_id"],
            "register_number": student["register_number"],
            "student_name": student["full_name"],
            "email": student["email"],
            "total_examinations": len(exam_results),
            "submitted_examinations": len(submitted),
            "pending_examinations": (
                len(exam_results) - len(submitted)
            ),
            "average_percentage": (
                round(sum(percentages) / len(percentages), 2)
                if percentages else 0
            ),
            "examinations": exam_results
        }

    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Database error while retrieving student performance"
        )


# ---------------------------------------------------------
# 4. EXAM-WISE STUDENT PERFORMANCE LIST
# ---------------------------------------------------------

@router.get("/exams/{exam_id}/students")
def get_exam_student_performance(
    exam_id: int,
    passing_percentage: float = Query(
        default=40,
        ge=0,
        le=100
    ),
    current_user=Depends(require_role("ADMIN"))
):
    result = get_exam_performance(
        exam_id=exam_id,
        passing_percentage=passing_percentage,
        current_user=current_user
    )

    return {
        "exam_id": result["exam_id"],
        "exam_name": result["exam_name"],
        "passing_percentage": result["passing_percentage"],
        "students": result["students"]
    }
