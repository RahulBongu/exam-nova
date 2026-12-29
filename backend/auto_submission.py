
import logging

from sqlalchemy import text
from database import engine

logger = logging.getLogger(__name__)


def auto_submit_expired_attempts():
    """
    Automatically submits online examination attempts
    when their scheduled examination end time has passed.
    """

    # Find online examination attempts that have expired.
    with engine.connect() as connection:
        result = connection.execute(
            text("""
                SELECT ea.attempt_id
                FROM exam_attempts ea
                JOIN exams e
                    ON ea.exam_id = e.exam_id
                WHERE ea.status = 'IN_PROGRESS'
                  AND e.mode = 'ONLINE'
                  AND (TIMESTAMP(e.exam_date, e.end_time) - INTERVAL 330 MINUTE) <= NOW()
            """)
        )

        attempt_ids = [row.attempt_id for row in result]

    submitted_count = 0

    # Process each expired attempt separately.
    for attempt_id in attempt_ids:

        with engine.begin() as connection:

            # Lock and recheck the attempt to prevent duplicate submission.
            attempt = connection.execute(
                text("""
                    SELECT ea.attempt_id, ea.exam_id
                    FROM exam_attempts ea
                    JOIN exams e
                        ON ea.exam_id = e.exam_id
                    WHERE ea.attempt_id = :attempt_id
                      AND ea.status = 'IN_PROGRESS'
                      AND e.mode = 'ONLINE'
                      AND (TIMESTAMP(e.exam_date, e.end_time) - INTERVAL 330 MINUTE) <= NOW()
                    FOR UPDATE
                """),
                {"attempt_id": attempt_id},
            ).mappings().first()

            if not attempt:
                continue

            # Calculate the student's score and total marks.
            result = connection.execute(
                text("""
                    SELECT
                        COALESCE(
                            SUM(
                                CASE
                                    WHEN UPPER(TRIM(a.answer_text))
                                         = UPPER(TRIM(q.correct_option))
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
                    "exam_id": attempt["exam_id"],
                },
            ).mappings().first()

            score = result["score"]
            total_marks = result["total_marks"]

            # Automatically submit the examination.
            update_result = connection.execute(
                text("""
                    UPDATE exam_attempts
                    SET
                        score = :score,
                        total_marks = :total_marks,
                        submitted_at = NOW(),
                        status = 'SUBMITTED'
                    WHERE attempt_id = :attempt_id
                      AND status = 'IN_PROGRESS'
                """),
                {
                    "score": score,
                    "total_marks": total_marks,
                    "attempt_id": attempt_id,
                },
            )

            if update_result.rowcount == 1:
                submitted_count += 1

                logger.info(
                    "Automatically submitted attempt ID %s",
                    attempt_id,
                )

    if submitted_count:
        logger.info(
            "Automatic submission completed. Total attempts: %s",
            submitted_count,
        )

    return submitted_count
