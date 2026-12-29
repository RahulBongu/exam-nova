"""Capture ExamNova UI screenshots at desktop and mobile for before/after review."""

import argparse
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import v2_fixtures as fx

ROOT = Path(__file__).resolve().parent.parent
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
BASE = os.environ.get("EXAMNOVA_URL", "http://127.0.0.1:5173")
VIEWPORTS = {"1440x900": {"width": 1440, "height": 900}, "390x844": {"width": 390, "height": 844}}

ADMIN_SCREENS = [
    "Dashboard", "Students", "Add Student", "Exams", "Rooms", "Registrations",
    "Seating Assignments", "QR Codes", "QR Verification", "Attendance",
    "Online Examination", "Online Results", "Performance Analytics", "Admin Management",
]
STUDENT_SCREENS = ["My Examinations", "My Results", "My Profile"]


def capture(page, out, name):
    for vp_name, vp in VIEWPORTS.items():
        page.set_viewport_size(vp)
        page.wait_for_timeout(250)
        page.screenshot(path=str(out / f"{name}-{vp_name}.png"), full_page=False)
    page.set_viewport_size(VIEWPORTS["1440x900"])


def login(page, username, password):
    page.goto(BASE + "/", wait_until="networkidle")
    page.fill("#username", username)
    page.fill("#password", password)
    page.get_by_role("button", name="Sign in", exact=True).click()
    page.wait_for_timeout(700)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--phase", choices=["before", "after"], required=True)
    args = parser.parse_args()
    out = ROOT / "docs" / "ui" / args.phase
    out.mkdir(parents=True, exist_ok=True)
    data = fx.setup()

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME, headless=True, args=["--no-sandbox"])
            ctx = browser.new_context(viewport=VIEWPORTS["1440x900"])
            page = ctx.new_page()

            # Login + forced password change
            page.goto(BASE + "/", wait_until="networkidle")
            capture(page, out, "login")
            login(page, data["forced"], fx.PASSWORDS["zz_forced"])
            capture(page, out, "forced-password-change")
            page.get_by_role("button", name="Logout").click()
            page.wait_for_timeout(400)

            # Admin screens
            login(page, data["admin"], fx.PASSWORDS["zz_admin"])
            for screen in ADMIN_SCREENS:
                try:
                    page.locator(".sidebar-nav").get_by_role("button", name=screen, exact=True).click(timeout=5000)
                    page.wait_for_timeout(350)
                    capture(page, out, "admin-" + screen.lower().replace(" ", "-"))
                except Exception as exc:
                    print("skip admin", screen, str(exc)[:120])
            ctx.close()

            # Student screens + active exam
            ctx2 = browser.new_context(viewport=VIEWPORTS["1440x900"])
            sp = ctx2.new_page()
            login(sp, data["student"], fx.PASSWORDS["zz_student"])
            for screen in STUDENT_SCREENS:
                try:
                    sp.locator(".sidebar-nav").get_by_role("button", name=screen, exact=True).click(timeout=5000)
                    sp.wait_for_timeout(350)
                    capture(sp, out, "student-" + screen.lower().replace(" ", "-"))
                except Exception as exc:
                    print("skip student", screen, str(exc)[:120])
            try:
                sp.locator(".sidebar-nav").get_by_role("button", name="My Examinations", exact=True).click()
                sp.wait_for_timeout(300)
                sp.get_by_role("button", name="Start exam").first.click()
                sp.wait_for_timeout(500)
                sp.get_by_role("button", name="Start examination").click()
                sp.wait_for_timeout(700)
                capture(sp, out, "student-active-exam")
            except Exception as exc:
                print("skip active exam", str(exc)[:120])
            ctx2.close()

            # Landing
            ctx3 = browser.new_context(viewport=VIEWPORTS["1440x900"])
            lp = ctx3.new_page()
            lp.goto(BASE + "/landing.html", wait_until="networkidle")
            lp.wait_for_timeout(300)
            capture(lp, out, "landing")
            ctx3.close()
            browser.close()
    finally:
        fx.cleanup()

    print(f"captured screenshots in {out}: {len(list(out.glob('*.png')))} files")


if __name__ == "__main__":
    main()
