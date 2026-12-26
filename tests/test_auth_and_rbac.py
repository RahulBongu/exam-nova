from __future__ import annotations

import pyotp

from app.extensions import db
from app.models.exams import Exam, ExamAssignment
from app.models.users import User
from tests.conftest import extract_csrf, login_as, logout


def test_health_endpoints_separate_core_and_vision(client):
    r1 = client.get("/health")
    assert r1.status_code == 200
    assert r1.get_json()["status"] == "ok"

    r2 = client.get("/health/ready")
    assert r2.status_code == 200
    assert r2.get_json()["database"] == "ok"

    r3 = client.get("/health/vision")
    assert r3.status_code == 200
    data = r3.get_json()
    assert "face_landmarker_ready" in data
    assert "cameras" in data


def test_no_public_signup_route(client):
    for path in ("/auth/signup", "/auth/register", "/signup", "/register"):
        assert client.get(path).status_code == 404


def test_login_logout_and_csrf_enforced(client, seed_users):
    # Missing CSRF rejected
    bad = client.post("/auth/login", data={"identifier": "stu1", "password": "StrongPass!123"})
    assert bad.status_code == 400

    res = login_as(client, "stu1")
    assert res.status_code == 302
    assert "/dashboard" in res.headers["Location"]

    # Student cannot hit admin or teacher routes
    assert client.get("/admin/").status_code == 403
    assert client.get("/admin/audit").status_code == 403
    assert client.get("/exams/questions").status_code == 403
    assert client.get("/exams/manage").status_code == 403
    assert client.get("/monitoring/").status_code == 403
    assert client.get("/incidents/").status_code == 403
    assert client.get("/halls/trace").status_code == 403

    out = logout(client)
    assert out.status_code == 302
    # After logout, dashboard redirects to login
    assert client.get("/dashboard").status_code == 302


def test_first_login_forced_password_change(client, seed_users):
    res = login_as(client, "firstlogin")
    assert res.status_code == 302
    assert "/auth/change-password" in res.headers["Location"]

    # Blocked from accessing dashboard until changed
    r_dash = client.get("/dashboard")
    assert r_dash.status_code == 302
    assert "/auth/change-password" in r_dash.headers["Location"]

    tok = extract_csrf(client.get("/auth/change-password").data)
    r_chg = client.post(
        "/auth/change-password",
        data={
            "csrf_token": tok,
            "current_password": "StrongPass!123",
            "new_password": "BrandNewSecure!456",
            "confirm_password": "BrandNewSecure!456",
        },
        follow_redirects=False,
    )
    assert r_chg.status_code == 302
    assert "/dashboard" in r_chg.headers["Location"]


def test_failed_login_rate_limiting(client, seed_users):
    for _ in range(5):
        r = login_as(client, "stu1", "WrongPass!")
        assert r.status_code in (401, 429)
    # 6th attempt must be rate-limited (429) even with right password
    r_locked = login_as(client, "stu1", "StrongPass!123")
    assert r_locked.status_code == 429


def test_rbac_cross_teacher_and_invigilator_isolation(app, client, seed_users):
    with app.app_context():
        ex1 = Exam(
            code="EX-T1",
            title="Teacher 1 Exam",
            subject_id=seed_users["sub1_id"],
            class_id=seed_users["cls1_id"],
            created_by_id=seed_users["t1_id"],
            mode="online",
            status="published",
            duration_minutes=30,
        )
        db.session.add(ex1)
        db.session.flush()
        db.session.add(ExamAssignment(exam_id=ex1.id, student_user_id=seed_users["s1_id"]))
        db.session.commit()
        ex1_id = ex1.id

    # Anonymous cannot access sensitive routes
    for url in (f"/exams/{ex1_id}/manage", f"/monitoring/exam/{ex1_id}", f"/incidents/collusion/{ex1_id}"):
        assert client.get(url).status_code == 302

    # Teacher 2 (wrong resource owner) gets 404 on Teacher 1's exam & exports
    login_as(client, "teacher2")
    assert client.get(f"/exams/{ex1_id}/manage").status_code == 404
    assert client.get(f"/monitoring/exam/{ex1_id}").status_code == 404
    assert client.get(f"/incidents/collusion/{ex1_id}").status_code == 404
    assert client.get(f"/reports/export/results/{ex1_id}").status_code == 404
    assert client.get(f"/academics/students/{seed_users['s1_id']}").status_code == 404
    logout(client)

    # Invigilator-only cannot author exams or questions
    login_as(client, "invig1")
    tok = extract_csrf(client.get("/exams/questions").data)
    r_q = client.post("/exams/questions", data={"csrf_token": tok, "prompt_text": "Nope", "question_type": "short_answer"})
    assert r_q.status_code == 403
    logout(client)

    # Admin can access everything
    login_as(client, "admin1")
    assert client.get("/admin/").status_code == 200
    assert client.get(f"/exams/{ex1_id}/manage").status_code == 200
    assert client.get(f"/incidents/collusion/{ex1_id}").status_code == 200


def test_totp_2fa_end_to_end(app, client, seed_users):
    login_as(client, "teacher1")
    tok = extract_csrf(client.get("/auth/totp").data)
    client.post("/auth/totp", data={"csrf_token": tok, "action": "begin"})
    with client.session_transaction() as sess:
        secret = sess["pending_totp_secret"]
    code = pyotp.TOTP(secret).now()
    r = client.post("/auth/totp", data={"csrf_token": tok, "action": "enable", "totp_code": code}, follow_redirects=False)
    assert r.status_code == 302
    logout(client)

    # Login without TOTP fails
    tok2 = extract_csrf(client.get("/auth/login").data)
    r_fail = client.post("/auth/login", data={"csrf_token": tok2, "identifier": "teacher1", "password": "StrongPass!123"})
    assert r_fail.status_code == 401

    # Login with valid TOTP succeeds
    r_ok = client.post(
        "/auth/login",
        data={"csrf_token": tok2, "identifier": "teacher1", "password": "StrongPass!123", "totp_code": pyotp.TOTP(secret).now()},
        follow_redirects=False,
    )
    assert r_ok.status_code == 302
