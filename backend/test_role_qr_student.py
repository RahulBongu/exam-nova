"""End-to-end API security, portal separation, student records, and QR lifecycle tests.

Runs against the local MySQL database using isolated temporary test rows that are
always deleted in a finally block. Refuses to run unless DB host is localhost/127.0.0.1.
"""

import os
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from fastapi.testclient import TestClient
from sqlalchemy import text

from auth import password_hash
from database import engine
from main import app

DB_HOST = os.getenv("DB_HOST", "localhost").strip().lower()
if DB_HOST not in ("localhost", "127.0.0.1", "::1"):
    raise RuntimeError(f"Refusing to run test_role_qr_student.py on non-local DB host: {DB_HOST}")


def _token(client: TestClient, username: str, password: str, portal: str | None = None) -> dict:
    payload = {"username": username, "password": password}
    if portal is not None:
        payload["portal"] = portal
    return client.post("/auth/login", json=payload)


def main():
    client = TestClient(app)
    tag = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    pw = f"TestPass!{tag}"
    pw_hash = password_hash.hash(pw)

    created = {
        "user_ids": [],
        "student_ids": [],
        "exam_ids": [],
    }

    try:
        with engine.begin() as conn:
            # Create two students (A and B) + zero-record student C + normal ADMIN + SUPER_ADMIN + must_change STUDENT
            def make_student(suffix: str):
                s_res = conn.execute(
                    text("INSERT INTO students (register_number, full_name, email) VALUES (:rn, :fn, :em)"),
                    {"rn": f"TST{tag[-6:]}{suffix}", "fn": f"Test Student {suffix}", "em": f"tst_{tag}_{suffix}@local.test"},
                )
                sid = s_res.lastrowid
                created["student_ids"].append(sid)
                return sid

            def make_user(uname: str, role: str, student_id: int | None = None, must_change: int = 0):
                u_res = conn.execute(
                    text("""
                        INSERT INTO users (username, password_hash, role, student_id, full_name, email, must_change_password, token_version)
                        VALUES (:u, :ph, :r, :sid, :fn, :em, :mc, 0)
                    """),
                    {
                        "u": uname,
                        "ph": pw_hash,
                        "r": role,
                        "sid": student_id,
                        "fn": f"Test {uname}",
                        "em": f"{uname}@local.test",
                        "mc": must_change,
                    },
                )
                uid = u_res.lastrowid
                created["user_ids"].append(uid)
                return uid

            sa_name = f"tst_sa_{tag}"
            ad_name = f"tst_ad_{tag}"
            st_a_name = f"tst_sa_st_{tag}"
            st_b_name = f"tst_sb_st_{tag}"
            st_c_name = f"tst_sc_st_{tag}"
            st_mc_name = f"tst_mc_st_{tag}"

            sid_a = make_student("A")
            sid_b = make_student("B")
            sid_c = make_student("C")
            sid_mc = make_student("M")

            make_user(sa_name, "SUPER_ADMIN")
            make_user(ad_name, "ADMIN")
            make_user(st_a_name, "STUDENT", student_id=sid_a)
            make_user(st_b_name, "STUDENT", student_id=sid_b)
            make_user(st_c_name, "STUDENT", student_id=sid_c)
            make_user(st_mc_name, "STUDENT", student_id=sid_mc, must_change=1)

            # Create 3 exams: published online (E1), unpublished online (E2), offline (E3)
            today = date.today()
            e1 = conn.execute(
                text("""
                    INSERT INTO exams (exam_name, subject, exam_date, start_time, end_time, mode, results_published)
                    VALUES (:n, 'Algorithms', :d, '09:00:00', '10:00:00', 'ONLINE', 1)
                """),
                {"n": f"Pub Exam {tag}", "d": today - timedelta(days=2)},
            ).lastrowid
            e2 = conn.execute(
                text("""
                    INSERT INTO exams (exam_name, subject, exam_date, start_time, end_time, mode, results_published)
                    VALUES (:n, 'Databases', :d, '11:00:00', '12:00:00', 'ONLINE', 0)
                """),
                {"n": f"Unpub Exam {tag}", "d": today - timedelta(days=1)},
            ).lastrowid
            e3 = conn.execute(
                text("""
                    INSERT INTO exams (exam_name, subject, exam_date, start_time, end_time, mode, results_published)
                    VALUES (:n, 'Networks', :d, '14:00:00', '16:00:00', 'OFFLINE', 0)
                """),
                {"n": f"Offline Exam {tag}", "d": today},
            ).lastrowid
            created["exam_ids"].extend([e1, e2, e3])

            # Register A and B on E1, E2, E3 (C stays zero-record!)
            for eid in (e1, e2, e3):
                for sid in (sid_a, sid_b):
                    conn.execute(
                        text("INSERT INTO exam_registrations (exam_id, student_id) VALUES (:e, :s)"),
                        {"e": eid, "s": sid},
                    )
            conn.execute(
                text("INSERT INTO exam_registrations (exam_id, student_id) VALUES (:e, :s)"),
                {"e": e1, "s": sid_mc},
            )

            # Submitted attempts for A and B on E1 (published) and E2 (unpublished)
            att_a_e1 = conn.execute(
                text("""
                    INSERT INTO exam_attempts (exam_id, student_id, score, total_marks, started_at, submitted_at, status)
                    VALUES (:e, :s, 8, 10, NOW(), NOW(), 'SUBMITTED')
                """),
                {"e": e1, "s": sid_a},
            ).lastrowid
            att_b_e1 = conn.execute(
                text("""
                    INSERT INTO exam_attempts (exam_id, student_id, score, total_marks, started_at, submitted_at, status)
                    VALUES (:e, :s, 5, 10, NOW(), NOW(), 'SUBMITTED')
                """),
                {"e": e1, "s": sid_b},
            ).lastrowid
            conn.execute(
                text("""
                    INSERT INTO exam_attempts (exam_id, student_id, score, total_marks, started_at, submitted_at, status)
                    VALUES (:e, :s, 9, 10, NOW(), NOW(), 'SUBMITTED')
                """),
                {"e": e2, "s": sid_a},
            )

            # Manual attendance record for B on E3 (leave A unrecorded so we can QR-verify A)
            conn.execute(
                text("""
                    INSERT INTO attendance (exam_id, student_id, verification_method, attendance_status)
                    VALUES (:e, :s, 'MANUAL', 'PRESENT')
                """),
                {"e": e3, "s": sid_b},
            )

        # -----------------------------------------------------
        # 1. Portal-separated login checks
        # -----------------------------------------------------
        assert _token(client, ad_name, pw, portal="admin").status_code == 200
        assert _token(client, sa_name, pw, portal="admin").status_code == 200
        assert _token(client, st_a_name, pw, portal="student").status_code == 200

        r_st_on_admin = _token(client, st_a_name, pw, portal="admin")
        assert r_st_on_admin.status_code == 403, r_st_on_admin.text
        assert "access_token" not in r_st_on_admin.json()

        r_ad_on_student = _token(client, ad_name, pw, portal="student")
        assert r_ad_on_student.status_code == 403, r_ad_on_student.text
        assert "access_token" not in r_ad_on_student.json()

        r_sa_on_student = _token(client, sa_name, pw, portal="student")
        assert r_sa_on_student.status_code == 403, r_sa_on_student.text

        tok_sa = _token(client, sa_name, pw, portal="admin").json()["access_token"]
        tok_ad = _token(client, ad_name, pw, portal="admin").json()["access_token"]
        tok_a = _token(client, st_a_name, pw, portal="student").json()["access_token"]
        tok_b = _token(client, st_b_name, pw, portal="student").json()["access_token"]
        tok_c = _token(client, st_c_name, pw, portal="student").json()["access_token"]
        tok_mc = _token(client, st_mc_name, pw, portal="student").json()["access_token"]

        h_sa = {"X-ExamNova-Token": tok_sa}
        h_ad = {"X-ExamNova-Token": tok_ad}
        h_a = {"X-ExamNova-Token": tok_a}
        h_b = {"X-ExamNova-Token": tok_b}
        h_c = {"X-ExamNova-Token": tok_c}
        h_mc = {"X-ExamNova-Token": tok_mc}

        # -----------------------------------------------------
        # 2. Unauthenticated rejection
        # -----------------------------------------------------
        for path in ("/attendance/student/me", "/attempts/student/me/results", "/attempts/student/me/history", f"/qr/{e3}"):
            assert client.get(path).status_code == 401, path

        # -----------------------------------------------------
        # 3. STUDENT blocked from admin & SUPER_ADMIN endpoints
        # -----------------------------------------------------
        admin_gets = [
            "/students/",
            "/exams/",
            "/rooms/",
            "/seating/",
            "/registrations/",
            "/attendance/",
            f"/qr/{e3}",
            f"/qr/download/{e3}",
            "/analytics/overview",
            "/dashboard/summary",
            "/dashboard/insights",
            "/admins/",
            f"/attempts/results/{e1}",
        ]
        for path in admin_gets:
            resp = client.get(path, headers=h_a)
            assert resp.status_code == 403, f"STUDENT unexpectedly accessed GET {path}: {resp.status_code}"

        assert client.post(f"/qr/generate/{e3}", headers=h_a).status_code == 403
        assert client.post("/qr/verify", json={"token": "x"}, headers=h_a).status_code == 403
        assert client.post("/attendance/manual", json={"exam_id": e3, "student_id": sid_a}, headers=h_a).status_code == 403

        # ADMIN blocked from SUPER_ADMIN-only /admins/ listing
        assert client.get("/admins/", headers=h_ad).status_code == 403
        assert client.get("/admins/", headers=h_sa).status_code == 200

        # -----------------------------------------------------
        # 4. Cross-student IDOR & must_change_password enforcement
        # -----------------------------------------------------
        assert client.get(f"/attendance/student/{sid_b}", headers=h_a).status_code == 403
        assert client.get(f"/attendance/student/{sid_a}", headers=h_a).status_code == 200
        # Attempts endpoints intentionally return 404 to avoid leaking another student's attempt ID.
        assert client.get(f"/attempts/{att_b_e1}", headers=h_a).status_code == 404
        assert client.put(f"/attempts/{att_b_e1}/answers/1", json={"selected_option": "A"}, headers=h_a).status_code == 404
        assert client.post(f"/attempts/{att_b_e1}/submit", headers=h_a).status_code == 404

        # must_change_password enforced on /attendance/student/{self} and /student/me endpoints
        assert client.get(f"/attendance/student/{sid_mc}", headers=h_mc).status_code == 403
        assert client.get("/attendance/student/me", headers=h_mc).status_code == 403
        assert client.get("/attempts/student/me/results", headers=h_mc).status_code == 403
        assert client.get("/attempts/student/me/history", headers=h_mc).status_code == 403

        # -----------------------------------------------------
        # 5. Student self-records accuracy (published-only, zero-record safe)
        # -----------------------------------------------------
        res_a = client.get("/attempts/student/me/results", headers=h_a)
        assert res_a.status_code == 200, res_a.text
        res_a_body = res_a.json()
        assert res_a_body["published_count"] == 1
        assert res_a_body["results"][0]["exam_id"] == e1
        assert res_a_body["results"][0]["score"] == 8.0
        assert res_a_body["results"][0]["percentage"] == 80.0
        assert res_a_body["results"][0]["passed"] is True

        # History contains all 3 registered exams, hides score for unpublished E2
        hist_a = client.get("/attempts/student/me/history", headers=h_a)
        assert hist_a.status_code == 200, hist_a.text
        by_exam = {row["exam_id"]: row for row in hist_a.json()["history"]}
        assert set(by_exam.keys()) == {e1, e2, e3}
        assert by_exam[e1]["display_status"] == "RESULTS_PUBLISHED"
        assert by_exam[e1]["score"] == 8.0
        assert by_exam[e2]["display_status"] == "SUBMITTED"
        assert by_exam[e2]["score"] is None  # unpublished mark NEVER leaked
        assert by_exam[e2]["percentage"] is None
        assert by_exam[e3]["display_status"] == "OFFLINE"

        # Zero-record student C: no division errors, null attendance %
        att_c = client.get("/attendance/student/me", headers=h_c)
        assert att_c.status_code == 200
        assert att_c.json()["summary"]["recorded_sessions"] == 0
        assert att_c.json()["summary"]["attendance_percentage"] is None
        assert client.get("/attempts/student/me/results", headers=h_c).json()["published_count"] == 0
        assert client.get("/attempts/student/me/history", headers=h_c).json()["count"] == 0

        # Student B has 1 recorded PRESENT session on E3 -> 100.0%
        att_b = client.get("/attendance/student/me", headers=h_b)
        assert att_b.status_code == 200
        assert att_b.json()["summary"]["present"] == 1
        assert att_b.json()["summary"]["recorded_sessions"] == 1
        assert att_b.json()["summary"]["attendance_percentage"] == 100.0

        # Admin cannot call student-only /me routes
        assert client.get("/attendance/student/me", headers=h_ad).status_code == 403
        assert client.get("/attempts/student/me/results", headers=h_ad).status_code == 403
        assert client.get("/attempts/student/me/history", headers=h_ad).status_code == 403

        # Unpublished direct result endpoint returns 409
        assert client.get(f"/attempts/results/student/{e2}", headers=h_a).status_code == 409

        # -----------------------------------------------------
        # 6. QR generation, scoping, duplicate, invalid, rotation, expiry
        # -----------------------------------------------------
        gen1 = client.post(f"/qr/generate/{e3}", headers=h_ad)
        assert gen1.status_code == 200, gen1.text
        codes1 = {c["student_id"]: c["token"] for c in gen1.json()["qr_codes"]}
        tok_qr_a = codes1[sid_a]

        # Wrong exam_id rejected with 400 and does NOT record attendance
        wrong_exam = client.post("/qr/verify", json={"token": tok_qr_a, "exam_id": e1}, headers=h_ad)
        assert wrong_exam.status_code == 400, wrong_exam.text
        assert client.get("/attendance/student/me", headers=h_a).json()["summary"]["recorded_sessions"] == 0

        # Valid verification records attendance once
        ok_scan = client.post("/qr/verify", json={"token": tok_qr_a, "exam_id": e3}, headers=h_ad)
        assert ok_scan.status_code == 200, ok_scan.text
        assert ok_scan.json()["valid"] is True
        assert ok_scan.json()["attendance_recorded"] is True
        assert ok_scan.json()["attendance_status"] == "PRESENT"

        # Duplicate scan succeeds safely with attendance_recorded=False
        dup_scan = client.post("/qr/verify", json={"token": tok_qr_a, "exam_id": e3}, headers=h_ad)
        assert dup_scan.status_code == 200
        assert dup_scan.json()["attendance_recorded"] is False

        # Student A's own attendance now reflects QR check-in
        att_a_after = client.get("/attendance/student/me", headers=h_a).json()
        assert att_a_after["summary"]["present"] == 1
        assert att_a_after["summary"]["attendance_percentage"] == 100.0
        e3_row = next(r for r in att_a_after["attendance_history"] if r["exam_id"] == e3)
        assert e3_row["verification_method"] == "QR"

        # Invalid token rejected
        assert client.post("/qr/verify", json={"token": "not-a-real-token"}, headers=h_ad).status_code == 401

        # Regenerating rotates token: old token rejected with 401
        gen2 = client.post(f"/qr/generate/{e3}", headers=h_ad)
        assert gen2.status_code == 200
        assert client.post("/qr/verify", json={"token": tok_qr_a, "exam_id": e3}, headers=h_ad).status_code == 401

        # Expired token rejected with 401 (UTC check)
        new_tok_a = {c["student_id"]: c["token"] for c in gen2.json()["qr_codes"]}[sid_a]
        with engine.begin() as conn:
            conn.execute(
                text("UPDATE qr_credentials SET expires_at = :exp WHERE exam_id = :e AND student_id = :s"),
                {"exp": datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=1), "e": e3, "s": sid_a},
            )
        assert client.post("/qr/verify", json={"token": new_tok_a, "exam_id": e3}, headers=h_ad).status_code == 401

        print("ALL role separation, portal login, IDOR, student records, and QR lifecycle assertions PASSED.")
    finally:
        with engine.begin() as conn:
            if created["exam_ids"]:
                ids = ",".join(str(int(i)) for i in created["exam_ids"])
                conn.execute(text(f"DELETE FROM attendance WHERE exam_id IN ({ids})"))
                conn.execute(text(f"DELETE FROM qr_credentials WHERE exam_id IN ({ids})"))
                conn.execute(text(f"DELETE FROM exam_attempts WHERE exam_id IN ({ids})"))
                conn.execute(text(f"DELETE FROM exam_registrations WHERE exam_id IN ({ids})"))
                conn.execute(text(f"DELETE FROM exams WHERE exam_id IN ({ids})"))
            if created["user_ids"]:
                uids = ",".join(str(int(i)) for i in created["user_ids"])
                conn.execute(text(f"DELETE FROM users WHERE user_id IN ({uids})"))
            if created["student_ids"]:
                sids = ",".join(str(int(i)) for i in created["student_ids"])
                conn.execute(text(f"DELETE FROM students WHERE student_id IN ({sids})"))


if __name__ == "__main__":
    main()
