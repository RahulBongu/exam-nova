from __future__ import annotations

import re
from pathlib import Path

import pytest

from app import create_app
from app.extensions import db
from app.models.academics import (
    AcademicClass,
    Department,
    StudentEnrollment,
    Subject,
    TeacherAssignment,
)
from app.models.users import StudentProfile, TeacherProfile, User
from app.services.monitoring_rules import cooldown_tracker
from app.services.security import event_rate_limiter, login_rate_limiter


def extract_csrf(html_bytes: bytes) -> str:
    text = html_bytes.decode("utf-8", errors="ignore")
    m = re.search(r'name="csrf-token" content="([^"]+)"', text)
    if m:
        return m.group(1)
    m2 = re.search(r'name="csrf_token" value="([^"]+)"', text)
    return m2.group(1) if m2 else ""


@pytest.fixture()
def app(tmp_path: Path):
    db_file = tmp_path / "test.db"
    ev_dir = tmp_path / "evidence"
    fx_dir = tmp_path / "fixtures"
    certs_dir = tmp_path / "certs"

    application = create_app(
        {
            "TESTING": True,
            "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_file.as_posix()}",
            "EVIDENCE_DIR": str(ev_dir),
            "VIDEO_FIXTURES_DIR": str(fx_dir),
            "CERTS_DIR": str(certs_dir),
            "WTF_CSRF_ENABLED": True,
            "ALLOW_DEMO_SEED": True,
            "SECRET_KEY": "pytest-secret-key-" + "a" * 32,
        }
    )
    login_rate_limiter._buckets.clear()
    login_rate_limiter._lockouts.clear()
    event_rate_limiter._buckets.clear()
    event_rate_limiter._lockouts.clear()
    cooldown_tracker.reset()

    with application.app_context():
        db.create_all()

    yield application

    with application.app_context():
        db.session.remove()
        db.drop_all()
        db.engine.dispose()


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def csrf_post(client):
    def _post(url: str, data=None, json=None, follow_redirects=False, source_url="/auth/login", **kwargs):
        r = client.get(source_url)
        tok = extract_csrf(r.data)
        if json is not None:
            headers = dict(kwargs.pop("headers", {}))
            headers["X-CSRFToken"] = tok
            return client.post(url, json=json, headers=headers, follow_redirects=follow_redirects, **kwargs)
        payload = dict(data or {})
        payload.setdefault("csrf_token", tok)
        return client.post(url, data=payload, follow_redirects=follow_redirects, **kwargs)

    return _post


@pytest.fixture()
def seed_users(app):
    with app.app_context():
        dept = Department(code="CS", name="Computer Science")
        db.session.add(dept)
        db.session.flush()
        cls1 = AcademicClass(department_id=dept.id, code="CS-1A", name="Class 1A")
        cls2 = AcademicClass(department_id=dept.id, code="CS-1B", name="Class 1B")
        sub1 = Subject(department_id=dept.id, code="CS101", name="Algorithms")
        sub2 = Subject(department_id=dept.id, code="CS102", name="Networks")
        db.session.add_all([cls1, cls2, sub1, sub2])
        db.session.flush()

        def mk_user(uname, role, fname, must_change=False):
            u = User(
                username=uname,
                email=f"{uname}@test.local",
                full_name=fname,
                role=role,
                must_change_password=must_change,
            )
            u.set_password("StrongPass!123")
            db.session.add(u)
            db.session.flush()
            return u

        admin = mk_user("admin1", "admin", "Admin One")
        t1 = mk_user("teacher1", "teacher", "Teacher One")
        t2 = mk_user("teacher2", "teacher", "Teacher Two")
        invig = mk_user("invig1", "teacher", "Invigilator One")
        s1 = mk_user("stu1", "student", "Student One")
        s2 = mk_user("stu2", "student", "Student Two")
        temp_u = mk_user("firstlogin", "student", "First Login Student", must_change=True)

        db.session.add_all([
            TeacherProfile(user_id=t1.id, employee_code="T001", department_id=dept.id, is_invigilator_only=False),
            TeacherProfile(user_id=t2.id, employee_code="T002", department_id=dept.id, is_invigilator_only=False),
            TeacherProfile(user_id=invig.id, employee_code="T003", department_id=dept.id, is_invigilator_only=True),
            StudentProfile(user_id=s1.id, roll_number="R001", department_id=dept.id, class_id=cls1.id),
            StudentProfile(user_id=s2.id, roll_number="R002", department_id=dept.id, class_id=cls2.id),
            StudentProfile(user_id=temp_u.id, roll_number="R003", department_id=dept.id, class_id=cls1.id),
            TeacherAssignment(teacher_user_id=t1.id, class_id=cls1.id, subject_id=sub1.id),
            TeacherAssignment(teacher_user_id=t2.id, class_id=cls2.id, subject_id=sub2.id),
            StudentEnrollment(student_user_id=s1.id, class_id=cls1.id),
            StudentEnrollment(student_user_id=s2.id, class_id=cls2.id),
        ])
        db.session.commit()
        return {
            "admin_id": admin.id,
            "t1_id": t1.id,
            "t2_id": t2.id,
            "invig_id": invig.id,
            "s1_id": s1.id,
            "s2_id": s2.id,
            "temp_id": temp_u.id,
            "dept_id": dept.id,
            "cls1_id": cls1.id,
            "cls2_id": cls2.id,
            "sub1_id": sub1.id,
            "sub2_id": sub2.id,
        }


def login_as(client, username: str, password: str = "StrongPass!123"):
    r = client.get("/auth/login")
    tok = extract_csrf(r.data)
    return client.post(
        "/auth/login",
        data={"csrf_token": tok, "identifier": username, "password": password, "portal_role": "student"},
        follow_redirects=False,
    )


def logout(client):
    r = client.get("/auth/profile")
    tok = extract_csrf(r.data)
    if not tok:
        r = client.get("/auth/change-password")
        tok = extract_csrf(r.data)
    return client.post("/auth/logout", data={"csrf_token": tok}, follow_redirects=False)
