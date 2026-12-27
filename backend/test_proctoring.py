"""API and authorization tests for browser face-monitoring event logging.

Runs against the local MySQL database using isolated temporary test rows that are
always deleted in a finally block.
"""

import os
import sys
from datetime import date, datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from fastapi.testclient import TestClient
from sqlalchemy import text

from auth import password_hash
from database import engine
from main import app

DB_HOST = os.getenv("DB_HOST", "localhost").strip().lower()
if DB_HOST not in ("localhost", "127.0.0.1", "::1"):
    raise RuntimeError(f"Refusing to run test_proctoring.py on non-local DB host: {DB_HOST}")


def main():
    client = TestClient(app)
    tag = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    pw = f"ProcPass!{tag}"
    pw_hash = password_hash.hash(pw)
    created = {"user_ids": [], "student_ids": [], "exam_ids": [], "attempt_ids": []}

    try:
        with engine.begin() as conn:
            sa = conn.execute(
                text("INSERT INTO students (register_number, full_name, email) VALUES (:r, :n, :e)"),
                {"r": f"PRA{tag[-7:]}", "n": "Proc A", "e": f"pra_{tag}@local.test"},
            ).lastrowid
            sb = conn.execute(
                text("INSERT INTO students (register_number, full_name, email) VALUES (:r, :n, :e)"),
                {"r": f"PRB{tag[-7:]}", "n": "Proc B", "e": f"prb_{tag}@local.test"},
            ).lastrowid
            created["student_ids"].extend([sa, sb])

            ua = conn.execute(
                text("""
                    INSERT INTO users (username, password_hash, role, student_id, full_name, email, must_change_password, token_version)
                    VALUES (:u, :p, 'STUDENT', :s, 'Proc A', :e, 0, 0)
                """),
                {"u": f"pra_{tag}", "p": pw_hash, "s": sa, "e": f"pra_{tag}@local.test"},
            ).lastrowid
            ub = conn.execute(
                text("""
                    INSERT INTO users (username, password_hash, role, student_id, full_name, email, must_change_password, token_version)
                    VALUES (:u, :p, 'STUDENT', :s, 'Proc B', :e, 0, 0)
                """),
                {"u": f"prb_{tag}", "p": pw_hash, "s": sb, "e": f"prb_{tag}@local.test"},
            ).lastrowid
            uad = conn.execute(
                text("""
                    INSERT INTO users (username, password_hash, role, student_id, full_name, email, must_change_password, token_version)
                    VALUES (:u, :p, 'ADMIN', NULL, 'Proc Admin', :e, 0, 0)
                """),
                {"u": f"prad_{tag}", "p": pw_hash, "e": f"prad_{tag}@local.test"},
            ).lastrowid
            created["user_ids"].extend([ua, ub, uad])

            eid = conn.execute(
                text("""
                    INSERT INTO exams (exam_name, subject, exam_date, start_time, end_time, mode, results_published)
                    VALUES (:n, 'OS', :d, '00:00:00', '23:59:00', 'ONLINE', 0)
                """),
                {"n": f"Proc Exam {tag}", "d": date.today()},
            ).lastrowid
            created["exam_ids"].append(eid)

            att_a = conn.execute(
                text("INSERT INTO exam_attempts (exam_id, student_id, started_at, status) VALUES (:e, :s, NOW(), 'IN_PROGRESS')"),
                {"e": eid, "s": sa},
            ).lastrowid
            att_done = conn.execute(
                text("INSERT INTO exam_attempts (exam_id, student_id, started_at, submitted_at, status) VALUES (:e, :s, NOW(), NOW(), 'SUBMITTED')"),
                {"e": eid, "s": sb},
            ).lastrowid
            created["attempt_ids"].extend([att_a, att_done])

        ta = client.post("/auth/login", json={"username": f"pra_{tag}", "password": pw, "portal": "student"}).json()["access_token"]
        tb = client.post("/auth/login", json={"username": f"prb_{tag}", "password": pw, "portal": "student"}).json()["access_token"]
        tad = client.post("/auth/login", json={"username": f"prad_{tag}", "password": pw, "portal": "admin"}).json()["access_token"]

        ha = {"X-ExamNova-Token": ta}
        hb = {"X-ExamNova-Token": tb}
        had = {"X-ExamNova-Token": tad}

        assert client.post(f"/attempts/{att_a}/proctoring-event", json={"event_type": "NO_FACE"}).status_code == 401
        assert client.get(f"/attempts/proctoring/{eid}").status_code == 401

        r1 = client.post(
            f"/attempts/{att_a}/proctoring-event",
            json={"event_type": "LOOKING_AWAY", "detail": "Face turned to the side"},
            headers=ha,
        )
        assert r1.status_code == 200 and r1.json()["warning_count"] == 1, r1.text

        r2 = client.post(
            f"/attempts/{att_a}/proctoring-event",
            json={"event_type": "NO_FACE", "detail": "No face detected in frame"},
            headers=ha,
        )
        assert r2.status_code == 200 and r2.json()["warning_count"] == 2, r2.text

        r3 = client.post(
            f"/attempts/{att_a}/proctoring-event",
            json={"event_type": "MULTIPLE_FACES", "detail": "2 faces detected"},
            headers=ha,
        )
        assert r3.status_code == 200 and r3.json()["warning_count"] == 3, r3.text

        # Camera issues are logged neutrally without inflating face warning count.
        r4 = client.post(
            f"/attempts/{att_a}/proctoring-event",
            json={"event_type": "CAMERA_DENIED", "detail": "NotAllowedError"},
            headers=ha,
        )
        assert r4.status_code == 200 and r4.json()["warning_count"] == 3, r4.text

        assert client.post(f"/attempts/{att_a}/proctoring-event", json={"event_type": "INVALID_EVENT"}, headers=ha).status_code == 422
        assert client.post(f"/attempts/{att_a}/proctoring-event", json={"event_type": "NO_FACE"}, headers=hb).status_code == 404
        assert client.post(f"/attempts/{att_done}/proctoring-event", json={"event_type": "NO_FACE"}, headers=hb).status_code == 409
        assert client.get(f"/attempts/proctoring/{eid}", headers=ha).status_code == 403

        adm = client.get(f"/attempts/proctoring/{eid}", headers=had)
        assert adm.status_code == 200, adm.text
        summary = adm.json()["summaries"][0]
        assert summary["total_warnings"] == 3
        assert summary["looking_away_count"] == 1
        assert summary["no_face_count"] == 1
        assert summary["multiple_faces_count"] == 1
        assert summary["camera_issue_count"] == 1

        print("ALL proctoring API and authorization tests PASSED.")
    finally:
        with engine.begin() as conn:
            if created["exam_ids"]:
                ids = ",".join(str(int(i)) for i in created["exam_ids"])
                conn.execute(text(f"DELETE FROM proctoring_events WHERE exam_id IN ({ids})"))
                conn.execute(text(f"DELETE FROM exam_attempts WHERE exam_id IN ({ids})"))
                conn.execute(text(f"DELETE FROM exams WHERE exam_id IN ({ids})"))
            if created["user_ids"]:
                uids = ",".join(str(int(i)) for i in created["user_ids"])
                conn.execute(text(f"DELETE FROM users WHERE user_id IN ({uids})"))
            if created["student_ids"]:
                sids = ",".join(str(int(i)) for i in created["student_ids"])
                conn.execute(text(f"DELETE FROM students WHERE student_id IN ({sids})"))


if __name__ == "__main__":
    main()
