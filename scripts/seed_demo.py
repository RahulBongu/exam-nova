"""Development-only demo seed for Smart ExamGuard.

Creates:
  - 1 Admin account
  - 2 Teacher accounts (1 regular teacher, 1 invigilator-only)
  - 6 fictional Students
  - Department, class, subjects, enrollments, teacher & invigilator assignments
  - 15-question exam (single MCQ, multi-select, true/false, short answer, long answer)
  - Sample hall (3x3 = 9 seats), seating assignments, 4 paper versions, trace codes
  - Sample camera fixture metadata (simulated AVI generated locally if missing)
  - Sample incidents (needs_review, false_positive, escalated)
  - 1 deliberately constructed qualifying collusion pair (>=4 shared wrong & >=75% of both-wrong)

REFUSES to execute when EXAMGUARD_ENV=production.
"""

from __future__ import annotations

import json
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cv2
import numpy as np

from app import create_app
from app.extensions import db
from app.models.academics import (
    AcademicClass,
    Department,
    StudentEnrollment,
    Subject,
    TeacherAssignment,
)
from app.models.exams import (
    AttemptAnswer,
    Exam,
    ExamAssignment,
    ExamAttempt,
    ExamQuestion,
    QuestionBankItem,
    QuestionOption,
    Result,
)
from app.models.monitoring import Incident, IncidentEvent, IncidentReview, ProctoringEvent
from app.models.offline import (
    CameraSource,
    ExamHall,
    HallSeat,
    InvigilatorAssignment,
    SeatAssignment,
)
from app.models.ops import Announcement, Notification, SupportMessage, SupportTicket
from app.models.users import StudentProfile, TeacherProfile, User
from app.services.audit import log_audit
from app.services.exam_engine import (
    generate_deterministic_layout,
    get_or_create_exam_version,
    grade_attempt,
    strip_answer_keys,
)
from app.services.paper_generator import (
    ensure_four_paper_versions,
    get_or_create_trace_code,
    seat_set_label,
)


def _create_simulated_video_fixture(fixtures_dir: Path, filename: str = "demo_hall_fixture.avi") -> str:
    fixtures_dir.mkdir(parents=True, exist_ok=True)
    path = fixtures_dir / filename
    if path.is_file() and path.stat().st_size > 1000:
        return filename
    w, h = 640, 360
    fourcc = cv2.VideoWriter_fourcc(*"MJPG")
    writer = cv2.VideoWriter(str(path), fourcc, 2.0, (w, h))
    for i in range(12):
        frame = np.full((h, w, 3), (240, 244, 248), dtype=np.uint8)
        cv2.putText(frame, "SMART EXAMGUARD - SIMULATED TEST FIXTURE", (30, 44), cv2.FONT_HERSHEY_SIMPLEX, 0.72, (15, 23, 42), 2)
        cv2.putText(frame, f"Not real CCTV footage  |  Frame {i+1}/12", (30, 76), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (71, 85, 105), 1)
        # Draw 3x2 desk grid outline
        for r in range(2):
            for c in range(3):
                x1, y1 = 60 + c * 180, 110 + r * 115
                cv2.rectangle(frame, (x1, y1), (x1 + 130, y1 + 80), (148, 163, 184), 2)
                cv2.putText(frame, f"R{r+1}C{c+1}", (x1 + 8, y1 + 22), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (51, 65, 85), 1)
        writer.write(frame)
    writer.release()
    return filename


def seed_demo(app=None) -> dict:
    if os.environ.get("EXAMGUARD_ENV", "development").strip().lower() == "production":
        raise RuntimeError("Demo seed is strictly forbidden in production mode.")

    app = app or create_app()
    if not app.config.get("ALLOW_DEMO_SEED", False):
        raise RuntimeError("ALLOW_DEMO_SEED is disabled for this configuration.")

    with app.app_context():
        db.create_all()
        if User.query.filter_by(username="demo_admin").first():
            return {"status": "already_seeded"}

        dev_password = os.environ.get("DEMO_SEED_PASSWORD", "ChangeMe!2026")

        # Department, class, subjects
        dept = Department(code="CSE", name="Computer Science & Engineering", description="Demo department")
        db.session.add(dept)
        db.session.flush()

        cls_a = AcademicClass(department_id=dept.id, code="CSE-3A", name="B.Tech CSE Sem 3A", semester="Sem 3", academic_year="2026-27")
        cls_b = AcademicClass(department_id=dept.id, code="CSE-3B", name="B.Tech CSE Sem 3B", semester="Sem 3", academic_year="2026-27")
        subj_ds = Subject(department_id=dept.id, code="CS301", name="Data Structures & Algorithms", credits=4)
        subj_db = Subject(department_id=dept.id, code="CS302", name="Database Systems", credits=3)
        db.session.add_all([cls_a, cls_b, subj_ds, subj_db])
        db.session.flush()

        # 1 Admin
        admin = User(
            username="demo_admin",
            email="admin@demo.examguard.local",
            full_name="Asha Nair (Demo Admin)",
            role="admin",
            must_change_password=True,
            is_demo=True,
        )
        admin.set_password(dev_password)

        # 2 Teachers
        t1 = User(
            username="demo_teacher",
            email="teacher1@demo.examguard.local",
            full_name="Dr. Vikram Rao (Demo Teacher)",
            role="teacher",
            must_change_password=True,
            is_demo=True,
        )
        t1.set_password(dev_password)

        t2 = User(
            username="demo_invigilator",
            email="teacher2@demo.examguard.local",
            full_name="Meera Kulkarni (Demo Invigilator)",
            role="teacher",
            must_change_password=True,
            is_demo=True,
        )
        t2.set_password(dev_password)

        db.session.add_all([admin, t1, t2])
        db.session.flush()

        db.session.add(TeacherProfile(user_id=t1.id, employee_code="EMP-101", department_id=dept.id, designation="Associate Professor", is_invigilator_only=False))
        db.session.add(TeacherProfile(user_id=t2.id, employee_code="EMP-102", department_id=dept.id, designation="Lab Invigilator", is_invigilator_only=True))
        db.session.add(TeacherAssignment(teacher_user_id=t1.id, class_id=cls_a.id, subject_id=subj_ds.id))
        db.session.add(TeacherAssignment(teacher_user_id=t2.id, class_id=cls_b.id, subject_id=subj_db.id))

        # 6 fictional students
        fictional = [
            ("student1", "Ananya Sharma", "CSE26001"),
            ("student2", "Rohan Verma", "CSE26002"),
            ("student3", "Priya Menon", "CSE26003"),
            ("student4", "Karthik Iyer", "CSE26004"),
            ("student5", "Neha Patel", "CSE26005"),
            ("student6", "Siddharth Das", "CSE26006"),
        ]
        students: list[User] = []
        for uname, fname, roll in fictional:
            u = User(
                username=uname,
                email=f"{uname}@demo.examguard.local",
                full_name=fname,
                role="student",
                must_change_password=True,
                is_demo=True,
            )
            u.set_password(dev_password)
            db.session.add(u)
            db.session.flush()
            db.session.add(StudentProfile(user_id=u.id, roll_number=roll, department_id=dept.id, class_id=cls_a.id, guardian_contact="demo-guardian@example.invalid"))
            db.session.add(StudentEnrollment(student_user_id=u.id, class_id=cls_a.id))
            students.append(u)

        # 15-question exam (12 objective + 1 multi + 1 short + 1 long)
        q_specs = [
            ("mcq_single", "Complexity", "What is the average time complexity of binary search on a sorted array of size n?", ["O(log n)", "O(n)", "O(n log n)", "O(1)"], [0]),
            ("mcq_single", "Stacks", "Which data structure follows the Last-In, First-Out (LIFO) principle?", ["Queue", "Stack", "Heap", "Graph"], [1]),
            ("mcq_single", "Trees", "In a binary search tree, an in-order traversal visits nodes in which order?", ["Pre-order", "Random order", "Sorted ascending order", "Level order"], [2]),
            ("mcq_single", "Sorting", "Which sorting algorithm guarantees O(n log n) worst-case time complexity?", ["Bubble sort", "Insertion sort", "Quick sort", "Merge sort"], [3]),
            ("mcq_single", "Queues", "Which structure is used internally by breadth-first search (BFS)?", ["Queue", "Stack", "Trie", "Disjoint set"], [0]),
            ("mcq_single", "Hashing", "What is the primary purpose of a hash function in a hash table?", ["Sort elements", "Map keys to bucket indices", "Compress disk blocks", "Encrypt passwords"], [1]),
            ("mcq_single", "Graphs", "Which algorithm finds shortest paths from a single source with non-negative edge weights?", ["Kruskal's", "Prim's", "Dijkstra's", "Floyd-Warshall"], [2]),
            ("mcq_single", "Heaps", "In a min-heap, the smallest element is always stored at which position?", ["Last leaf", "Middle index", "Right child of root", "Root"], [3]),
            ("mcq_single", "Arrays", "What is the time complexity of accessing an array element by index?", ["O(1)", "O(log n)", "O(n)", "O(n^2)"], [0]),
            ("mcq_single", "Linked Lists", "Inserting at the head of a singly linked list takes what time?", ["O(n)", "O(1)", "O(log n)", "O(n log n)"], [1]),
            ("mcq_single", "Recursion", "Every valid recursive function requires at least one of the following:", ["Global variable", "Hash map", "Base case", "Loop counter"], [2]),
            ("true_false", "Trees", "Every complete binary tree with n nodes has height O(log n).", ["True", "False"], [0]),
            ("mcq_multi", "Graphs", "Select ALL algorithms that compute a Minimum Spanning Tree (MST).", ["Kruskal's algorithm", "Prim's algorithm", "Binary search", "Bubble sort"], [0, 1]),
            ("short_answer", "Complexity", "Briefly explain the difference between a stack overflow and a heap exhaustion error.", [], []),
            ("long_answer", "Design", "Describe how you would combine a hash map and a doubly linked list to implement an O(1) LRU cache.", [], []),
        ]
        created_qs: list[QuestionBankItem] = []
        for idx, (qtype, topic, prompt, opts, correct_idxs) in enumerate(q_specs):
            marks = 5.0 if qtype == "long_answer" else (3.0 if qtype == "short_answer" else 2.0)
            q = QuestionBankItem(
                subject_id=subj_ds.id,
                created_by_id=t1.id,
                question_type=qtype,
                topic=topic,
                prompt_text=prompt,
                marks=marks,
                negative_marks=0.5 if qtype in ("mcq_single", "true_false") else 0.0,
                allow_option_shuffle=(qtype in ("mcq_single", "mcq_multi")),
            )
            db.session.add(q)
            db.session.flush()
            for oi, text in enumerate(opts):
                db.session.add(
                    QuestionOption(
                        question_id=q.id,
                        option_key=uuid.uuid4().hex,
                        text=text,
                        is_correct=(oi in correct_idxs),
                        sort_order=oi,
                    )
                )
            created_qs.append(q)

        now = datetime.now(timezone.utc)
        exam = Exam(
            code="CS301-DEMO",
            title="CS301 Midterm Assessment (Demo)",
            instructions="Answer all 15 questions. Monitoring events are review-only observations.",
            subject_id=subj_ds.id,
            class_id=cls_a.id,
            created_by_id=t1.id,
            mode="hybrid",
            status="active",
            starts_at=now - timedelta(hours=1),
            ends_at=now + timedelta(days=30),
            duration_minutes=45,
            max_marks=sum(q.marks for q in created_qs),
            pass_marks=14.0,
            negative_marking_enabled=False,
            shuffle_questions=True,
            shuffle_options=True,
            monitoring_enabled=True,
            require_webcam=True,
            require_fullscreen=True,
        )
        db.session.add(exam)
        db.session.flush()

        for i, q in enumerate(created_qs):
            db.session.add(ExamQuestion(exam_id=exam.id, question_id=q.id, sort_order=i))
        for st in students:
            db.session.add(ExamAssignment(exam_id=exam.id, student_user_id=st.id, is_eligible=True))
        db.session.flush()

        # Snapshot canonical exam version + 4 paper sets
        exam_ver = get_or_create_exam_version(exam, created_by_id=t1.id, set_label="CANONICAL-V1")
        snap = json.loads(exam_ver.snapshot_json)

        # Hall (3x3 = 9 seats), invigilator, simulated camera fixture
        hall = ExamHall(code="HALL-A", name="Demo Auditorium A", building="Academic Block 1", rows=3, cols=3, capacity=9)
        db.session.add(hall)
        db.session.flush()
        seats = []
        for r in range(3):
            for c in range(3):
                seat = HallSeat(
                    hall_id=hall.id,
                    row_index=r,
                    col_index=c,
                    seat_label=f"R{r+1}C{c+1}",
                    zone_polygon_json=json.dumps([[0.05 + c * 0.3, 0.08 + r * 0.28], [0.30 + c * 0.3, 0.08 + r * 0.28], [0.30 + c * 0.3, 0.32 + r * 0.28], [0.05 + c * 0.3, 0.32 + r * 0.28]]),
                )
                db.session.add(seat)
                seats.append(seat)
        db.session.flush()

        db.session.add(InvigilatorAssignment(exam_id=exam.id, hall_id=hall.id, teacher_user_id=t2.id, can_manage_cameras=True))
        fixture_name = _create_simulated_video_fixture(Path(app.config["VIDEO_FIXTURES_DIR"]))
        db.session.add(
            CameraSource(
                name="Hall A Simulated Test Fixture",
                hall_id=hall.id,
                source_type="video_file",
                source_uri=fixture_name,
                fps_target=2.0,
                is_simulated_fixture=True,
                last_status="disconnected",
            )
        )

        # Seat all 6 students + generate 4 paper versions + trace codes
        pvs = ensure_four_paper_versions(exam, created_by_id=t1.id)
        for idx, st in enumerate(students):
            seat = seats[idx]
            lbl = seat_set_label(seat.row_index, seat.col_index)
            sa = SeatAssignment(exam_id=exam.id, hall_id=hall.id, seat_id=seat.id, student_user_id=st.id, paper_set_label=lbl)
            db.session.add(sa)
            db.session.flush()
            get_or_create_trace_code(sa, pvs[lbl])

        # Deliberately construct 1 qualifying collusion pair (student1 & student2):
        # 5 identical wrong answers out of 6 shared wrong (83.3% >= 75%, 5 >= 4) using stable option_key IDs!
        # Also give student3 normal distinct answers (non-qualifying).
        obj_qs = [q for q in snap["questions"] if q["question_type"] in ("mcq_single", "true_false")]
        for st_idx, st in enumerate(students[:3]):
            layout = strip_answer_keys(generate_deterministic_layout(snap, seed=f"demo-att:{exam.id}:{st.id}"))
            att = ExamAttempt(
                exam_id=exam.id,
                student_user_id=st.id,
                exam_version_id=exam_ver.id,
                paper_seed=f"demo-att:{st.username}",
                layout_json=json.dumps(layout),
                status="submitted",
                started_at=now - timedelta(minutes=40),
                deadline_at=now + timedelta(minutes=5),
                submitted_at=now - timedelta(minutes=5),
                submission_source="manual",
                consent_accepted_at=now - timedelta(minutes=41),
            )
            db.session.add(att)
            db.session.flush()
            for qi, q_snap in enumerate(obj_qs):
                wrong_opts = [o["option_key"] for o in q_snap["options"] if not o["is_correct"]]
                right_opts = [o["option_key"] for o in q_snap["options"] if o["is_correct"]]
                if st_idx in (0, 1):
                    # First 5 objective Qs: BOTH choose identical wrong_opts[0]
                    if qi < 5:
                        picked = [wrong_opts[0]]
                    elif qi == 5 and len(wrong_opts) > 1:
                        picked = [wrong_opts[0] if st_idx == 0 else wrong_opts[1]]
                    else:
                        picked = right_opts
                else:
                    picked = right_opts if qi % 2 == 0 else [wrong_opts[-1]]
                db.session.add(
                    AttemptAnswer(
                        attempt_id=att.id,
                        question_id=q_snap["question_id"],
                        selected_option_keys_json=json.dumps(picked),
                    )
                )
            grade_attempt(att)

        # Sample review incidents
        ev1 = ProctoringEvent(
            exam_id=exam.id,
            student_user_id=students[0].id,
            event_type="tab_hidden",
            source="browser",
            severity="medium",
            summary="Exam tab hidden or window unfocused (needs review) — Demo event",
            threshold_info="Immediate visibilitychange / blur event",
        )
        ev2 = ProctoringEvent(
            exam_id=exam.id,
            student_user_id=students[2].id,
            event_type="head_turned",
            source="webcam_cv",
            severity="low",
            summary="Sustained head turn or downward gaze (needs review) — Demo event",
            threshold_info="Yaw > 30 deg for > 4s",
        )
        ev3 = ProctoringEvent(
            exam_id=exam.id,
            student_user_id=students[3].id,
            hall_id=hall.id,
            seat_id=seats[3].id,
            event_type="manual_observation",
            source="manual",
            severity="medium",
            summary="Student reported brief desk lamp glare (needs review)",
        )
        db.session.add_all([ev1, ev2, ev3])
        db.session.flush()

        i1 = Incident(incident_code="INC-DEMO-101", exam_id=exam.id, student_user_id=students[0].id, status="needs_review", priority="medium", title="Exam tab hidden or window unfocused (needs review)")
        i2 = Incident(incident_code="INC-DEMO-102", exam_id=exam.id, student_user_id=students[2].id, status="false_positive", priority="low", title="Sustained head turn (needs review)", resolution_reason="Student was reading printed scratch paper allowed by exam rules")
        i3 = Incident(incident_code="INC-DEMO-103", exam_id=exam.id, student_user_id=students[3].id, hall_id=hall.id, seat_id=seats[3].id, status="under_review", priority="medium", title="Manual hall observation (needs review)", student_notice="Please share any technical note about your seating lighting if relevant.")
        db.session.add_all([i1, i2, i3])
        db.session.flush()
        db.session.add_all([
            IncidentEvent(incident_id=i1.id, event_id=ev1.id),
            IncidentEvent(incident_id=i2.id, event_id=ev2.id),
            IncidentEvent(incident_id=i3.id, event_id=ev3.id),
            IncidentReview(incident_id=i2.id, reviewer_user_id=t1.id, from_status="needs_review", to_status="false_positive", note="Verified as innocent reading movement."),
        ])

        db.session.add(Announcement(title="Welcome to Demo Term", body="This database contains fictional demo records only. Seeded accounts prompt a password change on first login.", audience_role="all", created_by_id=admin.id))
        db.session.add(Notification(user_id=students[0].id, category="info", title="Exam assigned", body="CS301 Midterm Assessment (Demo) is ready for preflight check."))
        tkt = SupportTicket(ticket_code="TKT-DEMO01", created_by_id=students[3].id, exam_id=exam.id, category="camera", subject="Webcam brightness question", status="open")
        db.session.add(tkt)
        db.session.flush()
        db.session.add(SupportMessage(ticket_id=tkt.id, sender_id=students[3].id, body="My desk lamp caused slight glare during the device check. Is that fine?"))

        log_audit("system.demo_seeded", "Seeded development-only demo dataset", actor_user_id=admin.id, actor_role="admin")
        db.session.commit()
        return {"status": "seeded", "exam_code": exam.code, "hall_code": hall.code}


if __name__ == "__main__":
    res = seed_demo()
    print("Demo seed result:", res)
