from __future__ import annotations

import io

from app.extensions import db
from app.models.exams import Exam, Result
from app.models.monitoring import Incident
from app.models.ops import NotificationOutbox, SupportTicket
from app.services.csv_utils import sanitize_csv_cell
from tests.conftest import extract_csrf, login_as, logout


def test_csv_formula_injection_neutralized():
    assert sanitize_csv_cell("=SUM(A1:A2)").startswith("'")
    assert sanitize_csv_cell("+cmd").startswith("'")
    assert sanitize_csv_cell("Normal text") == "Normal text"


def test_csv_student_import_validation_and_duplicate_rejection(app, client, seed_users):
    login_as(client, "admin1")
    tok = extract_csrf(client.get("/admin/students").data)
    csv_data = (
        "full_name,username,email,roll_number,class_code\n"
        "Valid Student,validstu,validstu@test.local,R100,CS-1A\n"
        "Bad Email,badstu,not-an-email,R101,CS-1A\n"
        "Duplicate,stu1,dup@test.local,R102,CS-1A\n"
    ).encode("utf-8")
    r = client.post(
        "/admin/students",
        data={"csrf_token": tok, "action": "import_csv", "csv_file": (io.BytesIO(csv_data), "students.csv")},
        content_type="multipart/form-data",
    )
    assert r.status_code == 200
    assert b"1 created, 2 row errors" in r.data


def test_support_ticket_isolation_and_exports(app, client, seed_users):
    with app.app_context():
        exam = Exam(
            code="EXP-1",
            title="Export Exam",
            subject_id=seed_users["sub1_id"],
            class_id=seed_users["cls1_id"],
            created_by_id=seed_users["t1_id"],
            mode="online",
            status="completed",
            duration_minutes=30,
        )
        db.session.add(exam)
        db.session.flush()
        db.session.add(Result(exam_id=exam.id, student_user_id=seed_users["s1_id"], obtained_marks=8, max_marks=10, percentage=80, passed=True, grading_complete=True, is_published=True))
        inc = Incident(incident_code="INC-OB-1", exam_id=exam.id, student_user_id=seed_users["s1_id"], status="needs_review", title="Review item")
        db.session.add(inc)
        db.session.commit()
        exam_id, inc_id = exam.id, inc.id

    # Student 1 creates ticket -> Student 2 gets 404
    login_as(client, "stu1")
    tok = extract_csrf(client.get("/support/").data)
    r_t = client.post("/support/", data={"csrf_token": tok, "category": "technical", "subject": "My private issue", "body": "Help please"}, follow_redirects=False)
    assert r_t.status_code == 302
    tkt_url = r_t.headers["Location"]
    logout(client)

    login_as(client, "stu2")
    assert client.get(tkt_url).status_code == 404
    # Student cannot hit teacher export routes
    assert client.get(f"/reports/export/results/{exam_id}?format=xlsx").status_code == 403
    logout(client)

    # Teacher exports CSV/XLSX/PDF and queues outbox notice (queued_not_sent)
    login_as(client, "teacher1")
    for fmt, magic in [("csv", b"Roll"), ("xlsx", b"PK"), ("pdf", b"%PDF")]:
        resp = client.get(f"/reports/export/results/{exam_id}?format={fmt}")
        assert resp.status_code == 200
        assert magic in resp.data[:32]

    tok_i = extract_csrf(client.get(f"/incidents/{inc_id}").data)
    client.post(f"/incidents/{inc_id}", data={"csrf_token": tok_i, "action": "queue_notice", "recipient_label": "College Office", "body": "Queued only."})
    with app.app_context():
        ob = NotificationOutbox.query.first()
        assert ob is not None and ob.status == "queued_not_sent"
