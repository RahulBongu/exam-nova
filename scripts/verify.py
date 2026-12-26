"""Single verification runner for Smart ExamGuard.

Runs:
  1. Static secret / prohibited-pattern sanity check
  2. pytest automated test suite (unit, integration, RBAC matrix, Socket.IO, CV rules, PDF, QR, collusion)
  3. Playwright end-to-end browser journey (when Chromium is installed)

Returns non-zero exit code if any required check fails. Never swallows errors.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


def secret_scan() -> tuple[bool, list[str]]:
    findings: list[str] = []
    patterns = [
        re.compile(r"BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY"),
        re.compile(r"sk-[A-Za-z0-9]{24,}"),
        re.compile(r"AKIA[0-9A-Z]{16}"),
    ]
    for path in BASE_DIR.rglob("*"):
        if not path.is_file():
            continue
        rel = path.relative_to(BASE_DIR).as_posix()
        if any(rel.startswith(prefix) for prefix in (".venv/", ".git/", "instance/", "__pycache__/", "app/static/vendor/", "app/static/models/")):
            continue
        if path.suffix.lower() not in {".py", ".html", ".js", ".css", ".md", ".txt", ".example"}:
            continue
        if path.name == "verify.py":
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        for pat in patterns:
            if pat.search(text):
                findings.append(f"{rel}: matched {pat.pattern}")
    return (len(findings) == 0), findings


def main() -> int:
    py = sys.executable
    env = os.environ.copy()
    env["EXAMGUARD_ENV"] = "testing"

    print("== [1/3] Static secret scan ==")
    ok, findings = secret_scan()
    if not ok:
        print("FAIL secret scan:")
        for f in findings:
            print(" ", f)
        return 1
    print("PASS: no embedded private keys or cloud API keys detected.")

    print("\n== [2/3] pytest suite ==")
    r_pytest = subprocess.run([py, "-m", "pytest", "-v", "tests", "--ignore=tests/test_e2e_playwright.py"], cwd=str(BASE_DIR), env=env)
    if r_pytest.returncode != 0:
        print(f"FAIL: pytest exited with code {r_pytest.returncode}")
        return r_pytest.returncode

    print("\n== [3/3] Playwright E2E journey ==")
    e2e_path = BASE_DIR / "tests" / "test_e2e_playwright.py"
    if e2e_path.is_file():
        r_e2e = subprocess.run([py, "-m", "pytest", "-v", str(e2e_path)], cwd=str(BASE_DIR), env=env)
        if r_e2e.returncode != 0:
            print(f"FAIL: Playwright E2E exited with code {r_e2e.returncode}")
            return r_e2e.returncode
    else:
        print("SKIP: Playwright E2E test file not present.")

    print("\nALL VERIFICATION CHECKS PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
