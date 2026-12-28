"""Playwright check for blue Student sign-in, unconditional light theme default,
single-click square QR scanner camera, Face ID enroll/verify pages, and 360px layout.
"""

import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from playwright.sync_api import sync_playwright
from sqlalchemy import text

from auth import password_hash
from database import engine

APP_BASE = "http://127.0.0.1:5173"
OUT_DIR = ROOT / "docs" / "ui" / "updates"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def main():
    tag = datetime.now(timezone.utc).strftime("%H%M%S")
    pw = f"UpdPass!{tag}"
    ph = password_hash.hash(pw)
    cids = {"u": [], "s": []}
    ad_name = f"up_ad_{tag}"
    st_name = f"up_st_{tag}"

    try:
        with engine.begin() as conn:
            sid = conn.execute(
                text("INSERT INTO students (register_number, full_name, email) VALUES (:r, :n, :e)"),
                {"r": f"UP{tag}", "n": "Riya Update", "e": f"up_{tag}@local.test"},
            ).lastrowid
            cids["s"].append(sid)
            ua = conn.execute(
                text("""
                    INSERT INTO users (username, password_hash, role, student_id, full_name, email, must_change_password, token_version)
                    VALUES (:u, :p, 'SUPER_ADMIN', NULL, 'Up Admin', :e, 0, 0)
                """),
                {"u": ad_name, "p": ph, "e": f"{ad_name}@local.test"},
            ).lastrowid
            us = conn.execute(
                text("""
                    INSERT INTO users (username, password_hash, role, student_id, full_name, email, must_change_password, token_version)
                    VALUES (:u, :p, 'STUDENT', :s, 'Riya Update', :e, 0, 0)
                """),
                {"u": st_name, "p": ph, "s": sid, "e": f"{st_name}@local.test"},
            ).lastrowid
            cids["u"].extend([ua, us])

        errors = []
        with sync_playwright() as p:
            browser = p.chromium.launch(
                headless=True,
                args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
            )
            ctx = browser.new_context(
                viewport={"width": 1440, "height": 900},
                color_scheme="dark",
                permissions=["camera"],
            )
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))

            # 1. Default light theme even under OS dark preference + blue Student card
            page.goto(f"{APP_BASE}/login", wait_until="networkidle")
            theme = page.evaluate("() => document.documentElement.getAttribute('data-theme')")
            assert theme == "light", f"Expected light theme default, got {theme}"
            bg = page.locator(".login-portal-card--student").evaluate(
                "el => getComputedStyle(el).backgroundColor"
            )
            border = page.locator(".login-portal-card--student").evaluate(
                "el => getComputedStyle(el).borderColor"
            )
            print("chooser_theme:", theme, "student_card_bg:", bg, "border:", border)
            page.screenshot(path=str(OUT_DIR / "01-chooser-blue-light-1440.png"))

            # 2. Blue Student sign-in button
            page.get_by_role("link", name="Student sign-in").click()
            page.wait_for_url(f"{APP_BASE}/student/login")
            page.screenshot(path=str(OUT_DIR / "02-student-login-blue-1440.png"))

            # 3. Admin Today nav with QR, Face ID, Insights
            page.goto(f"{APP_BASE}/admin/login", wait_until="networkidle")
            page.fill("#username", ad_name)
            page.fill("#password", pw)
            page.get_by_role("button", name="Sign in as administrator").click()
            page.locator("nav.top-pill-nav").wait_for()
            page.wait_for_timeout(700)
            nav_text = page.locator("nav.top-pill-nav").inner_text()
            for g in ("Today", "People", "Exams", "Halls", "QR", "Face ID", "Insights"):
                assert g in nav_text, f"Missing {g} in {nav_text}"
            nav_box = page.locator("header.topbar").bounding_box()
            print("topbar_height:", round(nav_box["height"], 1))
            page.screenshot(path=str(OUT_DIR / "03-admin-today-faceid-nav-1440.png"))

            # 4. QR Scan square live camera (ONE click, no nested Request Camera Permissions button!)
            page.goto(f"{APP_BASE}/qr/scan", wait_until="networkidle")
            page.get_by_role("button", name="Start camera").click()
            page.locator("#examnova-qr-reader video").wait_for(timeout=12000)
            page.wait_for_timeout(400)
            assert page.get_by_text("Request Camera Permissions").count() == 0
            frame_box = page.locator(".qr-camera-frame").bounding_box()
            print("qr_frame:", round(frame_box["width"]), "x", round(frame_box["height"]))
            page.screenshot(path=str(OUT_DIR / "04-qr-scan-square-live-1440.png"))
            page.get_by_role("button", name="Stop camera").click()

            # 5. Face ID Enroll square live camera
            page.goto(f"{APP_BASE}/face-id/enroll", wait_until="networkidle")
            page.get_by_role("button", name="Start camera").click()
            page.get_by_role("button", name="Capture & save Face ID").wait_for(timeout=20000)
            page.wait_for_timeout(500)
            page.screenshot(path=str(OUT_DIR / "05-face-id-enroll-live-1440.png"))
            page.get_by_role("button", name="Stop camera").click()

            # 6. Face ID Verify
            page.goto(f"{APP_BASE}/face-id/verify", wait_until="networkidle")
            page.wait_for_timeout(300)
            page.screenshot(path=str(OUT_DIR / "06-face-id-verify-1440.png"))

            # 7. 360px zero horizontal overflow
            page.set_viewport_size({"width": 360, "height": 780})
            for r in ("/", "/qr/scan", "/face-id/enroll", "/face-id/verify"):
                page.goto(f"{APP_BASE}{r}", wait_until="networkidle")
                page.wait_for_timeout(200)
                d = page.evaluate("() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })")
                assert d["sw"] <= d["iw"] + 1, f"Overflow on {r}: {d}"

            # 8. Student blocked from /face-id/enroll
            page.set_viewport_size({"width": 1440, "height": 900})
            page.evaluate("() => sessionStorage.clear()")
            page.goto(f"{APP_BASE}/student/login", wait_until="networkidle")
            page.fill("#username", st_name)
            page.fill("#password", pw)
            page.get_by_role("button", name="Sign in as student").click()
            page.wait_for_url(f"{APP_BASE}/student")
            page.goto(f"{APP_BASE}/face-id/enroll", wait_until="networkidle")
            page.get_by_role("heading", name="Permission denied").wait_for()

            browser.close()
        assert not errors, errors
        print("ALL Playwright update checks PASSED.")
    finally:
        with engine.begin() as conn:
            if cids["u"]:
                conn.execute(text("DELETE FROM users WHERE user_id IN (" + ",".join(str(i) for i in cids["u"]) + ")"))
            if cids["s"]:
                conn.execute(text("DELETE FROM students WHERE student_id IN (" + ",".join(str(i) for i in cids["s"]) + ")"))


if __name__ == "__main__":
    main()
