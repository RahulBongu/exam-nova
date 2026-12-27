from datetime import timedelta, timezone
from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from database import engine

router = APIRouter(prefix="/dashboard", tags=["Dashboard Insights"])


def _iso_utc(value):
    if value is None:
        return None
    return value.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")


def _time_str(value):
    if value is None:
        return None
    if isinstance(value, timedelta):
        total = int(value.total_seconds())
        hours = (total // 3600) % 24
        minutes = (total % 3600) // 60
        return f"{hours:02d}:{minutes:02d}"
    return str(value)[:5]


def compute_dashboard_insights(connection, passing_percentage: float = 40.0):
    db_now = connection.execute(text("SELECT NOW()")).scalar()
    today_ist = connection.execute(
        text("SELECT DATE(NOW() + INTERVAL 330 MINUTE)")
    ).scalar()

    # 1. Present today + real previous exam-day comparison (no invented deltas)
    today_expected = int(
        connection.execute(
            text("""
                SELECT COUNT(DISTINCT CONCAT(er.exam_id, ':', er.student_id))
                FROM exam_registrations er
                JOIN exams e ON e.exam_id = er.exam_id
                WHERE e.exam_date = :today_ist
            """),
            {"today_ist": today_ist},
        ).scalar()
        or 0
    )

    today_att_row = connection.execute(
        text("""
            SELECT
                COUNT(DISTINCT CASE WHEN a.attendance_status = 'PRESENT' THEN CONCAT(a.exam_id, ':', a.student_id) END) AS present_count,
                COUNT(DISTINCT CASE WHEN a.attendance_status = 'PRESENT' AND a.verification_method = 'QR' THEN CONCAT(a.exam_id, ':', a.student_id) END) AS qr_count,
                COUNT(DISTINCT CASE WHEN a.attendance_status = 'PRESENT' AND a.verification_method <> 'QR' THEN CONCAT(a.exam_id, ':', a.student_id) END) AS manual_count,
                COUNT(DISTINCT CASE WHEN a.attendance_status = 'ABSENT' THEN CONCAT(a.exam_id, ':', a.student_id) END) AS absent_count
            FROM attendance a
            JOIN exams e ON e.exam_id = a.exam_id
            WHERE e.exam_date = :today_ist
        """),
        {"today_ist": today_ist},
    ).mappings().one()

    today_present = int(today_att_row["present_count"] or 0)
    today_qr = int(today_att_row["qr_count"] or 0)
    today_manual = int(today_att_row["manual_count"] or 0)
    today_rate = round((today_present / today_expected) * 100.0, 1) if today_expected > 0 else None

    prev_att_row = connection.execute(
        text("""
            SELECT
                e.exam_date,
                COUNT(DISTINCT CONCAT(er.exam_id, ':', er.student_id)) AS expected_count,
                COUNT(DISTINCT CASE WHEN a.attendance_status = 'PRESENT' THEN CONCAT(a.exam_id, ':', a.student_id) END) AS present_count
            FROM exams e
            JOIN exam_registrations er ON er.exam_id = e.exam_id
            LEFT JOIN attendance a ON a.exam_id = er.exam_id AND a.student_id = er.student_id
            WHERE e.exam_date < :today_ist
              AND EXISTS (SELECT 1 FROM attendance ax WHERE ax.exam_id = e.exam_id)
            GROUP BY e.exam_date
            HAVING expected_count > 0
            ORDER BY e.exam_date DESC
            LIMIT 1
        """),
        {"today_ist": today_ist},
    ).mappings().first()

    prev_att_rate = None
    prev_att_date = None
    if prev_att_row and int(prev_att_row["expected_count"] or 0) > 0:
        prev_att_date = str(prev_att_row["exam_date"])
        prev_att_rate = round(
            (int(prev_att_row["present_count"] or 0) / int(prev_att_row["expected_count"])) * 100.0,
            1,
        )

    att_delta = (
        round(today_rate - prev_att_rate, 1)
        if today_rate is not None and prev_att_rate is not None
        else None
    )

    # 2. Pass rate across submitted attempts + optional previous date delta
    pass_rows = connection.execute(
        text("""
            SELECT
                e.exam_date,
                COUNT(*) AS total_attempts,
                SUM(CASE WHEN (ea.score / ea.total_marks) * 100 >= :passing THEN 1 ELSE 0 END) AS passed_attempts
            FROM exam_attempts ea
            JOIN exams e ON e.exam_id = ea.exam_id
            WHERE ea.status = 'SUBMITTED'
              AND ea.total_marks > 0
            GROUP BY e.exam_date
            ORDER BY e.exam_date ASC
        """),
        {"passing": passing_percentage},
    ).mappings().all()

    total_submitted = sum(int(r["total_attempts"] or 0) for r in pass_rows)
    total_passed = sum(int(r["passed_attempts"] or 0) for r in pass_rows)
    pass_rate = round((total_passed / total_submitted) * 100.0, 1) if total_submitted > 0 else None

    pass_prev_rate = None
    pass_delta = None
    if len(pass_rows) >= 2:
        last_r = pass_rows[-1]
        prev_r = pass_rows[-2]
        last_pct = (int(last_r["passed_attempts"] or 0) / int(last_r["total_attempts"])) * 100.0
        prev_pct = (int(prev_r["passed_attempts"] or 0) / int(prev_r["total_attempts"])) * 100.0
        pass_prev_rate = round(prev_pct, 1)
        pass_delta = round(last_pct - prev_pct, 1)

    # 3. Seating allocation snapshot
    total_seats = int(connection.execute(text("SELECT COUNT(*) FROM seats")).scalar() or 0)
    offline_reg_total = int(
        connection.execute(
            text("""
                SELECT COUNT(*)
                FROM exam_registrations er
                JOIN exams e ON e.exam_id = er.exam_id
                WHERE e.mode = 'OFFLINE'
            """)
        ).scalar()
        or 0
    )
    offline_assigned_total = int(
        connection.execute(
            text("""
                SELECT COUNT(*)
                FROM exam_registrations er
                JOIN exams e ON e.exam_id = er.exam_id
                JOIN seating_assignments sa
                  ON sa.exam_id = er.exam_id AND sa.student_id = er.student_id
                WHERE e.mode = 'OFFLINE'
            """)
        ).scalar()
        or 0
    )
    unassigned_offline = max(0, offline_reg_total - offline_assigned_total)
    seat_ratio = (
        round((offline_assigned_total / offline_reg_total) * 100.0, 1)
        if offline_reg_total > 0
        else None
    )

    # 4. Weekly / recent 7 exam-day attendance bars (real DB rows only — no fake padding)
    daily_rows = connection.execute(
        text("""
            SELECT
                e.exam_date,
                COUNT(DISTINCT CONCAT(er.exam_id, ':', er.student_id)) AS expected_count,
                COUNT(DISTINCT CASE WHEN a.attendance_status = 'PRESENT' THEN CONCAT(a.exam_id, ':', a.student_id) END) AS present_count,
                COUNT(DISTINCT CASE WHEN a.attendance_status = 'PRESENT' AND a.verification_method = 'QR' THEN CONCAT(a.exam_id, ':', a.student_id) END) AS qr_count,
                COUNT(DISTINCT CASE WHEN a.attendance_status = 'PRESENT' AND a.verification_method <> 'QR' THEN CONCAT(a.exam_id, ':', a.student_id) END) AS manual_count
            FROM exams e
            JOIN exam_registrations er ON er.exam_id = e.exam_id
            LEFT JOIN attendance a ON a.exam_id = er.exam_id AND a.student_id = er.student_id
            WHERE e.exam_date <= :today_ist
              AND EXISTS (SELECT 1 FROM attendance ax WHERE ax.exam_id = e.exam_id)
            GROUP BY e.exam_date
            ORDER BY e.exam_date DESC
            LIMIT 7
        """),
        {"today_ist": today_ist},
    ).mappings().all()

    weekly_attendance = []
    for row in reversed(daily_rows):
        exp = int(row["expected_count"] or 0)
        pres = int(row["present_count"] or 0)
        dt = row["exam_date"]
        weekly_attendance.append({
            "exam_date": str(dt),
            "label": dt.strftime("%a %d") if hasattr(dt, "strftime") else str(dt),
            "short_label": dt.strftime("%d %b") if hasattr(dt, "strftime") else str(dt),
            "present": pres,
            "expected": exp,
            "qr_count": int(row["qr_count"] or 0),
            "manual_count": int(row["manual_count"] or 0),
            "rate": round((pres / exp) * 100.0, 1) if exp > 0 else 0.0,
        })

    # 5. Attendance check-in trend (cumulative curve in IST for today, or explicit fallback date)
    trend_date = today_ist
    is_fallback_date = False
    today_checkin_exists = connection.execute(
        text("""
            SELECT COUNT(*)
            FROM attendance a
            JOIN exams e ON e.exam_id = a.exam_id
            WHERE e.exam_date = :today_ist
              AND a.attendance_status = 'PRESENT'
              AND a.checked_in_at IS NOT NULL
        """),
        {"today_ist": today_ist},
    ).scalar() or 0

    if int(today_checkin_exists) == 0:
        fallback_dt = connection.execute(
            text("""
                SELECT e.exam_date
                FROM attendance a
                JOIN exams e ON e.exam_id = a.exam_id
                WHERE a.attendance_status = 'PRESENT'
                  AND a.checked_in_at IS NOT NULL
                ORDER BY e.exam_date DESC
                LIMIT 1
            """)
        ).scalar()
        if fallback_dt is not None:
            trend_date = fallback_dt
            is_fallback_date = True

    trend_expected = int(
        connection.execute(
            text("""
                SELECT COUNT(DISTINCT CONCAT(er.exam_id, ':', er.student_id))
                FROM exam_registrations er
                JOIN exams e ON e.exam_id = er.exam_id
                WHERE e.exam_date = :d
            """),
            {"d": trend_date},
        ).scalar()
        or 0
    )

    bucket_rows = connection.execute(
        text("""
            SELECT
                DATE_FORMAT(
                    TIMESTAMPADD(
                        MINUTE,
                        FLOOR((HOUR(TIMESTAMPADD(MINUTE, 330, a.checked_in_at)) * 60 + MINUTE(TIMESTAMPADD(MINUTE, 330, a.checked_in_at))) / 30) * 30,
                        DATE(TIMESTAMPADD(MINUTE, 330, a.checked_in_at))
                    ),
                    '%H:%i'
                ) AS bucket_label,
                COUNT(*) AS checkin_count
            FROM attendance a
            JOIN exams e ON e.exam_id = a.exam_id
            WHERE e.exam_date = :d
              AND a.attendance_status = 'PRESENT'
              AND a.checked_in_at IS NOT NULL
            GROUP BY bucket_label
            ORDER BY bucket_label ASC
        """),
        {"d": trend_date},
    ).mappings().all()

    trend_points = []
    running = 0
    for r in bucket_rows:
        cnt = int(r["checkin_count"] or 0)
        running += cnt
        pct = round(min(100.0, (running / trend_expected) * 100.0), 1) if trend_expected > 0 else 0.0
        trend_points.append({
            "time_label": r["bucket_label"],
            "added": cnt,
            "cumulative": running,
            "rate": pct,
        })

    # 6. Next exams (today and upcoming)
    next_exam_rows = connection.execute(
        text("""
            SELECT
                e.exam_id,
                e.exam_name,
                e.subject,
                e.exam_date,
                e.start_time,
                e.end_time,
                e.mode,
                COUNT(er.student_id) AS registered_count
            FROM exams e
            LEFT JOIN exam_registrations er ON er.exam_id = e.exam_id
            WHERE e.exam_date >= :today_ist
            GROUP BY e.exam_id, e.exam_name, e.subject, e.exam_date, e.start_time, e.end_time, e.mode
            ORDER BY e.exam_date ASC, e.start_time ASC, e.exam_id ASC
            LIMIT 4
        """),
        {"today_ist": today_ist},
    ).mappings().all()

    next_exams = [
        {
            "exam_id": int(r["exam_id"]),
            "exam_name": r["exam_name"],
            "subject": r["subject"],
            "exam_date": str(r["exam_date"]),
            "start_time": _time_str(r["start_time"]),
            "end_time": _time_str(r["end_time"]),
            "mode": r["mode"],
            "registered_count": int(r["registered_count"] or 0),
        }
        for r in next_exam_rows
    ]

    # 7. Real "needs your attention" counts
    unpublished_exams = int(
        connection.execute(
            text("""
                SELECT COUNT(DISTINCT e.exam_id)
                FROM exams e
                JOIN exam_attempts ea ON ea.exam_id = e.exam_id AND ea.status = 'SUBMITTED'
                WHERE e.mode = 'ONLINE'
                  AND COALESCE(e.results_published, 0) = 0
            """)
        ).scalar()
        or 0
    )

    missing_qr_cards = int(
        connection.execute(
            text("""
                SELECT COUNT(*)
                FROM exam_registrations er
                JOIN exams e ON e.exam_id = er.exam_id
                LEFT JOIN qr_credentials qc
                  ON qc.exam_id = er.exam_id
                 AND qc.student_id = er.student_id
                 AND qc.is_active = 1
                WHERE e.exam_date >= :today_ist
                  AND qc.qr_id IS NULL
            """),
            {"today_ist": today_ist},
        ).scalar()
        or 0
    )

    return {
        "server_now": _iso_utc(db_now),
        "today_ist": str(today_ist),
        "passing_percentage": passing_percentage,
        "present_today": {
            "present": today_present,
            "expected": today_expected,
            "qr_count": today_qr,
            "manual_count": today_manual,
            "remaining": max(0, today_expected - today_present),
            "rate": today_rate,
            "previous_rate": prev_att_rate,
            "previous_date": prev_att_date,
            "delta_pct": att_delta,
        },
        "pass_rate": {
            "passed": total_passed,
            "total": total_submitted,
            "rate": pass_rate,
            "previous_rate": pass_prev_rate,
            "delta_pct": pass_delta,
            "series": [
                round((int(r["passed_attempts"] or 0) / int(r["total_attempts"])) * 100.0, 1)
                for r in pass_rows[-24:]
            ],
        },
        "seating": {
            "assigned": offline_assigned_total,
            "expected": offline_reg_total,
            "unassigned": unassigned_offline,
            "total_seats": total_seats,
            "rate": seat_ratio,
        },
        "weekly_attendance": weekly_attendance,
        "attendance_trend": {
            "date": str(trend_date) if trend_date is not None else None,
            "is_fallback_date": is_fallback_date,
            "expected": trend_expected,
            "points": trend_points,
        },
        "next_exams": next_exams,
        "attention": {
            "unpublished_results": unpublished_exams,
            "unassigned_students": unassigned_offline,
            "missing_qr_cards": missing_qr_cards,
        },
    }


@router.get("/insights")
def get_dashboard_insights(
    passing_percentage: float = Query(default=40.0, ge=0.0, le=100.0),
):
    """Admin-only analytics aggregates powering the v4 Today view.

    Every value comes directly from the database. Percentage deltas are null
    when no earlier exam-day baseline exists.
    """
    try:
        with engine.connect() as connection:
            return compute_dashboard_insights(connection, passing_percentage=passing_percentage)
    except SQLAlchemyError:
        raise HTTPException(
            status_code=500,
            detail="Database error while loading dashboard insights",
        )
