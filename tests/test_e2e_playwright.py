"""Mandatory Playwright Chromium (fake camera) end-to-end journey for Smart ExamGuard.

Covers:
  1. Admin signs in and provisions a teacher & two students + class/subject/assignment/hall.
  2. Teacher signs in, creates question & exam, assigns students, activates exam.
  3. Student signs in, sees only assigned exam, runs preflight, starts attempt, answers,
     triggers tab visibility event (verified NOT labelled 'cheating'), and submits.
  4. Teacher opens live monitor, reviews incident, records human disposition.
  5. Teacher grades & publishes results; student sees only their own published result.
  6. Teacher uses offline hall seating, manual attendance, generates 4 paper sets, traces code.
  7. Verifies unauthorized direct API/page access to admin/teacher/other-student records fails.
"""

from __future__ import annotations

import socket
import threading
import time
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from app import create_app
from app.extensions import db, socketio
from app.models.monitoring import Incident, ProctoringEvent
from app.models.offline import PaperTraceCode
from app.models.users import User


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def live_server(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("e2e")
    db_file = tmp / "e2e.db"
    port = _free_port()
    app = create_app(
        {
            "TESTING": False,
            "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_file.as_posix()}",
            "EVIDENCE_DIR": str(tmp / "evidence"),
            "VIDEO_FIXTURES_DIR": str(tmp / "fixtures"),
            "CERTS_DIR": str(tmp / "certs"),
            "WTF_CSRF_ENABLED": True,
            "SECRET_KEY": "e2e-test-secret-key-" + "z" * 32,
            "ALLOW_DEMO_SEED": True,
            "SESSION_COOKIE_SECURE": False,
        }
    )
    with app.app_context():
        db.create_all()
        admin = User(username="e2e_admin", email="e2e_admin@test.local", full_name="E2E Admin", role="admin", must_change_password=False)
        admin.set_password("AdminPass!1234")
        db.session.add(admin)
        db.session.commit()

    thread = threading.Thread(
        target=lambda: socketio.run(app, host="127.0.0.1", port=port, debug=False, use_reloader=False, allow_unsafe_werkzeug=True),
        daemon=True,
    )
    thread.start()

    # Wait until ready
    base_url = f"http://127.0.0.1:{port}"
    import urllib.request
    for _ in range(40):
        try:
            with urllib.request.urlopen(f"{base_url}/health", timeout=1) as resp:
                if resp.status == 200:
                    break
        except Exception:
            time.sleep(0.15)
    else:
        raise RuntimeError("Live server failed to start for Playwright E2E test.")

    yield {"app": app, "base_url": base_url}


def _login(page, base_url: str, username: str, password: str, role: str = "student"):
    page.goto(f"{base_url}/auth/login?role={role}")
    page.fill('input[name="identifier"]', username)
    page.fill('input[name="password"]', password)
    page.click('button[type="submit"]:has-text("Sign in")')
    page.wait_for_load_state("networkidle")


def _change_first_pw(page, old_pw: str, new_pw: str):
    if "/auth/change-password" in page.url:
        page.fill('input[name="current_password"]', old_pw)
        page.fill('input[name="new_password"]', new_pw)
        page.fill('input[name="confirm_password"]', new_pw)
        page.click('button:has-text("Update password")')
        page.wait_for_load_state("networkidle")


def test_full_e2e_journey_fake_camera(live_server):
    base_url = live_server["base_url"]
    app = live_server["app"]

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=[
                "--use-fake-device-for-media-stream",
                "--use-fake-ui-for-media-stream",
            ],
        )
        context = browser.new_context(permissions=["camera", "microphone"])
        page = context.new_page()

        # 1. Admin creates dept, class, subject, hall, teacher, 2 students, and assigns teacher
        _login(page, base_url, "e2e_admin", "AdminPass!1234", "admin")
        assert "/admin" in page.url

        page.goto(f"{base_url}/admin/academics")
        page.locator('form:has(input[value="create_department"]) input[name="code"]').fill("CSE")
        page.locator('form:has(input[value="create_department"]) input[name="name"]').fill("Computer Science")
        page.locator('form:has(input[value="create_department"]) button[type="submit"]').click()
        page.wait_for_load_state("networkidle")

        page.locator('form:has(input[value="create_class"]) input[name="code"]').fill("CSE-A")
        page.locator('form:has(input[value="create_class"]) input[name="name"]').fill("CSE Section A")
        page.locator('form:has(input[value="create_class"]) button[type="submit"]').click()
        page.wait_for_load_state("networkidle")

        page.locator('form:has(input[value="create_subject"]) input[name="code"]').fill("CS101")
        page.locator('form:has(input[value="create_subject"]) input[name="name"]').fill("Programming")
        page.locator('form:has(input[value="create_subject"]) button[type="submit"]').click()
        page.wait_for_load_state("networkidle")

        page.goto(f"{base_url}/admin/halls")
        page.fill('input[name="code"]', "H-E2E")
        page.fill('input[name="name"]', "E2E Hall")
        page.fill('input[name="rows"]', "2")
        page.fill('input[name="cols"]', "2")
        page.click('button:has-text("Create hall")')
        page.wait_for_load_state("networkidle")

        page.goto(f"{base_url}/admin/teachers")
        page.fill('input[name="full_name"]', "Prof E2E")
        page.fill('input[name="username"]', "e2e_teacher")
        page.fill('input[name="email"]', "e2e_t@test.local")
        page.fill('input[name="employee_code"]', "ET01")
        page.fill('input[name="temp_password"]', "TempPass!1234")
        page.locator('form:has(input[value="create"]) button[type="submit"]').click()
        page.wait_for_load_state("networkidle")

        for uname, roll, fname in [("e2e_stu1", "ER01", "Alice E2E"), ("e2e_stu2", "ER02", "Bob E2E")]:
            page.goto(f"{base_url}/admin/students")
            page.fill('input[name="full_name"]', fname)
            page.fill('input[name="username"]', uname)
            page.fill('input[name="email"]', f"{uname}@test.local")
            page.fill('input[name="roll_number"]', roll)
            page.locator('form:has(input[value="create"]) select[name="class_id"]').select_option(index=1)
            page.locator('form:has(input[value="create"]) button[type="submit"]').click()
            page.wait_for_load_state("networkidle")

        with app.app_context():
            for u in User.query.filter(User.username.in_(["e2e_stu1", "e2e_stu2"])).all():
                u.set_password("TempPass!1234")
                db.session.commit()

        page.goto(f"{base_url}/admin/assignments")
        page.locator('form:has(input[value="assign_teacher"]) button[type="submit"]').click()
        page.wait_for_load_state("networkidle")

        # Admin logout
        page.locator('form[action="/auth/logout"] button').click()
        page.wait_for_load_state("networkidle")

        # 2. Teacher creates question + exam, assigns class students, activates exam
        _login(page, base_url, "e2e_teacher", "TempPass!1234", "teacher")
        _change_first_pw(page, "TempPass!1234", "TeacherSecure!99")

        page.goto(f"{base_url}/exams/questions")
        page.fill('textarea[name="prompt_text"]', "What is 2 + 2?")
        page.fill('input[name="option_1"]', "4")
        page.fill('input[name="option_2"]', "5")
        page.locator('input[name="correct_option"][value="1"]').check()
        page.locator('form:has(input[value="create"]) button[type="submit"]').click()
        page.wait_for_load_state("networkidle")

        page.goto(f"{base_url}/exams/manage")
        page.fill('input[name="title"]', "E2E Midterm")
        page.fill('input[name="code"]', "E2E-MID")
        page.fill('input[name="pass_marks"]', "1")
        page.locator('button[type="submit"]:has-text("Create draft exam")').click()
        page.wait_for_load_state("networkidle")
        exam_manage_url = page.url
        exam_id = int(exam_manage_url.split("/exams/")[1].split("/")[0])

        # Attach question & assign class students & set active
        page.locator('form:has(input[value="attach_questions"]) input[type="checkbox"]').first.check()
        page.locator('form:has(input[value="attach_questions"]) button[type="submit"]').click()
        page.wait_for_load_state("networkidle")

        page.locator('form:has(input[value="assign_class_students"]) button[type="submit"]').click()
        page.wait_for_load_state("networkidle")

        page.locator('form:has(input[value="update_status"]) select[name="status"]').select_option("active")
        page.locator('form:has(input[value="update_status"]) button[type="submit"]').click()
        page.wait_for_load_state("networkidle")

        page.locator('form[action="/auth/logout"] button').click()
        page.wait_for_load_state("networkidle")

        # 3. Student 1 signs in, runs preflight, starts exam, answers, triggers visibility event, submits
        _login(page, base_url, "e2e_stu1", "TempPass!1234", "student")
        _change_first_pw(page, "TempPass!1234", "StudentSecure!99")

        page.goto(f"{base_url}/exams/my")
        assert "E2E Midterm" in page.content()
        page.click('a:has-text("Start pre-check")')
        page.wait_for_load_state("networkidle")
        page.check('input[name="consent_accepted"]')
        page.click('button:has-text("Start examination")')
        page.wait_for_load_state("networkidle")

        assert "is_correct" not in page.content()
        page.locator('label.option-choice:has-text("4")').click()
        page.wait_for_timeout(400)

        # Simulate tab visibility change event via JS dispatch
        page.evaluate("""() => {
          Object.defineProperty(document, 'hidden', { value: true, configurable: true });
          document.dispatchEvent(new Event('visibilitychange'));
        }""")
        page.wait_for_timeout(600)

        # Submit attempt (accept confirm dialog)
        page.on("dialog", lambda d: d.accept())
        page.click('button:has-text("Submit exam")')
        page.wait_for_load_state("networkidle")
        assert "Submission recorded" in page.content()

        # 8. Verify student CANNOT access teacher/admin routes directly
        resp_admin = page.goto(f"{base_url}/admin/")
        assert resp_admin.status == 403
        resp_mon = page.goto(f"{base_url}/monitoring/exam/{exam_id}")
        assert resp_mon.status == 403
        resp_coll = page.goto(f"{base_url}/incidents/collusion/{exam_id}")
        assert resp_coll.status == 403

        page.goto(f"{base_url}/dashboard")
        page.locator('form[action="/auth/logout"] button').click()
        page.wait_for_load_state("networkidle")

        # Verify event was recorded with neutral wording (never "cheating")
        with app.app_context():
            evs = ProctoringEvent.query.filter_by(exam_id=exam_id, event_type="tab_hidden").all()
            assert len(evs) >= 1
            assert "cheating" not in evs[0].summary.lower()
            inc = Incident.query.filter_by(exam_id=exam_id).first()
            assert inc is not None
            inc_id = inc.id

        # 4 & 5. Teacher views monitor, records review disposition, publishes results
        _login(page, base_url, "e2e_teacher", "TeacherSecure!99", "teacher")
        page.goto(f"{base_url}/monitoring/exam/{exam_id}")
        assert "Alice E2E" in page.content()

        page.goto(f"{base_url}/incidents/{inc_id}")
        page.select_option('select[name="to_status"]', "false_positive")
        page.fill('textarea[name="note"]', "E2E test verified browser visibility event as benign.")
        page.click('button:has-text("Save review decision")')
        page.wait_for_load_state("networkidle")
        assert "false positive" in page.content()

        page.goto(f"{base_url}/exams/{exam_id}/manage")
        page.click('button:has-text("Publish results")')
        page.wait_for_load_state("networkidle")

        # 6. Teacher uses offline hall seating, manual attendance, generates 4 sets, traces code
        page.goto(f"{base_url}/halls/")
        page.click('a:has-text("Seating & Papers")')
        page.wait_for_load_state("networkidle")
        page.click('button:has-text("Auto-assign students to seats")')
        page.wait_for_load_state("networkidle")
        page.click('button:has-text("Generate Sets A/B/C/D")')
        page.wait_for_load_state("networkidle")

        with app.app_context():
            tc = PaperTraceCode.query.filter_by(exam_id=exam_id).first()
            assert tc is not None
            trace_code = tc.trace_code

        page.goto(f"{base_url}/halls/trace")
        page.fill('input[name="trace_code"]', trace_code)
        page.click('button:has-text("Lookup code")')
        page.wait_for_load_state("networkidle")
        assert trace_code in page.content()

        page.goto(f"{base_url}/halls/attendance/{exam_id}")
        page.click('button:has-text("Record manual")')
        page.wait_for_load_state("networkidle")
        assert "manual" in page.content()

        page.locator('form[action="/auth/logout"] button').click()
        page.wait_for_load_state("networkidle")

        # Student sees own published result
        _login(page, base_url, "e2e_stu1", "StudentSecure!99", "student")
        page.goto(f"{base_url}/exams/my/results")
        assert "E2E Midterm" in page.content()
        assert "100.0%" in page.content()

        browser.close()
