import os
import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

# Ensure backend directory is importable and env defaults exist for CI/tests
BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("DB_USER", "test_user")
os.environ.setdefault("DB_PASSWORD", "test_password")
os.environ.setdefault("AUTH_SECRET_KEY", "test_secret_key_for_unit_tests_only_1234567890")

from analytics import calculate_percentage
from auth import create_access_token
from main import app
from qr_codes import create_qr_image, hash_token
from rooms import format_seat_label

client = TestClient(app)


def test_home_and_health():
    res_home = client.get("/")
    assert res_home.status_code == 200
    assert res_home.json()["application"] == "ExamNova"

    res_health = client.get("/health")
    assert res_health.status_code == 200
    assert res_health.json()["status"] == "ok"


def test_openapi_routes_registered():
    paths = app.openapi()["paths"]
    expected = [
        "/auth/login",
        "/auth/register",
        "/auth/me",
        "/auth/change-password",
        "/students/",
        "/students/{student_id}",
        "/exams/",
        "/exams/{exam_id}",
        "/rooms/",
        "/rooms/{room_id}",
        "/registrations/bulk",
        "/seating/generate/{exam_id}",
        "/seating/student/me",
        "/qr/{exam_id}",
        "/qr/generate/{exam_id}",
        "/qr/verify",
        "/questions/bulk",
        "/questions/{question_id}",
        "/attempts/start",
        "/attempts/{attempt_id}/answers/{question_id}",
        "/analytics/overview",
    ]
    for path in expected:
        assert path in paths, f"Missing expected API path: {path}"


def test_protected_endpoints_require_authentication():
    protected_gets = [
        "/auth/me",
        "/students/",
        "/exams/",
        "/rooms/",
        "/registrations/",
        "/seating/",
        "/attendance/",
        "/analytics/overview",
        "/admins/",
    ]
    for endpoint in protected_gets:
        response = client.get(endpoint)
        assert response.status_code == 401, f"{endpoint} returned {response.status_code}"


def test_student_token_rejected_from_admin_route():
    student_token = create_access_token(
        {
            "sub": "42",
            "username": "student_test",
            "role": "STUDENT",
            "student_id": 42,
            "password_change_only": False,
            "token_version": 0,
        }
    )

    mock_user = {
        "user_id": 42,
        "username": "student_test",
        "role": "STUDENT",
        "student_id": 42,
        "must_change_password": 0,
        "temporary_password_expires_at": None,
        "token_version": 0,
    }

    mock_conn = MagicMock()
    mock_conn.execute.return_value.mappings.return_value.first.return_value = mock_user
    mock_ctx = MagicMock()
    mock_ctx.__enter__.return_value = mock_conn
    mock_ctx.__exit__.return_value = False

    with patch("auth.engine.connect", return_value=mock_ctx):
        response = client.get(
            "/exams/",
            headers={"X-ExamNova-Token": student_token},
        )
        assert response.status_code == 403


def test_admin_cannot_access_super_admin_route():
    admin_token = create_access_token(
        {
            "sub": "2",
            "username": "admin_user",
            "role": "ADMIN",
            "student_id": None,
            "password_change_only": False,
            "token_version": 0,
        }
    )

    mock_user = {
        "user_id": 2,
        "username": "admin_user",
        "role": "ADMIN",
        "student_id": None,
        "must_change_password": 0,
        "temporary_password_expires_at": None,
        "token_version": 0,
    }

    mock_conn = MagicMock()
    mock_conn.execute.return_value.mappings.return_value.first.return_value = mock_user
    mock_ctx = MagicMock()
    mock_ctx.__enter__.return_value = mock_conn
    mock_ctx.__exit__.return_value = False

    with patch("auth.engine.connect", return_value=mock_ctx):
        response = client.get(
            "/admins/",
            headers={"X-ExamNova-Token": admin_token},
        )
        assert response.status_code == 403


def test_helper_functions():
    assert calculate_percentage(35, 50) == 70.0
    assert calculate_percentage(0, 0) == 0.0
    assert format_seat_label(1) == "S01"
    assert format_seat_label(12) == "S12"
    assert len(hash_token("sample-token")) == 64
    qr_b64 = create_qr_image("sample-token")
    assert isinstance(qr_b64, str) and len(qr_b64) > 50


def test_register_rejects_short_password():
    res = client.post(
        "/auth/register",
        json={
            "full_name": "Test Student",
            "register_number": "2026TEST01",
            "username": "test_student",
            "password": "123",
        },
    )
    assert res.status_code == 422
