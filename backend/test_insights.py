"""Verification tests for admin-only GET /dashboard/insights."""
import os
import sys
from unittest.mock import MagicMock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from fastapi.testclient import TestClient
from sqlalchemy import text

import auth
from database import engine
from insights import compute_dashboard_insights
from main import app

client = TestClient(app)


def test_insights_requires_auth():
    res = client.get("/dashboard/insights")
    assert res.status_code in (401, 403), f"Expected 401/403, got {res.status_code}"


def test_insights_forbids_student():
    app.dependency_overrides[auth.get_current_user] = lambda: {
        "user_id": 9999,
        "username": "stu_test",
        "role": "STUDENT",
        "student_id": 9999,
        "must_change_password": False,
    }
    try:
        res = client.get("/dashboard/insights")
        assert res.status_code == 403, f"Expected 403 for STUDENT, got {res.status_code}"
    finally:
        app.dependency_overrides.clear()


def test_insights_returns_real_db_aggregates():
    app.dependency_overrides[auth.get_current_user] = lambda: {
        "user_id": 1,
        "username": "admin_test",
        "role": "SUPER_ADMIN",
        "student_id": None,
        "must_change_password": False,
    }
    try:
        res = client.get("/dashboard/insights")
        assert res.status_code == 200, res.text
        data = res.json()

        with engine.connect() as conn:
            total_seats = conn.execute(text("SELECT COUNT(*) FROM seats")).scalar()
            submitted_total = conn.execute(
                text("SELECT COUNT(*) FROM exam_attempts WHERE status = 'SUBMITTED' AND total_marks > 0")
            ).scalar()
            today_ist = str(conn.execute(text("SELECT DATE(NOW() + INTERVAL 330 MINUTE)")).scalar())

        assert data["today_ist"] == today_ist
        assert data["server_now"].endswith("Z")
        assert data["seating"]["total_seats"] == int(total_seats)
        assert data["pass_rate"]["total"] == int(submitted_total)
        assert isinstance(data["weekly_attendance"], list)
        assert len(data["weekly_attendance"]) <= 7
        assert isinstance(data["next_exams"], list)
        assert isinstance(data["attendance_trend"]["points"], list)
        print("OK insights live DB:", {
            "present_today": data["present_today"]["present"],
            "expected_today": data["present_today"]["expected"],
            "pass_rate": data["pass_rate"]["rate"],
            "seating": f"{data['seating']['assigned']}/{data['seating']['expected']}",
            "weekly_days": len(data["weekly_attendance"]),
            "trend_points": len(data["attendance_trend"]["points"]),
            "trend_fallback": data["attendance_trend"]["is_fallback_date"],
            "attention": data["attention"],
        })
    finally:
        app.dependency_overrides.clear()


def test_insights_empty_database_has_no_invented_numbers():
    mock_conn = MagicMock()
    # Stub scalar / mappings responses simulating a completely empty database.
    from datetime import date, datetime
    scalar_values = iter([
        datetime(2026, 12, 27, 10, 0, 0),  # db_now
        date(2026, 12, 27),                # today_ist
        0,  # today_expected
        0,  # total_seats
        0,  # offline_reg_total
        0,  # offline_assigned_total
        0,  # today_checkin_exists
        None,  # fallback_dt
        0,  # trend_expected
        0,  # unpublished_exams
        0,  # missing_qr_cards
    ])

    def fake_execute(stmt, params=None):
        sql = str(stmt)
        res = MagicMock()
        if "AS present_count," in sql and "AS absent_count" in sql:
            res.mappings.return_value.one.return_value = {
                "present_count": 0, "qr_count": 0, "manual_count": 0, "absent_count": 0
            }
        elif "LIMIT 1" in sql and "prev" not in sql and "exam_date <" in sql:
            res.mappings.return_value.first.return_value = None
        else:
            res.mappings.return_value.all.return_value = []
            res.mappings.return_value.first.return_value = None
            try:
                res.scalar.return_value = next(scalar_values)
            except StopIteration:
                res.scalar.return_value = 0
        return res

    mock_conn.execute.side_effect = fake_execute
    out = compute_dashboard_insights(mock_conn)
    assert out["present_today"]["rate"] is None
    assert out["present_today"]["delta_pct"] is None
    assert out["pass_rate"]["rate"] is None
    assert out["pass_rate"]["delta_pct"] is None
    assert out["seating"]["rate"] is None
    assert out["weekly_attendance"] == []
    assert out["attendance_trend"]["points"] == []
    assert out["next_exams"] == []
    print("OK insights empty DB returns nulls and empty arrays (no invented values)")


if __name__ == "__main__":
    test_insights_requires_auth()
    test_insights_forbids_student()
    test_insights_returns_real_db_aggregates()
    test_insights_empty_database_has_no_invented_numbers()
    print("ALL INSIGHTS TESTS PASSED")
