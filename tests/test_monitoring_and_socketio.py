from __future__ import annotations

import base64
import json
from datetime import datetime, timedelta, timezone

from app.extensions import db, socketio
from app.models.exams import Exam, ExamAssignment, ExamAttempt
from app.models.monitoring import EvidenceFile, Incident, IncidentEvent, ProctoringEvent
from app.models.ops import AuditLog, RetentionDeletionLog
from app.services.evidence_storage import run_evidence_retention, save_evidence_bytes
from app.services.exam_engine import generate_deterministic_layout, get_or_create_exam_version, strip_answer_keys
from app.services.monitoring_rules import EventCooldownTracker, can_transition_incident
from tests.conftest import extract_csrf, login_as, logout

# Minimal valid JPEG SOI + APP0 + EOI bytes
TINY_JPEG = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"


def _setup_active_attempt(app, seed_users):
    with app.app_context():
        exam = Exam(
            code="MON-101",
            title="Monitored Exam",
            subject_id=seed_users["sub1_id"],
            class_id=seed_users["cls1_id"],
            created_by_id=seed_users["t1_id"],
            mode="online",
            status="active",
            duration_minutes=40,
            monitoring_enabled=True,
            require_webcam=True,
        )
        db.session.add(exam)
        db.session.flush()
        db.session.add(ExamAssignment(exam_id=exam.id, student_user_id=seed_users["s1_id"]))
        ver = get_or_create_exam_version(exam)
        layout = strip_answer_keys(generate_deterministic_layout(json.loads(ver.snapshot_json), "mon-seed"))
        now = datetime.now(timezone.utc)
        att = ExamAttempt(
            exam_id=exam.id,
            student_user_id=seed_users["s1_id"],
            exam_version_id=ver.id,
            paper_seed="mon-seed",
            layout_json=json.dumps(layout),
            status="in_progress",
            consent_accepted_at=now,
            started_at=now,
            deadline_at=now + timedelta(minutes=40),
        )
        db.session.add(att)
        db.session.commit()
        return exam.id, att.id


def test_event_cooldown_tracker_and_transitions():
    ct = EventCooldownTracker(default_cooldown_seconds=30)
    t0 = datetime(2026, 1, 1, 12, 0, 0, tzinfo=timezone.utc)
    assert ct.allow(1, 10, "tab_hidden", now=t0) is True
    assert ct.allow(1, 10, "tab_hidden", now=t0 + timedelta(seconds=10)) is False
    assert ct.allow(1, 10, "tab_hidden", now=t0 + timedelta(seconds=31)) is True
    assert ct.allow(1, 10, "fullscreen_exit", now=t0 + timedelta(seconds=5)) is True

    assert can_transition_incident("needs_review", "under_review") is True
    assert can_transition_incident("needs_review", "false_positive") is True
    assert can_transition_incident("needs_review", "closed") is False


def test_event_ingestion_private_evidence_and_retention(app, client, seed_users):
    exam_id, att_id = _setup_active_attempt(app, seed_users)
    login_as(client, "stu1")
    tok = extract_csrf(client.get("/dashboard").data)
    data_url = "data:image/jpeg;base64," + base64.b64encode(TINY_JPEG).decode("ascii")

    r1 = client.post(
        f"/monitoring/api/attempt/{att_id}/event",
        json={"event_type": "tab_hidden", "detail": "Window blurred", "image_data": data_url},
        headers={"X-CSRFToken": tok},
    )
    assert r1.status_code == 200
    body = r1.get_json()
    assert body["status"] == "recorded"
    assert body["has_evidence"] is True
    assert "cheating" not in body["notice"].lower()
    inc_id = body["incident_id"]

    # Immediate duplicate suppressed by 30s cooldown
    r_dup = client.post(
        f"/monitoring/api/attempt/{att_id}/event",
        json={"event_type": "tab_hidden"},
        headers={"X-CSRFToken": tok},
    )
    assert r_dup.get_json()["status"] == "cooldown_suppressed"

    # Server-only event rejected from client
    r_bad = client.post(
        f"/monitoring/api/attempt/{att_id}/event",
        json={"event_type": "concurrent_login"},
        headers={"X-CSRFToken": tok},
    )
    assert r_bad.status_code == 400

    # Student CANNOT access private evidence file
    with app.app_context():
        ev_file = EvidenceFile.query.first()
        pub_tok = ev_file.public_token
    assert client.get(f"/incidents/evidence/{pub_tok}").status_code == 403
    logout(client)

    # Wrong teacher cannot access evidence
    login_as(client, "teacher2")
    assert client.get(f"/incidents/evidence/{pub_tok}").status_code == 404
    logout(client)

    # Authorized teacher can access evidence and access is audited
    login_as(client, "teacher1")
    r_ev = client.get(f"/incidents/evidence/{pub_tok}")
    assert r_ev.status_code == 200
    assert r_ev.data.startswith(b"\xff\xd8\xff")
    with app.app_context():
        assert AuditLog.query.filter_by(action="evidence.accessed").count() >= 1

    # Retention excludes active/escalated incidents AND retention holds
    with app.app_context():
        ev_file = EvidenceFile.query.first()
        ev_file.expires_at = datetime.now(timezone.utc) - timedelta(days=1)
        held = save_evidence_bytes(TINY_JPEG, "image/jpeg", source="online_event", exam_id=exam_id)
        held.retention_hold = True
        held.expires_at = datetime.now(timezone.utc) - timedelta(days=1)
        exp_free = save_evidence_bytes(TINY_JPEG, "image/jpeg", source="online_event", exam_id=exam_id)
        exp_free.expires_at = datetime.now(timezone.utc) - timedelta(days=1)
        db.session.commit()

        summary = run_evidence_retention()
        assert summary["deleted"] == 1
        assert summary["skipped_hold"] == 1
        assert summary["skipped_active_incident"] == 1
        assert RetentionDeletionLog.query.count() == 1


def test_socketio_auth_and_room_isolation(app, seed_users):
    exam_id, _ = _setup_active_attempt(app, seed_users)

    # Unauthenticated socket rejected
    anon_sio = socketio.test_client(app)
    assert anon_sio.is_connected() is False

    # Student cannot join monitor room
    stu_http = app.test_client()
    login_as(stu_http, "stu1")
    stu_sio = socketio.test_client(app, flask_test_client=stu_http)
    assert stu_sio.is_connected() is True
    ack = stu_sio.emit("join_exam_monitor", {"exam_id": exam_id}, callback=True)
    assert ack["ok"] is False

    # Wrong teacher cannot join monitor room
    t2_http = app.test_client()
    login_as(t2_http, "teacher2")
    t2_sio = socketio.test_client(app, flask_test_client=t2_http)
    ack2 = t2_sio.emit("join_exam_monitor", {"exam_id": exam_id}, callback=True)
    assert ack2["ok"] is False

    # Authorized teacher CAN join monitor room
    t1_http = app.test_client()
    login_as(t1_http, "teacher1")
    t1_sio = socketio.test_client(app, flask_test_client=t1_http)
    ack3 = t1_sio.emit("join_exam_monitor", {"exam_id": exam_id}, callback=True)
    assert ack3["ok"] is True
    assert ack3["room"] == f"exam:{exam_id}:monitors"
