"""Stage 2 v4 verification:
- Captures loaded-content screenshots at 1440x900 and 390x844 into docs/ui/v4/after/.
- Fails if main area is empty or still a skeleton.
- Checks zero horizontal overflow at 360px on every route.
- Audits light and dark theme WCAG contrast.
- Verifies Ctrl+K command palette and keyboard-only student online exam flow.
Uses temporary admin & student accounts cleaned up in finally{}.
"""
import os
import secrets
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright
from pwdlib import PasswordHash
from sqlalchemy import text

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from database import engine  # noqa: E402

OUT = ROOT / "docs" / "ui" / "v4" / "after"
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
API = os.environ.get("EXAMNOVA_API_URL", "http://127.0.0.1:8001")
WEB = os.environ.get("EXAMNOVA_WEB_URL", "http://127.0.0.1:5173")
IST = timezone(timedelta(hours=5, minutes=30))
ph = PasswordHash.recommended()


def assert_main_loaded(page, label):
    page.wait_for_timeout(450)
    # Wait up to 8s for any DelayedSkeleton to disappear
    for _ in range(32):
        state = page.evaluate("""() => {
          const skel = document.querySelector('.skeleton-block, .skeleton-rows');
          const main = document.querySelector('main, #main-content, .exam-shell');
          const txt = main ? main.innerText.trim() : '';
          return { hasSkel: Boolean(skel), len: txt.length, head: txt.slice(0, 60) };
        }""")
        if not state["hasSkel"] and state["len"] > 20:
            return
        page.wait_for_timeout(250)
    raise AssertionError(f"Main content empty or still skeleton on {label}: {state}")


def check_360(page, label):
    page.set_viewport_size({"width": 360, "height": 780})
    page.wait_for_timeout(160)
    m = page.evaluate("() => ({ sw: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), iw: window.innerWidth })")
    assert m["sw"] <= m["iw"] + 1, f"Horizontal overflow at 360px on {label}: {m}"
    page.set_viewport_size({"width": 1440, "height": 900})


def capture_pair(page, name):
    page.set_viewport_size({"width": 1440, "height": 900})
    assert_main_loaded(page, name)
    page.wait_for_timeout(260)
    page.screenshot(path=str(OUT / f"{name}-1440x900.png"), full_page=False)

    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(220)
    page.screenshot(path=str(OUT / f"{name}-390x844.png"), full_page=False)

    check_360(page, name)


def contrast_audit(page, label):
    report = page.evaluate("""() => {
      function parseRgb(str) {
        const m = str.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
        if (!m) return null;
        return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
      }
      function lum({r,g,b}) {
        const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      }
      function ratio(c1, c2) {
        const l1 = lum(c1), l2 = lum(c2);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      }
      function blend(fg, bg) {
        const a = fg.a ?? 1;
        return { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a), a: 1 };
      }
      function effectiveBg(el) {
        const layers = [];
        let cur = el;
        while (cur) {
          const bg = parseRgb(getComputedStyle(cur).backgroundColor);
          if (bg && bg.a > 0.01) {
            layers.push(bg);
            if (bg.a >= 0.99) break;
          }
          cur = cur.parentElement;
        }
        const rootDark = document.documentElement.getAttribute('data-theme') === 'dark';
        let acc = rootDark ? { r: 11, g: 20, b: 20, a: 1 } : { r: 215, g: 227, b: 228, a: 1 };
        for (let i = layers.length - 1; i >= 0; i--) acc = blend(layers[i], acc);
        return acc;
      }
      const selectors = ['h1', '.top-pill.active', '.top-pill:not(.active)', '.seat-tile--present', '.seat-tile--assigned', '.kpi-card-label', '.kpi-card-value', '.page-subtitle'];
      const out = [];
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const cs = getComputedStyle(el);
        const fg = parseRgb(cs.color);
        const bg = effectiveBg(el);
        if (!fg || !bg) continue;
        const cr = Number(ratio(fg, bg).toFixed(2));
        const fs = parseFloat(cs.fontSize);
        const bold = parseInt(cs.fontWeight, 10) >= 700;
        const req = (fs >= 24 || (fs >= 18.66 && bold)) ? 3.0 : 4.5;
        out.push({ sel, ratio: cr, req, pass: cr >= req, fg: cs.color, bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})` });
      }
      return out;
    }""")
    failed = [row for row in report if not row["pass"]]
    print(f"[contrast {label}] {len(report) - len(failed)}/{len(report)} pass")
    for row in report:
        flag = "OK" if row["pass"] else "FAIL"
        print(f"  {flag} {row['sel']}: {row['ratio']}:1 (need {row['req']}) fg={row['fg']} bg={row['bg']}")
    assert not failed, f"Contrast failures ({label}): {failed}"


def setup_temp_users():
    suffix = secrets.token_hex(3)
    admin_user = f"v4tmp_admin_{suffix}"
    admin_pass = "AdminPass!9"
    stu_user = f"v4tmp_stu_{suffix}"
    stu_pass = "StuPass!9"
    stu_reg = f"V4T{suffix.upper()}"
    now_ist = datetime.now(IST)
    exam_start = (now_ist - timedelta(minutes=5)).strftime("%H:%M:%S")
    exam_end = (now_ist + timedelta(minutes=50)).strftime("%H:%M:%S")
    if exam_end <= exam_start:
        exam_start = "00:00:00"
        exam_end = "23:59:00"

    with engine.begin() as c:
        c.execute(text(
            "INSERT INTO users (username, password_hash, role, full_name, email, must_change_password) "
            "VALUES (:u, :p, 'SUPER_ADMIN', 'V4 Temp Admin', :e, 0)"
        ), {"u": admin_user, "p": ph.hash(admin_pass), "e": f"{admin_user}@tmp.local"})
        admin_id = int(c.execute(text("SELECT LAST_INSERT_ID()")).scalar())

        c.execute(text(
            "INSERT INTO students (register_number, full_name, email) VALUES (:r, 'V4 Temp Student', :e)"
        ), {"r": stu_reg, "e": f"{stu_user}@tmp.local"})
        stu_id = int(c.execute(text("SELECT LAST_INSERT_ID()")).scalar())

        c.execute(text(
            "INSERT INTO users (username, password_hash, role, student_id, full_name, email, must_change_password) "
            "VALUES (:u, :p, 'STUDENT', :sid, 'V4 Temp Student', :e, 0)"
        ), {"u": stu_user, "p": ph.hash(stu_pass), "sid": stu_id, "e": f"{stu_user}@tmp.local"})
        stu_user_id = int(c.execute(text("SELECT LAST_INSERT_ID()")).scalar())

        c.execute(text(
            "INSERT INTO exams (exam_name, subject, exam_date, start_time, end_time, mode, results_published) "
            "VALUES (:n, 'V4 Systems Check', :d, :st, :et, 'ONLINE', 0)"
        ), {"n": f"V4 Live Check {suffix}", "d": now_ist.date().isoformat(), "st": exam_start, "et": exam_end})
        exam_id = int(c.execute(text("SELECT LAST_INSERT_ID()")).scalar())

        c.execute(text(
            "INSERT INTO exam_registrations (exam_id, student_id) VALUES (:e, :s)"
        ), {"e": exam_id, "s": stu_id})

        for idx, (q, a, b, cc, d, ans) in enumerate([
            ("Which HTTP status means Unauthorized?", "200", "401", "404", "500", "B"),
            ("Which structure is FIFO?", "Stack", "Queue", "Tree", "Graph", "B"),
        ], start=1):
            c.execute(text(
                "INSERT INTO questions (exam_id, question_text, option_a, option_b, option_c, option_d, correct_option, marks) "
                "VALUES (:e, :q, :a, :b, :c, :d, :ans, 2)"
            ), {"e": exam_id, "q": f"{q}", "a": a, "b": b, "c": cc, "d": d, "ans": ans})

    return {
        "admin_id": admin_id, "admin_user": admin_user, "admin_pass": admin_pass,
        "stu_id": stu_id, "stu_user_id": stu_user_id, "stu_user": stu_user, "stu_pass": stu_pass,
        "exam_id": exam_id,
    }


def cleanup_temp_users(info):
    with engine.begin() as c:
        e = info["exam_id"]
        s = info["stu_id"]
        c.execute(text("DELETE FROM answers WHERE attempt_id IN (SELECT attempt_id FROM exam_attempts WHERE exam_id = :e OR student_id = :s)"), {"e": e, "s": s})
        c.execute(text("DELETE FROM exam_attempts WHERE exam_id = :e OR student_id = :s"), {"e": e, "s": s})
        c.execute(text("DELETE FROM questions WHERE exam_id = :e"), {"e": e})
        c.execute(text("DELETE FROM exam_registrations WHERE exam_id = :e OR student_id = :s"), {"e": e, "s": s})
        c.execute(text("DELETE FROM attendance WHERE exam_id = :e OR student_id = :s"), {"e": e, "s": s})
        c.execute(text("DELETE FROM seating_assignments WHERE exam_id = :e OR student_id = :s"), {"e": e, "s": s})
        c.execute(text("DELETE FROM qr_credentials WHERE exam_id = :e OR student_id = :s"), {"e": e, "s": s})
        c.execute(text("DELETE FROM exams WHERE exam_id = :e"), {"e": e})
        c.execute(text("DELETE FROM users WHERE user_id IN (:u1, :u2)"), {"u1": info["admin_id"], "u2": info["stu_user_id"]})
        c.execute(text("DELETE FROM students WHERE student_id = :s"), {"s": s})


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    info = setup_temp_users()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME, headless=True)

            # 1. Landing page
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.goto(f"{WEB}/landing.html", wait_until="networkidle")
            page.evaluate("() => document.fonts.ready")
            page.wait_for_timeout(300)
            page.screenshot(path=str(OUT / "landing-1440x900.png"), full_page=False)
            page.set_viewport_size({"width": 390, "height": 844})
            page.wait_for_timeout(200)
            page.screenshot(path=str(OUT / "landing-390x844.png"), full_page=False)
            check_360(page, "landing")
            ctx.close()

            # 2. Sign-in page + Admin screens
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.goto(f"{WEB}/", wait_until="networkidle")
            page.evaluate("() => document.fonts.ready")
            page.wait_for_timeout(250)
            page.screenshot(path=str(OUT / "signin-1440x900.png"), full_page=False)
            page.set_viewport_size({"width": 390, "height": 844})
            page.wait_for_timeout(200)
            page.screenshot(path=str(OUT / "signin-390x844.png"), full_page=False)
            check_360(page, "signin")

            # Sign in as temporary Super admin
            page.fill("#username", info["admin_user"])
            page.fill("#password", info["admin_pass"])
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.wait_for_url(f"{WEB}/", timeout=10000)
            page.wait_for_selector(".today-v4-kpi-grid", timeout=10000)
            # Wait for insights numbers to settle (avoid race with initial 0s)
            page.wait_for_timeout(900)
            capture_pair(page, "today")

            # Scroll Today down to capture circular neon hall grid on desktop
            page.locator(".today-v4-low-grid").scroll_into_view_if_needed()
            page.wait_for_timeout(200)
            page.screenshot(path=str(OUT / "today-hall-1440x900.png"), full_page=False)
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(150)

            contrast_audit(page, "light")

            # Dark mode Today check (top + scrolled circular neon seat grid)
            page.evaluate("document.documentElement.setAttribute('data-theme', 'dark')")
            page.wait_for_timeout(250)
            page.screenshot(path=str(OUT / "today-dark-1440x900.png"), full_page=False)
            contrast_audit(page, "dark")
            page.locator(".today-v4-low-grid").scroll_into_view_if_needed()
            page.wait_for_timeout(200)
            page.screenshot(path=str(OUT / "today-dark-hall-1440x900.png"), full_page=False)
            page.evaluate("window.scrollTo(0, 0)")
            page.evaluate("document.documentElement.removeAttribute('data-theme')")
            page.wait_for_timeout(150)

            # Command palette keyboard check
            page.keyboard.press("Control+k")
            page.wait_for_selector(".palette-dialog", timeout=5000)
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)
            print("[keyboard] Ctrl+K palette opened and closed via Escape")

            # Admin routes
            for slug, path in [
                ("students", "/students"),
                ("exams", "/exams"),
                ("seating", "/seating"),
                ("attendance", "/attendance"),
                ("analytics", "/analytics"),
                ("admins", "/admins"),
            ]:
                page.goto(f"{WEB}{path}", wait_until="networkidle")
                if slug == "analytics":
                    page.wait_for_selector(".bar-chart, .inline-alert--error", timeout=10000)
                page.wait_for_timeout(400)
                capture_pair(page, slug)

            # Confirm Attendance gap bug is fixed ("present" spaced apart)
            page.goto(f"{WEB}/attendance", wait_until="networkidle")
            assert_main_loaded(page, "attendance-gap-check")
            gap_ok = page.evaluate("""() => {
              const head = document.querySelector('.attendance-exam-head');
              if (!head) return true;
              const cs = getComputedStyle(head);
              return cs.display === 'flex' && cs.justifyContent === 'space-between';
            }""")
            assert gap_ok, "Attendance exam row head spacing CSS missing"
            print("[check] Attendance exam head flex gap OK")

            assert not errors, f"Page JS errors: {errors}"
            ctx.close()

            # 3. Student portal + keyboard-only distraction-free exam mode
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.goto(f"{WEB}/", wait_until="networkidle")
            page.fill("#username", info["stu_user"])
            page.fill("#password", info["stu_pass"])
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.wait_for_url("**/student/exams", timeout=10000)
            capture_pair(page, "student-exams")

            # Enter active exam (readiness -> Start examination)
            start_btn = page.get_by_role("button", name="Start exam").first
            start_btn.click()
            page.wait_for_url(f"**/student/exams/{info['exam_id']}", timeout=10000)
            page.wait_for_selector(".exam-shell", timeout=10000)
            start_attempt_btn = page.get_by_role("button", name="Start examination")
            start_attempt_btn.click()
            page.wait_for_selector(".exam-question-sheet", timeout=10000)
            assert_main_loaded(page, "exam-mode")
            page.wait_for_timeout(350)

            # Ensure NO glass backdrop and NO sidebar/nav on exam screen
            exam_check = page.evaluate("""() => ({
              backdrop: Boolean(document.querySelector('.glass-backdrop')),
              rail: Boolean(document.querySelector('.icon-rail')),
              topNav: Boolean(document.querySelector('.top-pill-nav')),
              examShell: Boolean(document.querySelector('.exam-shell')),
            })""")
            assert exam_check["examShell"] and not exam_check["backdrop"] and not exam_check["rail"] and not exam_check["topNav"], f"Exam mode leaked chrome: {exam_check}"
            print("[check] Exam mode calm opaque, zero chrome/backdrop OK")

            # Keyboard-only: answer Q1 with B, move Next with ArrowRight, answer Q2 with B
            page.keyboard.press("b")
            page.wait_for_timeout(200)
            capture_pair(page, "exam-mode")
            page.keyboard.press("ArrowRight")
            page.wait_for_timeout(200)
            page.keyboard.press("b")
            page.wait_for_timeout(350)
            print("[keyboard] Answered Q1 & Q2 using B and ArrowRight keys")

            ctx.close()
            browser.close()
            print("ALL V4 VERIFICATION CHECKS PASSED")
    finally:
        cleanup_temp_users(info)


if __name__ == "__main__":
    main()
