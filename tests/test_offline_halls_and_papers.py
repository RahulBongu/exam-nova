from __future__ import annotations

import io
import uuid
from datetime import datetime, timedelta, timezone

import qrcode

from app.extensions import db
from app.models.exams import Exam, ExamQuestion, QuestionBankItem, QuestionOption
from app.models.offline import ExamHall, HallSeat, SeatAssignment
from app.models.ops import AuditLog
from app.services.collusion import ResponseBundle, analyze_collusion_pairs
from app.services.hall_rules import (
    DetectionBox,
    HallRuleState,
    HeadTurnObservation,
    SeatZone,
    WristObservation,
    evaluate_hall_frame,
)
from app.services.hall_worker import resolve_capture_source
from app.services.paper_generator import (
    ensure_four_paper_versions,
    get_or_create_trace_code,
    render_paper_pdf,
    seat_set_index,
    seat_set_label,
)
from app.services.qr_attendance import (
    decode_qr_from_image_bytes,
    record_manual_attendance,
    sign_attendance_token,
    verify_and_record_qr_attendance,
)
from tests.conftest import extract_csrf, login_as, logout


def test_four_set_neighbor_invariant_across_grid_sizes():
    for rows, cols in [(1, 1), (1, 5), (5, 1), (2, 2), (3, 3), (4, 7), (5, 5), (8, 9)]:
        grid = [[seat_set_index(r, c) for c in range(cols)] for r in range(rows)]
        for r in range(rows):
            for c in range(cols):
                assert 0 <= grid[r][c] <= 3
                assert grid[r][c] == 2 * (r % 2) + (c % 2)
                for dr in (-1, 0, 1):
                    for dc in (-1, 0, 1):
                        if dr == 0 and dc == 0:
                            continue
                        nr, nc = r + dr, c + dc
                        if 0 <= nr < rows and 0 <= nc < cols:
                            assert grid[r][c] != grid[nr][nc], f"Neighbor collision at ({r},{c}) vs ({nr},{nc}) in {rows}x{cols}"


def test_paper_pdf_trace_code_and_authorization(app, client, seed_users):
    with app.app_context():
        q = QuestionBankItem(
            subject_id=seed_users["sub1_id"],
            created_by_id=seed_users["t1_id"],
            question_type="mcq_single",
            prompt_text="Which protocol secures HTTP?",
            marks=2.0,
        )
        db.session.add(q)
        db.session.flush()
        db.session.add_all([
            QuestionOption(question_id=q.id, option_key=uuid.uuid4().hex, text="TLS", is_correct=True, sort_order=0),
            QuestionOption(question_id=q.id, option_key=uuid.uuid4().hex, text="FTP", is_correct=False, sort_order=1),
        ])
        exam = Exam(
            code="OFF-1",
            title="Offline Security Paper",
            subject_id=seed_users["sub1_id"],
            class_id=seed_users["cls1_id"],
            created_by_id=seed_users["t1_id"],
            mode="offline",
            status="published",
            duration_minutes=60,
        )
        hall = ExamHall(code="H1", name="Hall 1", rows=2, cols=2, capacity=4)
        db.session.add_all([exam, hall])
        db.session.flush()
        seat = HallSeat(hall_id=hall.id, row_index=0, col_index=1, seat_label="R1C2")
        db.session.add(seat)
        db.session.flush()
        db.session.add(ExamQuestion(exam_id=exam.id, question_id=q.id))
        sa = SeatAssignment(exam_id=exam.id, hall_id=hall.id, seat_id=seat.id, student_user_id=seed_users["s1_id"], paper_set_label=seat_set_label(0, 1))
        db.session.add(sa)
        db.session.commit()

        pvs = ensure_four_paper_versions(exam, created_by_id=seed_users["t1_id"])
        assert set(pvs.keys()) == {"A", "B", "C", "D"}
        tc = get_or_create_trace_code(sa, pvs["B"])
        db.session.commit()
        pdf = render_paper_pdf(exam=exam, hall=hall, seat=seat, student_name="Student One", student_roll="R001", paper_version=pvs["B"], trace_code=tc.trace_code)
        assert pdf.startswith(b"%PDF")
        assert b"is_correct" not in pdf
        trace_str = tc.trace_code
        tc_id = tc.id

    # Student blocked from trace lookup and PDF download
    login_as(client, "stu1")
    assert client.get("/halls/trace").status_code == 403
    assert client.get(f"/halls/paper/{tc_id}/pdf").status_code == 403
    logout(client)

    # Teacher 1 can trace code & lookup is audited
    login_as(client, "teacher1")
    tok = extract_csrf(client.get("/halls/trace").data)
    r = client.post("/halls/trace", data={"csrf_token": tok, "trace_code": trace_str})
    assert r.status_code == 200
    assert trace_str.encode() in r.data
    assert b"Student One" in r.data
    with app.app_context():
        assert AuditLog.query.filter_by(action="paper.trace_lookup").count() == 1


def test_collusion_analyzer_stable_option_ids():
    # 6 objective questions with stable option keys
    qs = []
    keys = []
    for i in range(6):
        k_right, k_w1, k_w2 = f"r{i}", f"w1_{i}", f"w2_{i}"
        keys.append((k_right, k_w1, k_w2))
        qs.append({
            "question_id": i + 1,
            "question_type": "mcq_single",
            "prompt_text": f"Q{i+1}",
            "options": [
                {"option_key": k_right, "text": "Right", "is_correct": True},
                {"option_key": k_w1, "text": "Wrong1", "is_correct": False},
                {"option_key": k_w2, "text": "Wrong2", "is_correct": False},
            ],
        })
    snap = {"questions": qs}

    # Qualifying pair A & B: 4 same wrong out of 5 both-wrong (80% >= 75%, 4 >= 4)
    a = ResponseBundle(1, "A", "R1", 10, "A", {1: (keys[0][1],), 2: (keys[1][1],), 3: (keys[2][1],), 4: (keys[3][1],), 5: (keys[4][1],), 6: (keys[5][0],)}, 0, 0, "R1C1")
    b = ResponseBundle(2, "B", "R2", 10, "B", {1: (keys[0][1],), 2: (keys[1][1],), 3: (keys[2][1],), 4: (keys[3][1],), 5: (keys[4][2],), 6: (keys[5][0],)}, 0, 1, "R1C2")
    # Non-qualifying C: only 2 same wrong out of 5 both-wrong (40%)
    c = ResponseBundle(3, "C", "R3", 10, "C", {1: (keys[0][1],), 2: (keys[1][1],), 3: (keys[2][2],), 4: (keys[3][2],), 5: (keys[4][2],), 6: (keys[5][0],)}, 1, 0, "R2C1")
    # Incompatible version D (exam_version_id=99) must NOT be compared
    d = ResponseBundle(4, "D", "R4", 99, "A", a.selected_by_qid, 1, 1, "R2C2")

    flagged = analyze_collusion_pairs(snap, [a, b, c, d])
    assert len(flagged) == 1
    pair = flagged[0]
    assert {pair.student_a_id, pair.student_b_id} == {1, 2}
    assert pair.shared_same_wrong == 4
    assert pair.both_wrong == 5
    assert pair.seat_distance == 1.0


def test_hall_pure_rule_functions_synthetic():
    z1 = SeatZone(1, "R1C1", 0, 0, ((0.0, 0.0), (0.4, 0.0), (0.4, 0.4), (0.0, 0.4)), assigned_student_id=101)
    z2 = SeatZone(2, "R1C2", 0, 1, ((0.5, 0.0), (0.9, 0.0), (0.9, 0.4), (0.5, 0.4)), assigned_student_id=102)
    zones = [z1, z2]

    # Phone inside z1 + extra person outside zones
    ev, st = evaluate_hall_frame(
        timestamp=0.0,
        zones=zones,
        detections=[
            DetectionBox("cell phone", 0.72, 0.1, 0.1, 0.2, 0.2),
            DetectionBox("person", 0.90, 0.42, 0.7, 0.48, 0.9),
            DetectionBox("person", 0.90, 0.55, 0.1, 0.75, 0.3),  # z2 occupied
        ],
    )
    types = {e.event_type for e in ev}
    assert "hall_phone_in_zone" in types
    assert "hall_extra_person" in types

    # z1 empty > 10s
    ev2, st = evaluate_hall_frame(timestamp=12.0, zones=zones, detections=[DetectionBox("person", 0.9, 0.55, 0.1, 0.75, 0.3)], state=st)
    assert any(e.event_type == "hall_seat_empty" and e.seat_id == 1 for e in ev2)

    # 3 head turns in 60s
    st2 = HallRuleState()
    for t in (1.0, 20.0, 45.0):
        ev_ht, st2 = evaluate_hall_frame(timestamp=t, zones=zones, detections=[], head_turns=[HeadTurnObservation(1, "right", t)], state=st2)
    assert any(e.event_type == "hall_repeated_head_turn" for e in ev_ht)

    # Arm reaching into z2 for > 2s
    st3 = HallRuleState()
    _, st3 = evaluate_hall_frame(timestamp=0.0, zones=zones, detections=[], wrists=[WristObservation(1, 0.6, 0.2, 0.0)], state=st3)
    ev_arm, _ = evaluate_hall_frame(timestamp=3.0, zones=zones, detections=[], wrists=[WristObservation(1, 0.6, 0.2, 3.0)], state=st3)
    assert any(e.event_type == "hall_arm_reach" for e in ev_arm)


def test_qr_attendance_decode_replay_and_video_fixture_guard(app, seed_users, tmp_path):
    with app.app_context():
        exam = Exam(
            code="QR-1",
            title="QR Exam",
            subject_id=seed_users["sub1_id"],
            class_id=seed_users["cls1_id"],
            created_by_id=seed_users["t1_id"],
            mode="offline",
            status="active",
            duration_minutes=60,
        )
        hall = ExamHall(code="H2", name="Hall 2", rows=2, cols=2, capacity=4)
        db.session.add_all([exam, hall])
        db.session.flush()
        seat = HallSeat(hall_id=hall.id, row_index=0, col_index=0, seat_label="R1C1")
        db.session.add(seat)
        db.session.flush()
        sa = SeatAssignment(exam_id=exam.id, hall_id=hall.id, seat_id=seat.id, student_user_id=seed_users["s1_id"], paper_set_label="A")
        db.session.add(sa)
        db.session.commit()

        token = sign_attendance_token(sa)
        # Render QR to PNG and decode via OpenCV
        buf = io.BytesIO()
        qrcode.make(token).save(buf, format="PNG")
        decoded = decode_qr_from_image_bytes(buf.getvalue())
        assert decoded and decoded[0] == token

        # First scan succeeds
        ok, _, _ = verify_and_record_qr_attendance(token, expected_exam_id=exam.id, recorded_by_id=seed_users["t1_id"])
        db.session.commit()
        assert ok is True

        # Replay/duplicate rejected
        ok2, msg2, _ = verify_and_record_qr_attendance(token, expected_exam_id=exam.id, recorded_by_id=seed_users["t1_id"])
        assert ok2 is False and "Duplicate" in msg2

        # Tampered token rejected
        ok3, _, _ = verify_and_record_qr_attendance(token + "X", expected_exam_id=exam.id, recorded_by_id=seed_users["t1_id"])
        assert ok3 is False

        # Manual fallback works for student 2
        ok_m, _, _ = record_manual_attendance(exam_id=exam.id, student_user_id=seed_users["s2_id"], recorded_by_id=seed_users["t1_id"])
        assert ok_m is True

    # Traversal blocked for video fixtures
    src, err = resolve_capture_source("video_file", "../secret.mp4", str(tmp_path))
    assert src is None and err
