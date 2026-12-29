"""Deterministic local test fixtures for ExamNova UI v2 verification.

All fixture rows are prefixed with zz_ so they can be removed without touching
the office's real accounts, rooms, or records. Used only by tests / screenshot
capture; never by the application itself.
"""

import os
import sys
from datetime import date, datetime, timedelta, timezone

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))

from sqlalchemy import text
from pwdlib import PasswordHash

from database import engine

IST = timezone(timedelta(hours=5, minutes=30))
PASSWORDS = {
    "zz_admin": "OfficeAdmin@2026",
    "zz_student": "AanyaStudent@2026",
    "zz_student2": "RohanStudent@2026",
    "zz_forced": "TempOffice@2026!",
}


def cleanup():
    with engine.begin() as c:
        c.execute(text("DELETE FROM users WHERE username LIKE 'zz_%'"))
        c.execute(text("DELETE FROM students WHERE register_number IN ('22CS041', '22CS042')"))
        c.execute(text("DELETE FROM exams WHERE exam_name LIKE 'ZZ %'"))
        c.execute(text("DELETE FROM rooms WHERE room_name = 'Hall A-101'"))


def setup():
    cleanup()
    ph = PasswordHash.recommended()
    today_ist = datetime.now(IST).date()
    tomorrow_ist = today_ist + timedelta(days=1)
    now_utc_naive = datetime.now(timezone.utc).replace(tzinfo=None)

    with engine.begin() as c:
        c.execute(text(
            "INSERT INTO users (username, password_hash, role, student_id, must_change_password) "
            "VALUES ('zz_admin', :h, 'SUPER_ADMIN', NULL, 0)"
        ), {"h": ph.hash(PASSWORDS["zz_admin"])})
        c.execute(text(
            "INSERT INTO users (username, password_hash, role, student_id, must_change_password, "
            "temporary_password_expires_at) VALUES ('zz_forced', :h, 'ADMIN', NULL, 1, :e)"
        ), {"h": ph.hash(PASSWORDS["zz_forced"]), "e": now_utc_naive + timedelta(days=7)})

        c.execute(text(
            "INSERT INTO rooms (room_name, capacity) VALUES ('Hall A-101', 30)"
        ))
        room_id = c.execute(text("SELECT LAST_INSERT_ID()")).scalar()
        for n in range(1, 31):
            c.execute(text("INSERT INTO seats (room_id, seat_number) VALUES (:r, :n)"),
                      {"r": room_id, "n": str(n)})

        for reg, name, email, uname, pw in [
            ("22CS041", "Aanya Rao", "aanya.rao@college.edu", "zz_student", PASSWORDS["zz_student"]),
            ("22CS042", "Rohan Kulkarni", "rohan.kulkarni@college.edu", "zz_student2", PASSWORDS["zz_student2"]),
        ]:
            c.execute(text("INSERT INTO students (register_number, full_name, email) VALUES (:r, :n, :e)"),
                      {"r": reg, "n": name, "e": email})
            sid = c.execute(text("SELECT LAST_INSERT_ID()")).scalar()
            c.execute(text(
                "INSERT INTO users (username, password_hash, role, student_id, must_change_password) "
                "VALUES (:u, :h, 'STUDENT', :sid, 0)"
            ), {"u": uname, "h": ph.hash(pw), "sid": sid})

        s1 = c.execute(text("SELECT student_id FROM students WHERE register_number='22CS041'")).scalar()
        s2 = c.execute(text("SELECT student_id FROM students WHERE register_number='22CS042'")).scalar()

        # Window 00:00 - 23:59 IST -> 18:30 previous UTC day to 18:29 UTC day
        c.execute(text(
            "INSERT INTO exams (exam_name, subject, exam_date, start_time, end_time, mode) "
            "VALUES ('ZZ Online Data Structures', 'Data Structures', :d, '00:00:00', '23:59:00', 'ONLINE')"
        ), {"d": today_ist.isoformat()})
        online_id = c.execute(text("SELECT LAST_INSERT_ID()")).scalar()

        for qtext, a, b, cc, d, ans in [
            ("What is the worst-case time complexity of binary search on a sorted array?",
             "O(n)", "O(log n)", "O(n log n)", "O(1)", "B"),
            ("Which data structure follows last-in, first-out order?",
             "Queue", "Heap", "Stack", "Graph", "C"),
            ("Which traversal uses a queue for a binary tree?",
             "Preorder", "Inorder", "Postorder", "Level order", "D"),
            ("What is the load factor of a hash table?",
             "Number of keys divided by table size", "Table size divided by keys",
             "Number of collisions", "Bucket capacity", "A"),
        ]:
            c.execute(text(
                "INSERT INTO questions (exam_id, question_text, option_a, option_b, option_c, option_d, "
                "correct_option, marks) VALUES (:e, :q, :a, :b, :c, :d, :ans, 1)"
            ), {"e": online_id, "q": qtext, "a": a, "b": b, "c": cc, "d": d, "ans": ans})

        c.execute(text(
            "INSERT INTO exams (exam_name, subject, exam_date, start_time, end_time, mode) "
            "VALUES ('ZZ Offline Engineering Mathematics', 'Mathematics', :d, '09:00:00', '11:00:00', 'OFFLINE')"
        ), {"d": tomorrow_ist.isoformat()})
        offline_id = c.execute(text("SELECT LAST_INSERT_ID()")).scalar()

        c.execute(text("INSERT INTO exam_registrations (exam_id, student_id) VALUES (:e1, :s1), (:e1, :s2), (:e2, :s1), (:e2, :s2)"),
                  {"e1": online_id, "e2": offline_id, "s1": s1, "s2": s2})

        # One submitted attempt (Aanya) for results/analytics, one in-progress (Rohan)
        c.execute(text(
            "INSERT INTO exam_attempts (exam_id, student_id, started_at, submitted_at, status, score, total_marks) "
            "VALUES (:e, :s1, NOW() - INTERVAL 40 MINUTE, NOW() - INTERVAL 20 MINUTE, 'SUBMITTED', 3, 4), "
            "(:e, :s2, NOW() - INTERVAL 8 MINUTE, NULL, 'IN_PROGRESS', NULL, NULL)"
        ), {"e": online_id, "s1": s1, "s2": s2})
        submitted_attempt_id = c.execute(text(
            "SELECT attempt_id FROM exam_attempts WHERE exam_id=:e AND student_id=:s1"
        ), {"e": online_id, "s1": s1}).scalar()
        for qid, opt in c.execute(text("SELECT question_id, correct_option FROM questions WHERE exam_id=:e"), {"e": online_id}).fetchall():
            c.execute(text("INSERT INTO answers (attempt_id, question_id, answer_text) VALUES (:a, :q, :o)"),
                      {"a": submitted_attempt_id, "q": qid, "o": opt})

        # Seating + QR + attendance for offline exam
        for idx, sid in enumerate([s1, s2], start=1):
            seat = c.execute(text("SELECT seat_id FROM seats WHERE room_id=:r AND seat_number=:n"),
                             {"r": room_id, "n": str(idx)}).scalar()
            c.execute(text(
                "INSERT INTO seating_assignments (exam_id, student_id, room_id, seat_id) VALUES (:e, :s, :r, :seat)"
            ), {"e": offline_id, "s": sid, "r": room_id, "seat": seat})
            c.execute(text(
                "INSERT INTO qr_credentials (exam_id, student_id, token_hash, is_active) "
                "VALUES (:e, :s, SHA2(CONCAT('zztoken', :s), 256), 1)"
            ), {"e": offline_id, "s": sid})
        c.execute(text(
            "INSERT INTO attendance (exam_id, student_id, attendance_status, checked_in_at, verification_method) "
            "VALUES (:e, :s1, 'PRESENT', NOW(), 'QR')"
        ), {"e": offline_id, "s1": s1})

    return {
        "admin": "zz_admin", "student": "zz_student", "student2": "zz_student2", "forced": "zz_forced",
        "room_id": room_id, "online_exam_id": online_id, "offline_exam_id": offline_id,
        "student_ids": [s1, s2], "submitted_attempt_id": submitted_attempt_id,
    }


if __name__ == "__main__":
    print("fixtures:", setup())
