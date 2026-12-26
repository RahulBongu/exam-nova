from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta, timezone

from app.extensions import db
from app.models.exams import (
    Exam,
    ExamAssignment,
    ExamAttempt,
    ExamQuestion,
    GradeAudit,
    QuestionBankItem,
    QuestionOption,
    Result,
)
from app.services.exam_engine import (
    generate_deterministic_layout,
    get_or_create_exam_version,
    record_manual_grade,
    score_objective_question,
    strip_answer_keys,
    sweep_expired_attempts,
)
from tests.conftest import extract_csrf, login_as, logout


def _build_exam_with_questions(app, seed_users, *, neg=True, status="active"):
    with app.app_context():
        q1 = QuestionBankItem(
            subject_id=seed_users["sub1_id"],
            created_by_id=seed_users["t1_id"],
            question_type="mcq_single",
            prompt_text="Capital of France?",
            marks=4.0,
            negative_marks=1.0,
            explanation="Paris is the capital.",
        )
        q2 = QuestionBankItem(
            subject_id=seed_users["sub1_id"],
            created_by_id=seed_users["t1_id"],
            question_type="mcq_multi",
            prompt_text="Select prime numbers.",
            marks=4.0,
            negative_marks=0.0,
        )
        q3 = QuestionBankItem(
            subject_id=seed_users["sub1_id"],
            created_by_id=seed_users["t1_id"],
            question_type="short_answer",
            prompt_text="Define polymorphism.",
            marks=2.0,
        )
        db.session.add_all([q1, q2, q3])
        db.session.flush()
        o1a = QuestionOption(question_id=q1.id, option_key=uuid.uuid4().hex, text="Paris", is_correct=True, sort_order=0)
        o1b = QuestionOption(question_id=q1.id, option_key=uuid.uuid4().hex, text="London", is_correct=False, sort_order=1)
        o2a = QuestionOption(question_id=q2.id, option_key=uuid.uuid4().hex, text="2", is_correct=True, sort_order=0)
        o2b = QuestionOption(question_id=q2.id, option_key=uuid.uuid4().hex, text="3", is_correct=True, sort_order=1)
        o2c = QuestionOption(question_id=q2.id, option_key=uuid.uuid4().hex, text="4", is_correct=False, sort_order=2)
        db.session.add_all([o1a, o1b, o2a, o2b, o2c])

        exam = Exam(
            code="ALG-101",
            title="Algorithms Quiz",
            subject_id=seed_users["sub1_id"],
            class_id=seed_users["cls1_id"],
            created_by_id=seed_users["t1_id"],
            mode="online",
            status=status,
            duration_minutes=30,
            max_marks=10.0,
            pass_marks=5.0,
            negative_marking_enabled=neg,
            shuffle_questions=True,
            shuffle_options=True,
            monitoring_enabled=True,
            require_webcam=False,
        )
        db.session.add(exam)
        db.session.flush()
        db.session.add_all([
            ExamQuestion(exam_id=exam.id, question_id=q1.id, sort_order=0),
            ExamQuestion(exam_id=exam.id, question_id=q2.id, sort_order=1),
            ExamQuestion(exam_id=exam.id, question_id=q3.id, sort_order=2),
            ExamAssignment(exam_id=exam.id, student_user_id=seed_users["s1_id"]),
        ])
        db.session.commit()
        return {
            "exam_id": exam.id,
            "q1_id": q1.id,
            "q2_id": q2.id,
            "q3_id": q3.id,
            "o1_right": o1a.option_key,
            "o1_wrong": o1b.option_key,
            "o2_right": [o2a.option_key, o2b.option_key],
        }


def test_version_snapshot_scoring_and_no_answer_key_leak(app, client, seed_users):
    ids = _build_exam_with_questions(app, seed_users)

    # Start attempt as student 1
    login_as(client, "stu1")
    tok = extract_csrf(client.get(f"/exams/{ids['exam_id']}/preflight").data)
    r_start = client.post(
        f"/exams/{ids['exam_id']}/preflight",
        data={"csrf_token": tok, "consent_accepted": "on"},
        follow_redirects=False,
    )
    assert r_start.status_code == 302
    att_url = r_start.headers["Location"]
    att_id = int(att_url.rstrip("/").split("/")[-1])

    # Student HTML must NEVER contain answer keys or teacher explanations
    page = client.get(att_url)
    assert page.status_code == 200
    html = page.data.decode("utf-8")
    assert "is_correct" not in html
    assert "Paris is the capital." not in html

    # Teacher edits question stem in bank AFTER attempt started — snapshot must remain immutable
    with app.app_context():
        q = db.session.get(QuestionBankItem, ids["q1_id"])
        q.prompt_text = "MUTATED STEM AFTER START"
        db.session.commit()
        att = db.session.get(ExamAttempt, att_id)
        layout = json.loads(att.layout_json)
        q1_snap = [x for x in layout["questions"] if x["question_id"] == ids["q1_id"]][0]
        assert q1_snap["prompt_text"] == "Capital of France?"

    # Autosave answers (wrong q1 with negative marking -1, correct multi q2 +4, text q3)
    tok2 = extract_csrf(page.data)
    r1 = client.post(
        f"/exams/api/attempt/{att_id}/autosave",
        json={"question_id": ids["q1_id"], "selected_option_keys": [ids["o1_wrong"]], "client_revision": 2},
        headers={"X-CSRFToken": tok2},
    )
    assert r1.status_code == 200
    assert r1.get_json()["status"] == "saved"

    # Stale revision ignored (idempotent)
    r_stale = client.post(
        f"/exams/api/attempt/{att_id}/autosave",
        json={"question_id": ids["q1_id"], "selected_option_keys": [ids["o1_right"]], "client_revision": 1},
        headers={"X-CSRFToken": tok2},
    )
    assert r_stale.get_json()["status"] == "ignored_stale"

    client.post(
        f"/exams/api/attempt/{att_id}/autosave",
        json={"question_id": ids["q2_id"], "selected_option_keys": ids["o2_right"], "client_revision": 1},
        headers={"X-CSRFToken": tok2},
    )
    client.post(
        f"/exams/api/attempt/{att_id}/autosave",
        json={"question_id": ids["q3_id"], "text_answer": "Same interface, many forms", "client_revision": 1},
        headers={"X-CSRFToken": tok2},
    )

    # Submit twice -> idempotent
    client.post(f"/exams/attempt/{att_id}/submit", data={"csrf_token": tok2})
    client.post(f"/exams/attempt/{att_id}/submit", data={"csrf_token": tok2})

    with app.app_context():
        res = Result.query.filter_by(attempt_id=att_id).first()
        assert res is not None
        assert res.obtained_marks == 3.0  # -1.0 + 4.0 (short answer pending)
        assert res.is_published is False
        assert res.grading_complete is False

        # Manual grade out of bounds rejected
        att = db.session.get(ExamAttempt, att_id)
        try:
            record_manual_grade(att, ids["q3_id"], 99.0, grader_id=seed_users["t1_id"], reason="Invalid")
            assert False, "Expected ValueError"
        except ValueError:
            pass
        record_manual_grade(att, ids["q3_id"], 2.0, grader_id=seed_users["t1_id"], reason="Clear definition")
        db.session.commit()
        assert res.obtained_marks == 5.0
        assert res.grading_complete is True
        assert GradeAudit.query.filter_by(attempt_id=att_id).count() == 1

    # Result hidden from student BEFORE publication
    assert b"5.0" not in client.get("/exams/my/results").data
    # Student 2 cannot access Student 1's attempt
    logout(client)
    login_as(client, "stu2")
    assert client.get(f"/exams/attempt/{att_id}").status_code == 404
    assert client.get(f"/exams/attempt/{att_id}/submitted").status_code == 404
    logout(client)

    # Teacher publishes results -> Student 1 can now see score
    login_as(client, "teacher1")
    tok_t = extract_csrf(client.get(f"/exams/{ids['exam_id']}/manage").data)
    client.post(f"/exams/{ids['exam_id']}/manage", data={"csrf_token": tok_t, "action": "publish_results"})
    logout(client)

    login_as(client, "stu1")
    assert b"5.0" in client.get("/exams/my/results").data


def test_server_timeout_auto_submits(app, seed_users):
    ids = _build_exam_with_questions(app, seed_users)
    with app.app_context():
        exam = db.session.get(Exam, ids["exam_id"])
        ver = get_or_create_exam_version(exam)
        snap = json.loads(ver.snapshot_json)
        layout = strip_answer_keys(generate_deterministic_layout(snap, "seed-timeout"))
        past = datetime.now(timezone.utc) - timedelta(minutes=5)
        att = ExamAttempt(
            exam_id=exam.id,
            student_user_id=seed_users["s1_id"],
            exam_version_id=ver.id,
            paper_seed="seed-timeout",
            layout_json=json.dumps(layout),
            status="in_progress",
            started_at=past - timedelta(minutes=30),
            deadline_at=past,
        )
        db.session.add(att)
        db.session.commit()
        count = sweep_expired_attempts(exam.id)
        assert count == 1
        assert db.session.get(ExamAttempt, att.id).status == "graded" or db.session.get(ExamAttempt, att.id).status == "auto_submitted"
        assert db.session.get(ExamAttempt, att.id).submission_source == "timeout_server"
