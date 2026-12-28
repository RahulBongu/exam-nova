"""API and authorization tests for Face ID enrollment and verification.

Runs against the local MySQL database using isolated temporary rows cleaned up in finally.
"""

import math
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from fastapi.testclient import TestClient
from sqlalchemy import text

from auth import password_hash
from database import engine
from face_id import DESCRIPTOR_LENGTH
from main import app

DB_HOST = os.getenv("DB_HOST", "localhost").strip().lower()
if DB_HOST not in ("localhost", "127.0.0.1", "::1"):
    raise RuntimeError(f"Refusing to run test_face_id.py on non-local DB host: {DB_HOST}")


def _unit_vec(seed: float) -> list[float]:
    raw = [math.sin(seed + i * 0.7) for i in range(DESCRIPTOR_LENGTH)]
    norm = math.sqrt(sum(v * v for v in raw))
    return [v / norm for v in raw]


def main():
    client = TestClient(app)
    tag = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    pw = f"FacePass!{tag}"
    ph = password_hash.hash(pw)
    created = {"user_ids": [], "student_ids": []}

    try:
        with engine.begin() as conn:
            sa = conn.execute(
                text("INSERT INTO students (register_number, full_name, email) VALUES (:r, :n, :e)"),
                {"r": f"FA{tag[-7:]}", "n": "Face Student A", "e": f"fa_{tag}@local.test"},
            ).lastrowid
            sb = conn.execute(
                text("INSERT INTO students (register_number, full_name, email) VALUES (:r, :n, :e)"),
                {"r": f"FB{tag[-7:]}", "n": "Face Student B", "e": f"fb_{tag}@local.test"},
            ).lastrowid
            created["student_ids"].extend([sa, sb])

            ua = conn.execute(
                text("""
                    INSERT INTO users (username, password_hash, role, student_id, full_name, email, must_change_password, token_version)
                    VALUES (:u, :p, 'ADMIN', NULL, 'Face Admin', :e, 0, 0)
                """),
                {"u": f"fad_{tag}", "p": ph, "e": f"fad_{tag}@local.test"},
            ).lastrowid
            us = conn.execute(
                text("""
                    INSERT INTO users (username, password_hash, role, student_id, full_name, email, must_change_password, token_version)
                    VALUES (:u, :p, 'STUDENT', :s, 'Face Student A', :e, 0, 0)
                """),
                {"u": f"fst_{tag}", "p": ph, "s": sa, "e": f"fst_{tag}@local.test"},
            ).lastrowid
            created["user_ids"].extend([ua, us])

        t_ad = client.post("/auth/login", json={"username": f"fad_{tag}", "password": pw, "portal": "admin"}).json()["access_token"]
        t_st = client.post("/auth/login", json={"username": f"fst_{tag}", "password": pw, "portal": "student"}).json()["access_token"]
        h_ad = {"X-ExamNova-Token": t_ad}
        h_st = {"X-ExamNova-Token": t_st}

        vec_a = _unit_vec(1.0)
        vec_b = _unit_vec(5.0)
        vec_a_jitter = [v + (0.002 if i % 2 == 0 else -0.002) for i, v in enumerate(vec_a)]

        # Unauthenticated & student blocked
        assert client.get("/face-id/").status_code == 401
        assert client.get("/face-id/", headers=h_st).status_code == 403
        assert client.post(f"/face-id/enroll/{sa}", json={"descriptor": vec_a}, headers=h_st).status_code == 403
        assert client.post("/face-id/verify", json={"descriptor": vec_a}, headers=h_st).status_code == 403
        assert client.delete(f"/face-id/{sa}", headers=h_st).status_code == 403

        # Validation errors
        assert client.post(f"/face-id/enroll/{sa}", json={"descriptor": [0.1, 0.2]}, headers=h_ad).status_code == 422
        assert client.post(f"/face-id/enroll/{sa}", json={"descriptor": [0.0] * DESCRIPTOR_LENGTH}, headers=h_ad).status_code == 400
        assert client.post("/face-id/enroll/999999", json={"descriptor": vec_a}, headers=h_ad).status_code == 404

        # Enroll A and B
        e_a = client.post(f"/face-id/enroll/{sa}", json={"descriptor": vec_a, "sample_count": 5}, headers=h_ad)
        assert e_a.status_code == 200, e_a.text
        e_b = client.post(f"/face-id/enroll/{sb}", json={"descriptor": vec_b, "sample_count": 4}, headers=h_ad)
        assert e_b.status_code == 200, e_b.text

        # Listing contains no raw descriptor vector
        listing = client.get("/face-id/", headers=h_ad).json()["profiles"]
        ids = {p["student_id"]: p for p in listing}
        assert sa in ids and sb in ids
        assert "descriptor_json" not in ids[sa]

        # Match A with small jitter
        v_ok = client.post("/face-id/verify", json={"descriptor": vec_a_jitter}, headers=h_ad)
        assert v_ok.status_code == 200, v_ok.text
        assert v_ok.json()["matched"] is True
        assert v_ok.json()["student"]["student_id"] == sa

        # Different vector must not falsely match (or at least matches none if far)
        far_vec = _unit_vec(12.3)
        v_miss = client.post("/face-id/verify", json={"descriptor": far_vec}, headers=h_ad)
        assert v_miss.status_code == 200
        assert v_miss.json()["matched"] is False

        # Delete A
        assert client.delete(f"/face-id/{sa}", headers=h_ad).status_code == 200
        assert client.delete(f"/face-id/{sa}", headers=h_ad).status_code == 404

        print("ALL Face ID API, validation, matching, and permission tests PASSED.")
    finally:
        with engine.begin() as conn:
            if created["student_ids"]:
                sids = ",".join(str(int(i)) for i in created["student_ids"])
                conn.execute(text(f"DELETE FROM student_face_profiles WHERE student_id IN ({sids})"))
                conn.execute(text(f"DELETE FROM users WHERE student_id IN ({sids})"))
                conn.execute(text(f"DELETE FROM students WHERE student_id IN ({sids})"))
            if created["user_ids"]:
                uids = ",".join(str(int(i)) for i in created["user_ids"])
                conn.execute(text(f"DELETE FROM users WHERE user_id IN ({uids})"))


if __name__ == "__main__":
    main()
