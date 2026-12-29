"""Phase 0 verification suite: API security/timezone tests + Playwright E2E flows & bug regressions."""

import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import urllib.error
import urllib.request
from sqlalchemy import text
from database import engine
import v2_fixtures as fx

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
API = os.environ.get("EXAMNOVA_API_URL", "http://127.0.0.1:8001")
WEB = os.environ.get("EXAMNOVA_WEB_URL", "http://127.0.0.1:5174")
IST = timezone(timedelta(hours=5, minutes=30))


def api_req(method, path, body=None, token=None, base=API):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"}
    if token:
        headers["X-ExamNova-Token"] = token
    req = urllib.request.Request(base + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8")
        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = {"raw": raw}
        return e.code, parsed


def login_api(username, password):
    status, data = api_req("POST", "/auth/login", {"username": username, "password": password})
    assert status == 200, f"login failed for {username}: {status} {data}"
    return data["access_token"]


def login_ui(page, username, password):
    page.goto(WEB + "/", wait_until="networkidle")
    page.fill("#username", username)
    page.fill("#password", password)
    page.get_by_role("button", name="Sign in", exact=True).click()
    page.wait_for_timeout(800)


def test_backend_bugs(data):
    print("[1/3] Testing backend Bug 1 (question gating), Bug 2 (server_now/ends_at), Bug 4 (UTC vs Asia/Kolkata)...")
    admin_tok = login_api(data["admin"], fx.PASSWORDS["zz_admin"])
    s1_tok = login_api(data["student"], fx.PASSWORDS["zz_student"])  # already submitted
    s2_tok = login_api(data["student2"], fx.PASSWORDS["zz_student2"])  # has IN_PROGRESS attempt

    # Bug 4: DB session timezone must be UTC (+00:00)
    with engine.connect() as c:
        tz = c.execute(text("SELECT @@session.time_zone")).scalar()
        assert tz == "+00:00", f"Expected UTC session time_zone, got {tz}"
        print("  OK Bug 4a: DB session pinned to UTC (+00:00)")

        # Verify IST window shifted by -330 min matches UTC NOW()
        now_ist = datetime.now(IST)
        start_ist = (now_ist - timedelta(minutes=30)).strftime("%H:%M:%S")
        end_ist = (now_ist + timedelta(minutes=30)).strftime("%H:%M:%S")
        c.execute(text(
            "INSERT INTO exams (exam_name, subject, exam_date, start_time, end_time, mode) "
            "VALUES ('ZZ TZ Check Open', 'CS', :d, :s, :e, 'ONLINE')"
        ), {"d": now_ist.date().isoformat(), "s": start_ist, "e": end_ist})
        open_exam_id = c.execute(text("SELECT LAST_INSERT_ID()")).scalar()

        # Future exam 2 hours ahead in IST
        f_start = (now_ist + timedelta(hours=2)).strftime("%H:%M:%S")
        f_end = (now_ist + timedelta(hours=3)).strftime("%H:%M:%S")
        f_date = (now_ist + timedelta(hours=2)).date().isoformat()
        if f_end <= f_start:
            f_start, f_end = "22:00:00", "23:30:00"
        c.execute(text(
            "INSERT INTO exams (exam_name, subject, exam_date, start_time, end_time, mode) "
            "VALUES ('ZZ TZ Check Future', 'CS', :d, :s, :e, 'ONLINE')"
        ), {"d": f_date, "s": f_start, "e": f_end})
        future_exam_id = c.execute(text("SELECT LAST_INSERT_ID()")).scalar()

        c.execute(text(
            "INSERT INTO exam_registrations (exam_id, student_id) VALUES (:e1, :s2), (:e2, :s2)"
        ), {"e1": open_exam_id, "e2": future_exam_id, "s2": data["student_ids"][1]})
        c.execute(text(
            "INSERT INTO questions (exam_id, question_text, option_a, option_b, option_c, option_d, correct_option, marks) "
            "VALUES (:e, 'TZ question?', 'A', 'B', 'C', 'D', 'A', 1)"
        ), {"e": open_exam_id})
        c.commit()

    # Bug 1: s1 has SUBMITTED attempt (not IN_PROGRESS) -> 403
    st, body = api_req("GET", f"/questions/student/exam/{data['online_exam_id']}", token=s1_tok)
    assert st == 403, f"Bug 1 failed: submitted student got {st}: {body}"
    print("  OK Bug 1a: submitted student denied questions (403)")

    # Bug 1: s2 registered for open_exam_id WITHOUT starting attempt -> 403
    st, body = api_req("GET", f"/questions/student/exam/{open_exam_id}", token=s2_tok)
    assert st == 403, f"Bug 1 failed: student without attempt got {st}: {body}"
    print("  OK Bug 1b: registered student without attempt denied questions (403)")

    # Bug 1 + Bug 4: s2 starts future_exam_id -> 409 (not started yet in Asia/Kolkata)
    st, body = api_req("POST", "/attempts/start", {"exam_id": future_exam_id}, token=s2_tok)
    assert st == 409, f"Bug 4 failed: future IST exam allowed start: {st} {body}"
    print("  OK Bug 4b: future IST exam blocked with DB in UTC (409)")

    # Bug 1 + Bug 2: s2 starts open_exam_id -> 200 with ISO UTC server_now & ends_at
    st, start_body = api_req("POST", "/attempts/start", {"exam_id": open_exam_id}, token=s2_tok)
    assert st == 200, f"Open IST exam failed to start: {st} {start_body}"
    assert "server_now" in start_body and start_body["server_now"].endswith("Z"), start_body
    assert "ends_at" in start_body and start_body["ends_at"].endswith("Z"), start_body
    new_attempt_id = start_body["attempt_id"]
    print("  OK Bug 2a: /attempts/start returns UTC server_now & ends_at")

    # Bug 1: now s2 has IN_PROGRESS attempt inside window -> 200
    st, q_body = api_req("GET", f"/questions/student/exam/{open_exam_id}", token=s2_tok)
    assert st == 200 and len(q_body.get("questions", [])) == 1, f"{st} {q_body}"
    qid = q_body["questions"][0]["question_id"]
    print("  OK Bug 1c: IN_PROGRESS student inside window gets questions (200)")

    # Bug 2: GET /attempts/{id} and PUT answer also return server_now & ends_at
    st, att_body = api_req("GET", f"/attempts/{new_attempt_id}", token=s2_tok)
    assert st == 200 and att_body.get("server_now", "").endswith("Z") and att_body.get("ends_at", "").endswith("Z"), att_body
    st, save_body = api_req("PUT", f"/attempts/{new_attempt_id}/answers/{qid}", {"selected_option": "A"}, token=s2_tok)
    assert st == 200 and save_body.get("server_now", "").endswith("Z") and save_body.get("ends_at", "").endswith("Z"), save_body
    print("  OK Bug 2b: attempt GET and answer PUT return server_now & ends_at")

    # Bug 1: expired IN_PROGRESS attempt -> 409
    past_end = (now_ist - timedelta(minutes=5))
    past_start = (now_ist - timedelta(minutes=45))
    if past_end.date() == past_start.date() and past_end > past_start:
        with engine.begin() as c:
            c.execute(text(
                "INSERT INTO exams (exam_name, subject, exam_date, start_time, end_time, mode) "
                "VALUES ('ZZ TZ Check Past', 'CS', :d, :s, :e, 'ONLINE')"
            ), {"d": past_end.date().isoformat(), "s": past_start.strftime("%H:%M:%S"), "e": past_end.strftime("%H:%M:%S")})
            past_exam_id = c.execute(text("SELECT LAST_INSERT_ID()")).scalar()
            c.execute(text("INSERT INTO exam_registrations (exam_id, student_id) VALUES (:e, :s)"),
                      {"e": past_exam_id, "s": data["student_ids"][1]})
            c.execute(text("INSERT INTO exam_attempts (exam_id, student_id, started_at, status) VALUES (:e, :s, NOW(), 'IN_PROGRESS')"),
                      {"e": past_exam_id, "s": data["student_ids"][1]})
        st, body = api_req("GET", f"/questions/student/exam/{past_exam_id}", token=s2_tok)
        assert st == 409, f"Bug 1 failed: expired exam gave {st}: {body}"
        print("  OK Bug 1d: expired IN_PROGRESS attempt denied questions (409)")

    # Bug 6 backend prep: add second offline exam + register students
    with engine.begin() as c:
        tomorrow = (datetime.now(IST).date() + timedelta(days=2)).isoformat()
        c.execute(text(
            "INSERT INTO exams (exam_name, subject, exam_date, start_time, end_time, mode) "
            "VALUES ('ZZ Offline Second Hall Exam', 'Physics', :d, '14:00:00', '16:00:00', 'OFFLINE')"
        ), {"d": tomorrow})
        second_offline_id = c.execute(text("SELECT LAST_INSERT_ID()")).scalar()
        c.execute(text(
            "INSERT INTO exam_registrations (exam_id, student_id) VALUES (:e, :s1), (:e, :s2)"
        ), {"e": second_offline_id, "s1": data["student_ids"][0], "s2": data["student_ids"][1]})
    data["second_offline_id"] = second_offline_id
    data["open_exam_id"] = open_exam_id
    assert admin_tok


def test_ui_flows_and_bugs(data):
    print("[2/3] Testing Playwright UI flows + Bug 5, Bug 6, Bug 7...")
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, headless=True, args=["--no-sandbox"])
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        page = ctx.new_page()

        # Bug 7: Sign-in heading must NOT have a focus outline on initial mount
        page.goto(WEB + "/", wait_until="networkidle")
        page.wait_for_selector("h1", timeout=5000)
        page.wait_for_timeout(200)
        h1_style = page.evaluate("""() => {
            const h1 = document.querySelector('h1');
            const cs = getComputedStyle(h1);
            return {
                text: h1.textContent,
                activeTag: document.activeElement?.tagName,
                outlineStyle: cs.outlineStyle,
                outlineWidth: cs.outlineWidth,
                boxShadow: cs.boxShadow,
            };
        }""")
        assert h1_style["text"] == "Sign in", h1_style
        assert h1_style["activeTag"] != "H1", f"Bug 7 failed: H1 auto-focused on mount: {h1_style}"
        assert h1_style["outlineStyle"] == "none" or h1_style["outlineWidth"] == "0px", f"Bug 7 failed: {h1_style}"
        print("  OK Bug 7: Sign in heading has no focus box on load")

        # Password reset flow navigation (UI steps)
        page.get_by_role("button", name="Reset it by email").click()
        page.wait_for_selector("#reset-email")
        page.get_by_role("button", name="Back to sign in").click()
        page.wait_for_selector("#username")
        print("  OK flow: Password reset step UI")

        # Login as admin
        console_errs = []
        page.on("console", lambda m: console_errs.append(m.text) if m.type == "error" else None)
        login_ui(page, data["admin"], fx.PASSWORDS["zz_admin"])
        try:
            page.wait_for_selector("h1:has-text('Dashboard')", timeout=10000)
        except Exception:
            print("  DEBUG login url:", page.url, "body:", page.inner_text("body")[:400], "console:", console_errs)
            raise

        # Walk every admin page & verify real content renders
        admin_screens = [
            "Students", "Add Student", "Exams", "Rooms", "Registrations",
            "Seating Assignments", "QR Codes", "QR Verification", "Attendance",
            "Online Examination", "Online Results", "Performance Analytics", "Admin Management",
        ]
        for label in admin_screens:
            page.locator(".sidebar-nav").get_by_role("button", name=label, exact=True).click()
            page.wait_for_timeout(250)
            assert page.locator("header.page-header h1").inner_text().strip() == label
        print("  OK flows: All 13 admin screens reachable & rendered")

        # Bug 5: Refresh and browser Back keep current page
        page.locator(".sidebar-nav").get_by_role("button", name="Rooms", exact=True).click()
        page.wait_for_timeout(200)
        assert page.url.endswith("/rooms"), page.url
        page.locator(".sidebar-nav").get_by_role("button", name="Students", exact=True).click()
        page.wait_for_timeout(200)
        assert page.url.endswith("/students"), page.url
        page.reload(wait_until="networkidle")
        page.wait_for_selector("header.page-header h1:has-text('Students')")
        page.go_back()
        page.wait_for_timeout(250)
        assert page.url.endswith("/rooms"), page.url
        assert page.locator("header.page-header h1").inner_text().strip() == "Rooms"
        print("  OK Bug 5: Refresh and browser Back preserve current page")

        # Bug 6: Seating works for the SECOND offline exam, not only the first
        page.locator(".sidebar-nav").get_by_role("button", name="Seating Assignments", exact=True).click()
        page.wait_for_selector("#seating-exam-select")
        second_id = str(data["second_offline_id"])
        page.select_option("#seating-exam-select", second_id)
        page.wait_for_timeout(300)
        page.get_by_role("button", name="Generate Seating").click()
        page.wait_for_timeout(900)
        with engine.connect() as c:
            count_second = c.execute(
                text("SELECT COUNT(*) FROM seating_assignments WHERE exam_id = :e"),
                {"e": data["second_offline_id"]},
            ).scalar()
        assert count_second == 2, f"Bug 6 failed: expected 2 seating rows for second offline exam, got {count_second}"
        print("  OK Bug 6: Seating generated specifically for second offline exam")

        # Student flows: login, My Examinations, My Results, My Profile
        ctx2 = browser.new_context(viewport={"width": 1440, "height": 900})
        sp = ctx2.new_page()
        login_ui(sp, data["student"], fx.PASSWORDS["zz_student"])
        sp.wait_for_selector("header.page-header h1:has-text('My Examinations')")
        sp.locator(".sidebar-nav").get_by_role("button", name="My Results", exact=True).click()
        sp.wait_for_timeout(250)
        assert sp.url.endswith("/student/results"), sp.url
        sp.reload(wait_until="networkidle")
        sp.wait_for_selector("header.page-header h1:has-text('My Examination Results')")
        sp.locator(".sidebar-nav").get_by_role("button", name="My Profile", exact=True).click()
        sp.wait_for_timeout(250)
        assert sp.url.endswith("/student/profile"), sp.url
        ctx2.close()
        print("  OK flows: Student portal + refresh persistence")

        # Bug 2 & Bug 3: Active exam timer + optimistic save + retry sends failed choice + overlapping saves
        print("[3/3] Testing Bug 2 (timer countdown & auto-submit) and Bug 3 (optimistic + retry + overlapping saves)...")
        ctx3 = browser.new_context(viewport={"width": 1440, "height": 900})
        ep = ctx3.new_page()

        save_calls = []
        fail_first_for_q2 = {"triggered": False}

        now_utc = datetime.now(timezone.utc)
        ends_soon_iso = (now_utc + timedelta(seconds=5)).isoformat().replace("+00:00", "Z")
        now_iso = now_utc.isoformat().replace("+00:00", "Z")

        # Intercept PUT /attempts/*/answers/* to test slow overlapping saves and failed retry payload
        def handle_answer_route(route):
            req = route.request
            if req.method == "PUT":
                payload = json.loads(req.post_data or "{}")
                qid = req.url.split("/")[-1]
                save_calls.append((qid, payload.get("selected_option")))
                if qid.endswith("02") and not fail_first_for_q2["triggered"]:
                    fail_first_for_q2["triggered"] = True
                    route.fulfill(status=500, content_type="application/json", body=json.dumps({"detail": "Simulated transient error"}))
                    return
                # Delay Q1 briefly to prove optimistic UI updates before server reply
                if qid.endswith("01"):
                    time.sleep(0.35)
                route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps({
                        "message": "Answer saved successfully",
                        "attempt_id": 999,
                        "question_id": int(qid),
                        "server_now": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                        "ends_at": ends_soon_iso,
                    }),
                )
                return
            route.continue_()

        ep.route("**/auth/me", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({
            "user_id": 99, "username": "mock_student", "role": "STUDENT", "student_id": 99, "must_change_password": False
        })))
        ep.route("**/registrations/student/me", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({
            "registrations": [{
                "exam_id": 777, "exam_name": "Mock Timer Exam", "mode": "ONLINE",
                "exam_date": now_utc.date().isoformat(), "start_time": "00:00:00", "end_time": "00:01:00"
            }]
        })))
        ep.route("**/attempts/results/student/777", lambda r: r.fulfill(status=404, content_type="application/json", body=json.dumps({
            "detail": "No result yet"
        })))
        ep.route("**/attempts/start", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({
            "attempt_id": 999, "exam_id": 777, "status": "IN_PROGRESS", "server_now": now_iso, "ends_at": ends_soon_iso
        })))
        ep.route("**/attempts/999", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({
            "attempt_id": 999, "exam_id": 777, "status": "IN_PROGRESS", "server_now": now_iso, "ends_at": ends_soon_iso,
            "saved_answers": {"101": "A", "102": "A"}
        })))
        ep.route("**/questions/student/exam/777", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({
            "exam_id": 777, "total_questions": 2,
            "questions": [
                {"question_id": 101, "question_text": "Q1", "option_a": "A1", "option_b": "B1", "option_c": "C1", "option_d": "D1", "marks": 1},
                {"question_id": 102, "question_text": "Q2", "option_a": "A2", "option_b": "B2", "option_c": "C2", "option_d": "D2", "marks": 1},
            ]
        })))
        submitted_flag = {"called": False}
        def handle_submit(r):
            submitted_flag["called"] = True
            r.fulfill(status=200, content_type="application/json", body=json.dumps({
                "message": "Submitted at zero", "score": 2, "total_marks": 2, "percentage": 100, "status": "SUBMITTED"
            }))
        ep.route("**/attempts/999/submit", handle_submit)
        ep.route("**/attempts/999/answers/**", handle_answer_route)

        ep.add_init_script("sessionStorage.setItem('examnova_token', 'mock-token')")
        ep.goto(WEB + "/student/exams", wait_until="networkidle")
        ep.get_by_role("button", name="Start exam").first.click()
        ep.wait_for_selector("button:has-text('Start examination')")
        ep.get_by_role("button", name="Start examination").click()
        ep.wait_for_selector("[role='timer']")

        # Bug 2: Timer must be <= 5 seconds (NOT ~24 hours even though end_time="00:01:00" is in the past!)
        timer_text = ep.locator("[role='timer']").inner_text().strip()
        assert "00:0" in timer_text and "23:" not in timer_text, f"Bug 2 failed: timer showed {timer_text}"
        print(f"  OK Bug 2c: timer uses server_now/ends_at ({timer_text}), never wraps to ~24h")

        # Bug 3: Click B on Q1 (delayed 350ms) -> must be checked IMMEDIATELY before response!
        ep.locator("label.option-card:has-text('B1')").click()
        is_checked_now = ep.locator("input[name='student-question-101'][value='B']").is_checked()
        assert is_checked_now, "Bug 3 failed: chosen option did not render optimistically!"
        print("  OK Bug 3a: optimistic selection renders immediately")

        # Switch immediately to Q2 while Q1 save is in-flight, pick C (fails once), verify Retry sends C (NOT old A!)
        ep.get_by_role("button", name="Next").click()
        assert not ep.locator("input[name='student-question-102'][value='C']").is_disabled(), "Bug 3 failed: Q1 save disabled Q2 radios!"
        ep.locator("label.option-card:has-text('C2')").click()
        ep.wait_for_selector("button:has-text('Retry save')", timeout=3000)
        ep.get_by_role("button", name="Retry save").click()
        ep.wait_for_timeout(450)
        q2_calls = [opt for qid, opt in save_calls if qid == "102"]
        assert q2_calls == ["C", "C"], f"Bug 3 failed: Retry sent wrong answer sequence: {q2_calls}"
        print(f"  OK Bug 3b: overlapping save + Retry re-sent failed choice C (calls={q2_calls})")

        # Wait for timer to hit 0 -> auto-submit must fire
        ep.wait_for_selector("text=Examination result", timeout=9000)
        assert submitted_flag["called"], "Bug 2 failed: auto-submit did not fire at zero!"
        print("  OK Bug 2d: auto-submit fired at zero")

        ctx3.close()
        browser.close()


def main():
    data = fx.setup()
    try:
        test_backend_bugs(data)
        test_ui_flows_and_bugs(data)
        print("ALL PHASE 0 TESTS PASSED")
    finally:
        fx.cleanup()


if __name__ == "__main__":
    main()
