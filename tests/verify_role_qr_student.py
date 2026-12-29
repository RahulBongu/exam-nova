"""Real-browser Playwright verification for ExamNova logo, role-separated sign-in,
QR navigation/generation/scanning, student portal records, and 360px overflow.

Runs against temp local backend (:8001) and Vite dev server (:5173).
Creates isolated temporary DB records and always deletes them in finally.
"""

import os
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from playwright.sync_api import sync_playwright
from sqlalchemy import text

from auth import password_hash
from database import engine

API_BASE = "http://127.0.0.1:8001"
APP_BASE = "http://127.0.0.1:5173"
OUT_DIR = ROOT / "docs" / "ui" / "role-qr"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def check_no_h_overflow(page, label: str):
    dims = page.evaluate("() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })")
    assert dims["sw"] <= dims["iw"] + 1, f"Horizontal overflow at 360px on {label}: {dims}"


def main():
    db_host = os.getenv("DB_HOST", "localhost").strip().lower()
    if db_host not in ("localhost", "127.0.0.1", "::1"):
        raise RuntimeError(f"Refusing to run against non-local DB host: {db_host}")

    tag = datetime.now(timezone.utc).strftime("%H%M%S")
    pw = f"VerifyPass!{tag}"
    pw_hash = password_hash.hash(pw)

    created = {"user_ids": [], "student_ids": [], "exam_ids": [], "room_ids": [], "seat_ids": []}
    admin_user = f"pw_admin_{tag}"
    student_user = f"pw_student_{tag}"

    try:
        with engine.begin() as conn:
            sid = conn.execute(
                text("INSERT INTO students (register_number, full_name, email) VALUES (:rn, :fn, :em)"),
                {"rn": f"PW{tag}01", "fn": "Ananya Verification", "em": f"pw_{tag}@local.test"},
            ).lastrowid
            created["student_ids"].append(sid)

            uid_a = conn.execute(
                text("""
                    INSERT INTO users (username, password_hash, role, student_id, full_name, email, must_change_password, token_version)
                    VALUES (:u, :ph, 'SUPER_ADMIN', NULL, 'Verify Admin', :em, 0, 0)
                """),
                {"u": admin_user, "ph": pw_hash, "em": f"{admin_user}@local.test"},
            ).lastrowid
            uid_s = conn.execute(
                text("""
                    INSERT INTO users (username, password_hash, role, student_id, full_name, email, must_change_password, token_version)
                    VALUES (:u, :ph, 'STUDENT', :sid, 'Ananya Verification', :em, 0, 0)
                """),
                {"u": student_user, "ph": pw_hash, "sid": sid, "em": f"{student_user}@local.test"},
            ).lastrowid
            created["user_ids"].extend([uid_a, uid_s])

            room_id = conn.execute(
                text("INSERT INTO rooms (room_name, capacity) VALUES (:n, 10)"),
                {"n": f"Verify Hall {tag}"},
            ).lastrowid
            created["room_ids"].append(room_id)
            seat_id = conn.execute(
                text("INSERT INTO seats (room_id, seat_number) VALUES (:r, 'A01')"),
                {"r": room_id},
            ).lastrowid
            created["seat_ids"].append(seat_id)

            today = date.today()
            e_pub = conn.execute(
                text("""
                    INSERT INTO exams (exam_name, subject, exam_date, start_time, end_time, mode, results_published)
                    VALUES (:n, 'Algorithms', :d, '09:00:00', '10:00:00', 'ONLINE', 1)
                """),
                {"n": f"Algorithms Verify {tag}", "d": today - timedelta(days=2)},
            ).lastrowid
            e_unpub = conn.execute(
                text("""
                    INSERT INTO exams (exam_name, subject, exam_date, start_time, end_time, mode, results_published)
                    VALUES (:n, 'Operating Systems', :d, '11:00:00', '12:00:00', 'ONLINE', 0)
                """),
                {"n": f"OS Secret Verify {tag}", "d": today - timedelta(days=1)},
            ).lastrowid
            e_off = conn.execute(
                text("""
                    INSERT INTO exams (exam_name, subject, exam_date, start_time, end_time, mode, results_published)
                    VALUES (:n, 'Networks', :d, '14:00:00', '16:00:00', 'OFFLINE', 0)
                """),
                {"n": f"Networks Hall Verify {tag}", "d": today + timedelta(days=1)},
            ).lastrowid
            created["exam_ids"].extend([e_pub, e_unpub, e_off])

            for eid in (e_pub, e_unpub, e_off):
                conn.execute(
                    text("INSERT INTO exam_registrations (exam_id, student_id) VALUES (:e, :s)"),
                    {"e": eid, "s": sid},
                )

            conn.execute(
                text("""
                    INSERT INTO seating_assignments (exam_id, student_id, room_id, seat_id)
                    VALUES (:e, :s, :r, :st)
                """),
                {"e": e_off, "s": sid, "r": room_id, "st": seat_id},
            )
            conn.execute(
                text("""
                    INSERT INTO exam_attempts (exam_id, student_id, score, total_marks, started_at, submitted_at, status)
                    VALUES (:e, :s, 17, 20, NOW(), NOW(), 'SUBMITTED')
                """),
                {"e": e_pub, "s": sid},
            )
            conn.execute(
                text("""
                    INSERT INTO exam_attempts (exam_id, student_id, score, total_marks, started_at, submitted_at, status)
                    VALUES (:e, :s, 19, 20, NOW(), NOW(), 'SUBMITTED')
                """),
                {"e": e_unpub, "s": sid},
            )

        # Fetch a real QR token for e_off via API so manual scan tests the exact live flow
        import urllib.request, json
        def post_json(path, body, token=None):
            req = urllib.request.Request(
                f"{API_BASE}{path}",
                data=json.dumps(body).encode(),
                headers={"Content-Type": "application/json", **({"X-ExamNova-Token": token} if token else {})},
                method="POST",
            )
            with urllib.request.urlopen(req) as resp:
                return json.loads(resp.read().decode())

        ad_tok = post_json("/auth/login", {"username": admin_user, "password": pw, "portal": "admin"})["access_token"]
        qr_gen = post_json(f"/qr/generate/{e_off}", {}, token=ad_tok)
        real_qr_token = qr_gen["qr_codes"][0]["token"]

        page_errors = []
        console_errors = []
        allow_error_status = {"active": False}

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()

            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.on("console", lambda msg: (
                console_errors.append(msg.text)
                if msg.type == "error" and not allow_error_status["active"]
                and "403" not in msg.text and "400" not in msg.text
                else None
            ))

            # 1. Role chooser at /
            page.goto(f"{APP_BASE}/", wait_until="networkidle")
            page.get_by_role("link", name="Administrator sign-in").wait_for()
            page.get_by_role("link", name="Student sign-in").wait_for()
            assert page.locator("svg rect[fill='#C6F432']").count() >= 1, "New logo SVG missing on role chooser"
            page.screenshot(path=str(OUT_DIR / "01-login-chooser-1440.png"))

            # 2. Admin login rejects student account safely
            page.get_by_role("link", name="Administrator sign-in").click()
            page.get_by_role("heading", name="Administrator sign-in").wait_for()
            allow_error_status["active"] = True
            page.fill("#username", student_user)
            page.fill("#password", pw)
            page.get_by_role("button", name="Sign in as administrator").click()
            page.get_by_role("alert").wait_for()
            assert "Student sign-in" in page.get_by_role("alert").inner_text()
            assert page.evaluate("() => sessionStorage.getItem('examnova_token')") is None
            page.screenshot(path=str(OUT_DIR / "02-admin-login-1440.png"))
            allow_error_status["active"] = False

            # 3. Valid admin login
            page.fill("#username", admin_user)
            page.fill("#password", pw)
            page.get_by_role("button", name="Sign in as administrator").click()
            page.locator("nav.top-pill-nav").wait_for()
            page.wait_for_timeout(800)
            nav_text = page.locator("nav.top-pill-nav").inner_text()
            for expected in ("Today", "People", "Exams", "Halls", "QR", "Insights"):
                assert expected in nav_text, f"Missing nav group {expected} in {nav_text}"
            page.screenshot(path=str(OUT_DIR / "04-admin-today-1440.png"))

            # Verify Halls sub-nav no longer duplicates QR cards / Scan QR
            page.locator("nav.top-pill-nav").get_by_role("link", name="Halls").click()
            page.locator("nav.sub-pill-nav").wait_for()
            halls_sub = page.locator("nav.sub-pill-nav").inner_text()
            assert "QR" not in halls_sub, f"Duplicate QR link left in Halls: {halls_sub}"

            # 4. Back-compat redirect /qr-codes -> /qr/generate
            page.goto(f"{APP_BASE}/qr-codes", wait_until="networkidle")
            page.wait_for_url(f"{APP_BASE}/qr/generate")
            page.get_by_role("heading", name="Generate QR", exact=True).wait_for()
            page.select_option("#qr-exam-select", str(e_off))
            page.wait_for_timeout(400)
            page.get_by_text("1 active issued").wait_for()
            page.screenshot(path=str(OUT_DIR / "05-admin-qr-generate-1440.png"))

            # 5. Back-compat redirect /qr-verification -> /qr/scan + wrong-exam + valid + duplicate
            page.goto(f"{APP_BASE}/qr-verification", wait_until="networkidle")
            page.wait_for_url(f"{APP_BASE}/qr/scan")
            page.get_by_role("heading", name="Scan QR", exact=True).wait_for()

            # Wrong exam check
            allow_error_status["active"] = True
            page.select_option("#qr-scan-exam-select", str(e_pub))
            page.fill("#qr-manual-token", real_qr_token)
            page.get_by_role("button", name="Verify token").click()
            page.get_by_text("different examination").wait_for()
            allow_error_status["active"] = False

            # Correct exam check -> Checked in
            page.select_option("#qr-scan-exam-select", str(e_off))
            page.fill("#qr-manual-token", real_qr_token)
            page.get_by_role("button", name="Verify token").click()
            page.get_by_text("Checked in").wait_for()
            page.screenshot(path=str(OUT_DIR / "06-admin-qr-scan-1440.png"))

            # Duplicate check -> Already checked in
            page.fill("#qr-manual-token", real_qr_token)
            page.get_by_role("button", name="Verify token").click()
            page.get_by_text("Already checked in").wait_for()

            # 6. Admin logout -> /admin/login
            page.get_by_role("button", name="Sign out").click()
            page.wait_for_url(f"{APP_BASE}/admin/login")

            # 7. Student login rejects admin account safely
            page.get_by_role("link", name="Student sign-in").click()
            page.wait_for_url(f"{APP_BASE}/student/login")
            allow_error_status["active"] = True
            page.fill("#username", admin_user)
            page.fill("#password", pw)
            page.get_by_role("button", name="Sign in as student").click()
            page.get_by_role("alert").wait_for()
            assert "Administrator sign-in" in page.get_by_role("alert").inner_text()
            assert page.evaluate("() => sessionStorage.getItem('examnova_token')") is None
            page.screenshot(path=str(OUT_DIR / "03-student-login-1440.png"))
            allow_error_status["active"] = False

            # 8. Valid student login -> /student overview + refresh persistence
            page.fill("#username", student_user)
            page.fill("#password", pw)
            page.get_by_role("button", name="Sign in as student").click()
            page.wait_for_url(f"{APP_BASE}/student")
            page.wait_for_timeout(700)
            st_nav = page.locator("nav.top-pill-nav").inner_text()
            for expected in ("Overview", "My exams", "My records", "Profile"):
                assert expected in st_nav, f"Missing student nav {expected} in {st_nav}"
            for forbidden in ("People", "Rooms", "Halls", "QR", "Insights", "Admins"):
                assert forbidden not in st_nav, f"Admin nav leaked to student: {forbidden}"
            assert "100%" in page.locator("#main-content").inner_text()
            assert "85%" in page.locator("#main-content").inner_text()
            assert f"OS Secret Verify {tag}" not in page.locator("#main-content").inner_text() or "19" not in page.locator("#main-content").inner_text()
            page.screenshot(path=str(OUT_DIR / "07-student-overview-1440.png"))

            # Refresh persistence
            page.reload(wait_until="networkidle")
            page.wait_for_url(f"{APP_BASE}/student")
            page.get_by_text("Overall attendance").count()

            # 9. Student direct URL blocking
            page.goto(f"{APP_BASE}/students", wait_until="networkidle")
            page.get_by_role("heading", name="Permission denied").wait_for()
            page.screenshot(path=str(OUT_DIR / "08-student-blocked-direct-url-1440.png"))
            page.goto(f"{APP_BASE}/qr/generate", wait_until="networkidle")
            page.get_by_role("heading", name="Permission denied").wait_for()

            # 10. Student Results (published only!)
            page.goto(f"{APP_BASE}/student/results", wait_until="networkidle")
            page.get_by_text(f"Algorithms Verify {tag}").first.wait_for()
            results_text = page.locator("#main-content").inner_text()
            assert f"OS Secret Verify {tag}" not in results_text, "Unpublished exam leaked into My results!"
            assert "17 / 20" in results_text
            page.screenshot(path=str(OUT_DIR / "09-student-results-1440.png"))

            # 11. Student Attendance
            page.goto(f"{APP_BASE}/student/attendance", wait_until="networkidle")
            page.get_by_text(f"Verify Hall {tag}").first.wait_for()
            att_text = page.locator("#main-content").inner_text()
            assert "100%" in att_text and "Present" in att_text and "QR" in att_text
            page.screenshot(path=str(OUT_DIR / "10-student-attendance-1440.png"))

            # 12. Student Exam History (no unpublished mark leak!)
            page.goto(f"{APP_BASE}/student/history", wait_until="networkidle")
            page.get_by_text(f"OS Secret Verify {tag}").first.wait_for()
            hist_text = page.locator("#main-content").inner_text()
            assert "Awaiting publication" in hist_text
            assert "19/20" not in hist_text and "95%" not in hist_text, "Unpublished score leaked into Exam history!"
            assert f"Verify Hall {tag}" in hist_text
            page.screenshot(path=str(OUT_DIR / "11-student-history-1440.png"))

            # 13. Student Profile
            page.goto(f"{APP_BASE}/student/profile", wait_until="networkidle")
            page.get_by_text("Ananya Verification").first.wait_for()
            page.get_by_text("Password and security").wait_for()
            page.screenshot(path=str(OUT_DIR / "12-student-profile-1440.png"))

            # 14. Landing page logo
            page.goto(f"{APP_BASE}/landing.html", wait_until="networkidle")
            assert page.locator("svg rect[fill='#C6F432']").count() >= 1, "New logo SVG missing on landing.html"
            page.screenshot(path=str(OUT_DIR / "13-landing-1440.png"))

            # 15. Student phone 390x844 & 360px overflow
            page.set_viewport_size({"width": 390, "height": 844})
            page.goto(f"{APP_BASE}/student", wait_until="networkidle")
            page.get_by_text("Upcoming and open examinations").wait_for()
            page.wait_for_timeout(300)
            page.screenshot(path=str(OUT_DIR / "15-student-overview-390.png"))
            page.goto(f"{APP_BASE}/student/attendance", wait_until="networkidle")
            page.get_by_text("Overall attendance").wait_for()
            page.get_by_text(f"Verify Hall {tag}").first.wait_for()
            page.wait_for_timeout(300)
            page.screenshot(path=str(OUT_DIR / "16-student-attendance-390.png"))

            page.set_viewport_size({"width": 360, "height": 780})
            for route in ("/student", "/student/exams", "/student/results", "/student/attendance", "/student/history", "/student/profile"):
                page.goto(f"{APP_BASE}{route}", wait_until="networkidle")
                page.wait_for_timeout(200)
                check_no_h_overflow(page, route)

            # Student logout -> /student/login
            page.set_viewport_size({"width": 1440, "height": 900})
            page.goto(f"{APP_BASE}/student", wait_until="networkidle")
            page.get_by_role("button", name="Sign out").click()
            page.wait_for_url(f"{APP_BASE}/student/login")
            assert page.evaluate("() => sessionStorage.getItem('examnova_token')") is None

            # Login phone + 360px overflow
            page.set_viewport_size({"width": 390, "height": 844})
            page.goto(f"{APP_BASE}/login", wait_until="networkidle")
            page.screenshot(path=str(OUT_DIR / "17-login-chooser-390.png"))
            page.set_viewport_size({"width": 360, "height": 780})
            for route in ("/login", "/admin/login", "/student/login"):
                page.goto(f"{APP_BASE}{route}", wait_until="networkidle")
                check_no_h_overflow(page, route)

            # Admin phone + More drawer + 360px overflow
            page.goto(f"{APP_BASE}/admin/login", wait_until="networkidle")
            page.fill("#username", admin_user)
            page.fill("#password", pw)
            page.get_by_role("button", name="Sign in as administrator").click()
            page.wait_for_url(f"{APP_BASE}/")
            page.set_viewport_size({"width": 390, "height": 844})
            page.goto(f"{APP_BASE}/qr/generate", wait_until="networkidle")
            page.wait_for_timeout(400)
            page.get_by_role("button", name="More navigation sections").click()
            page.get_by_role("dialog", name="Navigation").wait_for()
            assert "Scan QR" in page.get_by_role("dialog", name="Navigation").inner_text()
            page.get_by_role("button", name="Close panel").click()
            page.screenshot(path=str(OUT_DIR / "14-admin-qr-generate-390.png"))

            page.set_viewport_size({"width": 360, "height": 780})
            for route in ("/", "/qr/generate", "/qr/scan"):
                page.goto(f"{APP_BASE}{route}", wait_until="networkidle")
                page.wait_for_timeout(200)
                check_no_h_overflow(page, route)

            browser.close()

        assert not page_errors, f"Uncaught page errors: {page_errors}"
        assert not console_errors, f"Unexpected console errors: {console_errors}"
        print("ALL Playwright browser verification checks PASSED.")
    finally:
        with engine.begin() as conn:
            if created["exam_ids"]:
                ids = ",".join(str(int(i)) for i in created["exam_ids"])
                conn.execute(text(f"DELETE FROM seating_assignments WHERE exam_id IN ({ids})"))
                conn.execute(text(f"DELETE FROM attendance WHERE exam_id IN ({ids})"))
                conn.execute(text(f"DELETE FROM qr_credentials WHERE exam_id IN ({ids})"))
                conn.execute(text(f"DELETE FROM exam_attempts WHERE exam_id IN ({ids})"))
                conn.execute(text(f"DELETE FROM exam_registrations WHERE exam_id IN ({ids})"))
                conn.execute(text(f"DELETE FROM exams WHERE exam_id IN ({ids})"))
            if created["seat_ids"]:
                sids = ",".join(str(int(i)) for i in created["seat_ids"])
                conn.execute(text(f"DELETE FROM seats WHERE seat_id IN ({sids})"))
            if created["room_ids"]:
                rids = ",".join(str(int(i)) for i in created["room_ids"])
                conn.execute(text(f"DELETE FROM rooms WHERE room_id IN ({rids})"))
            if created["user_ids"]:
                uids = ",".join(str(int(i)) for i in created["user_ids"])
                conn.execute(text(f"DELETE FROM users WHERE user_id IN ({uids})"))
            if created["student_ids"]:
                sids = ",".join(str(int(i)) for i in created["student_ids"])
                conn.execute(text(f"DELETE FROM students WHERE student_id IN ({sids})"))


if __name__ == "__main__":
    main()
