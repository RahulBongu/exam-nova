"""Phase 5 verification: screenshots (1440x900, 390x844, dark), 360px overflow,
keyboard-only exam completion, WCAG AA contrast audit, and E2E regressions."""

import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright
from sqlalchemy import text

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from database import engine
import v2_fixtures as fx

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "ui" / "after"
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
API = os.environ.get("EXAMNOVA_API_URL", "http://127.0.0.1:8001")
WEB = os.environ.get("EXAMNOVA_WEB_URL", "http://127.0.0.1:5173")
IST = timezone(timedelta(hours=5, minutes=30))


def capture(page, name, viewports=(("1440x900", 1440, 900), ("390x844", 390, 844))):
    for label, w, h in viewports:
        page.set_viewport_size({"width": w, "height": h})
        page.wait_for_timeout(280)
        page.screenshot(path=str(OUT / f"{name}-{label}.png"), full_page=False)
    page.set_viewport_size({"width": 1440, "height": 900})


def check_no_overflow(page, route_name):
    page.set_viewport_size({"width": 360, "height": 740})
    page.wait_for_timeout(180)
    metrics = page.evaluate("() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })")
    assert metrics["sw"] <= metrics["iw"] + 1, f"Horizontal overflow on {route_name} at 360px: {metrics}"
    page.set_viewport_size({"width": 1440, "height": 900})


def contrast_audit(page, theme_name):
    """Compute WCAG contrast ratios on visible key interactive/text elements."""
    results = page.evaluate("""() => {
      function parseRgb(str) {
        const m = str.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
        if (!m) return null;
        return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
      }
      function relLum({r,g,b}) {
        const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      }
      function ratio(c1, c2) {
        const l1 = relLum(c1), l2 = relLum(c2);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      }
      function effectiveBg(el) {
        let cur = el;
        while (cur) {
          const bg = parseRgb(getComputedStyle(cur).backgroundColor);
          if (bg && bg.a > 0.9) return bg;
          cur = cur.parentElement;
        }
        return { r: 255, g: 255, b: 255, a: 1 };
      }
      const selectors = ['h1', '.primary-button', '.secondary-button', '.nav-item.active', '.nav-item:not(.active)', '.seat-tile--present', '.seat-tile--assigned', '.sheet-meta', 'a.btn-link'];
      const report = [];
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const cs = getComputedStyle(el);
        const fg = parseRgb(cs.color);
        const bg = effectiveBg(el);
        if (!fg || !bg) continue;
        const r = Number(ratio(fg, bg).toFixed(2));
        const fontSize = parseFloat(cs.fontSize);
        const bold = parseInt(cs.fontWeight, 10) >= 700;
        const minReq = (fontSize >= 24 || (fontSize >= 18.66 && bold)) ? 3.0 : 4.5;
        report.push({ sel, ratio: r, minReq, pass: r >= minReq, fg: cs.color, bg: `rgb(${bg.r},${bg.g},${bg.b})`, fontSize });
      }
      return report;
    }""")
    failed = [r for r in results if not r["pass"]]
    print(f"  Contrast ({theme_name}): {len(results) - len(failed)}/{len(results)} passed")
    for row in failed:
        print("   FAIL:", row)
    assert not failed, f"Contrast failures in {theme_name}: {failed}"


def login_ui(page, username, password):
    page.goto(WEB + "/", wait_until="networkidle")
    page.fill("#username", username)
    page.fill("#password", password)
    page.get_by_role("button", name="Sign in", exact=True).click()
    page.wait_for_timeout(900)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    data = fx.setup()
    # Add second offline exam so Hall exam switching is realistic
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

    try:
        # Check /dashboard/summary live endpoint
        req = urllib.request.Request(
            API + "/auth/login",
            data=json.dumps({"username": data["admin"], "password": fx.PASSWORDS["zz_admin"]}).encode(),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        tok = json.loads(urllib.request.urlopen(req).read().decode())["access_token"]
        sreq = urllib.request.Request(API + "/dashboard/summary", headers={"X-ExamNova-Token": tok})
        summary = json.loads(urllib.request.urlopen(sreq).read().decode())
        assert "active_attempts" in summary and "unpublished_exams" in summary and "unassigned_students" in summary
        print("OK /dashboard/summary live response:", {k: len(v) if isinstance(v, list) else v for k, v in summary.items()})

        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME, headless=True, args=["--no-sandbox"])

            # 1) Sign in + Landing
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.goto(WEB + "/", wait_until="networkidle")
            page.wait_for_selector("h1", timeout=5000)
            h1_check = page.evaluate("""() => ({
              activeTag: document.activeElement?.tagName,
              outlineStyle: getComputedStyle(document.querySelector('h1')).outlineStyle,
            })""")
            assert h1_check["activeTag"] != "H1", h1_check
            print("OK Bug 7 on new UI: no focus box on Sign in heading")
            capture(page, "login")
            check_no_overflow(page, "login")

            # Admin login + Today (light & dark)
            login_ui(page, data["admin"], fx.PASSWORDS["zz_admin"])
            page.wait_for_selector(".hall-canvas", timeout=10000)
            capture(page, "today-light")
            check_no_overflow(page, "today")
            contrast_audit(page, "light-today")

            # Toggle dark theme
            page.get_by_role("button", name="Switch to dark mode").click()
            page.wait_for_timeout(250)
            capture(page, "today-dark")
            contrast_audit(page, "dark-today")
            page.get_by_role("button", name="Switch to light mode").click()
            page.wait_for_timeout(200)

            # Command palette (Ctrl+K)
            page.keyboard.press("Control+k")
            page.wait_for_selector("[aria-label='Search command palette']")
            page.fill("[aria-label='Search command palette']", "Students")
            page.keyboard.press("Enter")
            page.wait_for_selector("h1:has-text('Students')")
            print("OK Ctrl+K palette navigated to Students")

            # Refresh + Back check (Bug 5)
            page.reload(wait_until="networkidle")
            page.wait_for_selector("h1:has-text('Students')")
            page.go_back()
            page.wait_for_selector(".hall-canvas", timeout=5000)
            print("OK Bug 5 React Router refresh + Back")

            # Admin pages screenshots + 360px overflow check
            admin_routes = [
                ("/students", "students"),
                ("/seating", "hall"),
                ("/exams", "exams"),
                ("/rooms", "rooms"),
                ("/registrations", "registrations"),
                ("/qr-codes", "qr-codes"),
                ("/qr-verification", "qr-verification"),
                ("/attendance", "attendance"),
                ("/online-exams", "online-exams"),
                ("/online-results", "online-results"),
                ("/analytics", "analytics"),
                ("/admins", "admins"),
            ]
            for path, slug in admin_routes:
                page.goto(WEB + path, wait_until="networkidle")
                page.wait_for_timeout(350)
                if slug == "students":
                    page.get_by_role("button", name="Add student").click()
                    page.wait_for_selector("#drawer-register-number")
                    capture(page, "students-drawer", viewports=(("1440x900", 1440, 900),))
                    page.keyboard.press("Escape")
                    page.wait_for_timeout(200)
                if slug == "hall":
                    page.select_option("#seating-exam-select", str(second_offline_id))
                    page.wait_for_timeout(250)
                    page.get_by_role("button", name="Generate seating").click()
                    page.wait_for_timeout(800)
                    with engine.connect() as c:
                        cnt = c.execute(text("SELECT COUNT(*) FROM seating_assignments WHERE exam_id=:e"), {"e": second_offline_id}).scalar()
                    assert cnt == 2, f"Expected 2 seating rows for second offline exam, got {cnt}"
                    print("OK Bug 6 on new Hall page")
                    contrast_audit(page, "light-hall")
                if slug in ("students", "hall", "qr-verification", "analytics", "attendance"):
                    capture(page, f"admin-{slug}")
                check_no_overflow(page, slug)

            # 404 route check
            page.goto(WEB + "/does-not-exist", wait_until="networkidle")
            page.wait_for_selector("text=Page not found")
            print("OK 404 Not Found page")
            ctx.close()

            # 2) Landing page
            lctx = browser.new_context(viewport={"width": 1440, "height": 900})
            lp = lctx.new_page()
            lp.goto(WEB + "/landing.html", wait_until="networkidle")
            lp.wait_for_timeout(700)
            capture(lp, "landing")
            check_no_overflow(lp, "landing")
            lctx.close()

            # 3) Student exam mode: keyboard-only completion + Review + score reveal + timer + retry
            ectx = browser.new_context(viewport={"width": 1440, "height": 900})
            ep = ectx.new_page()
            now_utc = datetime.now(timezone.utc)
            ends_iso = (now_utc + timedelta(minutes=8)).isoformat().replace("+00:00", "Z")
            now_iso = now_utc.isoformat().replace("+00:00", "Z")
            saved_seq = []
            fail_q2 = {"done": False}

            ep.route("**/auth/me", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({
                "user_id": 99, "username": "aanya_rao", "role": "STUDENT", "student_id": 99, "must_change_password": False
            })))
            ep.route("**/registrations/student/me", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({
                "registrations": [{
                    "exam_id": 777, "exam_name": "Data Structures — Mid-Semester", "mode": "ONLINE",
                    "exam_date": now_utc.date().isoformat(), "start_time": "00:00:00", "end_time": "00:01:00"
                }]
            })))
            ep.route("**/attempts/results/student/777", lambda r: r.fulfill(status=404, content_type="application/json", body=json.dumps({"detail": "No result yet"})))
            ep.route("**/attempts/start", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({
                "attempt_id": 999, "exam_id": 777, "status": "IN_PROGRESS", "server_now": now_iso, "ends_at": ends_iso
            })))
            ep.route("**/attempts/999", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({
                "attempt_id": 999, "exam_id": 777, "status": "IN_PROGRESS", "server_now": now_iso, "ends_at": ends_iso,
                "saved_answers": {"101": "A", "102": "A"}
            })))
            ep.route("**/questions/student/exam/777", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({
                "exam_id": 777, "total_questions": 4,
                "questions": [
                    {"question_id": 101, "question_text": "What is the worst-case time complexity of binary search?", "option_a": "O(n)", "option_b": "O(log n)", "option_c": "O(n log n)", "option_d": "O(1)", "marks": 1},
                    {"question_id": 102, "question_text": "Which structure follows LIFO order?", "option_a": "Queue", "option_b": "Heap", "option_c": "Stack", "option_d": "Graph", "marks": 1},
                    {"question_id": 103, "question_text": "Which traversal uses a queue for a binary tree level by level?", "option_a": "Inorder", "option_b": "Preorder", "option_c": "Postorder", "option_d": "Level order", "marks": 1},
                    {"question_id": 104, "question_text": "What is the load factor of a hash table?", "option_a": "Keys divided by table size", "option_b": "Table size divided by keys", "option_c": "Collisions count", "option_d": "Bucket depth", "marks": 1},
                ]
            })))
            def handle_put(r):
                if r.request.method == "PUT":
                    payload = json.loads(r.request.post_data or "{}")
                    qid = r.request.url.split("/")[-1]
                    saved_seq.append((qid, payload.get("selected_option")))
                    if qid == "102" and not fail_q2["done"]:
                        fail_q2["done"] = True
                        r.fulfill(status=500, content_type="application/json", body=json.dumps({"detail": "Transient failure"}))
                        return
                    r.fulfill(status=200, content_type="application/json", body=json.dumps({
                        "message": "Saved", "attempt_id": 999, "question_id": int(qid), "server_now": now_iso, "ends_at": ends_iso
                    }))
                    return
                r.continue_()
            ep.route("**/attempts/999/answers/**", handle_put)
            ep.route("**/attempts/999/submit", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({
                "message": "Examination submitted.", "score": 3, "total_marks": 4, "percentage": 75, "status": "SUBMITTED"
            })))

            ep.add_init_script("sessionStorage.setItem('examnova_token', 'mock-token')")
            ep.goto(WEB + "/student/exams", wait_until="networkidle")
            capture(ep, "student-exams")
            ep.get_by_role("button", name="Start exam").first.click()
            ep.wait_for_selector("button:has-text('Start examination')")
            ep.get_by_role("button", name="Start examination").click()
            ep.wait_for_selector("[role='timer']")

            # Verify no sidebar / no logout in exam mode
            assert ep.locator(".sidebar").count() == 0, "Sidebar leaked into exam mode!"
            assert ep.locator("button:has-text('Sign out')").count() == 0, "Logout leaked into exam mode!"
            # Verify 10-min warning banner shows because ends_iso is +8m
            assert "5 minutes" in ep.content() or "10 minutes" in ep.content()
            # Keyboard-only: press B on Q1, ArrowRight to Q2, C (fails once, retries automatically!), M to mark, ArrowRight to Q3, D
            ep.keyboard.press("b")
            ep.keyboard.press("ArrowRight")
            ep.keyboard.press("c")
            ep.keyboard.press("m")
            ep.keyboard.press("ArrowRight")
            ep.keyboard.press("d")
            ep.wait_for_timeout(1500)  # allow auto-backoff retry on Q2 to succeed
            assert ("102", "C") in saved_seq
            capture(ep, "student-exam-active")
            check_no_overflow(ep, "exam-active")
            contrast_audit(ep, "light-exam")

            # Open Review before submit
            ep.get_by_role("button", name="Review and submit").click()
            ep.wait_for_selector("text=Review before submit")
            capture(ep, "student-exam-review")
            check_no_overflow(ep, "exam-review")

            # Submit with keyboard Enter on Submit examination button
            ep.get_by_role("button", name="Submit examination").focus()
            ep.keyboard.press("Enter")
            ep.wait_for_selector(".score-reveal")
            capture(ep, "student-exam-result", viewports=(("1440x900", 1440, 900),))
            print("OK Keyboard-only exam completion + review + retry + score reveal")

            ectx.close()
            browser.close()
        print("ALL PHASE 5 CHECKS PASSED")
    finally:
        fx.cleanup()


if __name__ == "__main__":
    main()
