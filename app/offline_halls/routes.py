from __future__ import annotations

import json
import secrets

from flask import (
    Response,
    abort,
    current_app,
    flash,
    jsonify,
    redirect,
    render_template,
    request,
    url_for,
)
from flask_login import current_user

from app.extensions import db
from app.models.academics import StudentEnrollment
from app.models.exams import Exam, ExamAssignment
from app.models.monitoring import Incident, IncidentEvent, ProctoringEvent
from app.models.offline import (
    AttendanceRecord,
    CameraSource,
    ExamHall,
    HallSeat,
    InvigilatorAssignment,
    PaperTraceCode,
    PaperVersion,
    SeatAssignment,
)
from app.models.users import User, utcnow
from app.offline_halls import bp
from app.services.audit import log_audit
from app.services.evidence_storage import save_evidence_bytes
from app.services.hall_rules import SeatZone
from app.services.hall_worker import HallStreamWorker, hall_worker_manager
from app.services.paper_generator import (
    ensure_four_paper_versions,
    get_or_create_trace_code,
    render_paper_pdf,
    render_seating_chart_pdf,
    seat_set_label,
)
from app.services.qr_attendance import (
    decode_qr_from_image_bytes,
    make_qr_png_data_uri,
    record_manual_attendance,
    sign_attendance_token,
    verify_and_record_qr_attendance,
)
from app.services.security import (
    can_manage_camera_for_hall,
    can_monitor_exam,
    can_monitor_hall,
    get_exam_for_monitor_or_404,
    roles_required,
    teacher_exam_ids,
)


def _allowed_halls_for_user(user: User) -> list[ExamHall]:
    if user.is_admin:
        return ExamHall.query.order_by(ExamHall.code).all()
    invigs = InvigilatorAssignment.query.filter_by(teacher_user_id=user.id).all()
    hids = {i.hall_id for i in invigs if i.hall_id is not None}
    # Teachers who manage exams can see halls when setting up offline exams
    if not hids and user.teacher_profile and not user.teacher_profile.is_invigilator_only:
        return ExamHall.query.filter_by(is_active=True).order_by(ExamHall.code).all()
    return ExamHall.query.filter(ExamHall.id.in_(hids or {-1})).order_by(ExamHall.code).all()


@bp.route("/")
@roles_required("admin", "teacher")
def index():
    halls = _allowed_halls_for_user(current_user)
    if current_user.is_admin:
        exams = Exam.query.order_by(Exam.created_at.desc()).all()
    else:
        eids = teacher_exam_ids(current_user)
        exams = Exam.query.filter(Exam.id.in_(eids or {-1})).order_by(Exam.created_at.desc()).all()
    return render_template("halls/index.html", halls=halls, exams=exams)


@bp.route("/exam/<int:exam_id>/hall/<int:hall_id>", methods=["GET", "POST"])
@roles_required("admin", "teacher")
def seating_and_papers(exam_id: int, hall_id: int):
    exam = get_exam_for_monitor_or_404(current_user, exam_id)
    hall = ExamHall.query.get_or_404(hall_id)
    if not can_monitor_hall(current_user, hall.id, exam.id) and not current_user.is_admin:
        abort(403)

    if request.method == "POST":
        action = request.form.get("action")
        if action == "auto_seat":
            assigned = [a.student_user_id for a in ExamAssignment.query.filter_by(exam_id=exam.id).all()]
            if not assigned:
                assigned = [e.student_user_id for e in StudentEnrollment.query.filter_by(class_id=exam.class_id).all()]
            seats = [s for s in hall.seats if s.is_usable]
            placed = 0
            for idx, sid in enumerate(assigned):
                if idx >= len(seats):
                    break
                if SeatAssignment.query.filter_by(exam_id=exam.id, student_user_id=sid).first():
                    continue
                seat = seats[idx]
                if SeatAssignment.query.filter_by(exam_id=exam.id, seat_id=seat.id).first():
                    continue
                lbl = seat_set_label(seat.row_index, seat.col_index)
                db.session.add(
                    SeatAssignment(
                        exam_id=exam.id,
                        hall_id=hall.id,
                        seat_id=seat.id,
                        student_user_id=sid,
                        paper_set_label=lbl,
                    )
                )
                placed += 1
            log_audit("hall.auto_seat", f"Auto-seated {placed} students in hall {hall.code} for exam #{exam.id}")
            db.session.commit()
            flash(f"Assigned {placed} student(s) to seats using the 2x2 A/B/C/D set pattern.", "success")
        elif action == "assign_single":
            seat_id = request.form.get("seat_id", type=int)
            sid = request.form.get("student_user_id", type=int)
            seat = HallSeat.query.filter_by(id=seat_id, hall_id=hall.id).first_or_404()
            existing_s = SeatAssignment.query.filter_by(exam_id=exam.id, student_user_id=sid).first()
            if existing_s:
                db.session.delete(existing_s)
                db.session.flush()
            existing_seat = SeatAssignment.query.filter_by(exam_id=exam.id, seat_id=seat.id).first()
            if existing_seat:
                db.session.delete(existing_seat)
                db.session.flush()
            lbl = seat_set_label(seat.row_index, seat.col_index)
            db.session.add(
                SeatAssignment(
                    exam_id=exam.id,
                    hall_id=hall.id,
                    seat_id=seat.id,
                    student_user_id=sid,
                    paper_set_label=lbl,
                )
            )
            db.session.commit()
            flash(f"Assigned seat {seat.seat_label} (Set {lbl}).", "success")
        elif action == "save_zone":
            seat_id = request.form.get("seat_id", type=int)
            poly_text = (request.form.get("zone_polygon_json") or "").strip()
            seat = HallSeat.query.filter_by(id=seat_id, hall_id=hall.id).first_or_404()
            try:
                pts = json.loads(poly_text)
                if not isinstance(pts, list) or len(pts) < 3:
                    raise ValueError("Polygon needs at least 3 [x, y] points.")
                cleaned = [[max(0.0, min(1.0, float(p[0]))), max(0.0, min(1.0, float(p[1])))] for p in pts]
                seat.zone_polygon_json = json.dumps(cleaned)
                log_audit("hall.seat_zone_saved", f"Updated zone polygon for seat {seat.seat_label}")
                db.session.commit()
                flash(f"Zone saved for {seat.seat_label}.", "success")
            except Exception as exc:
                flash(f"Invalid polygon JSON: {exc}", "error")
        elif action == "generate_papers":
            if not exam.exam_questions:
                flash("Attach questions to the exam before generating paper sets.", "error")
                return redirect(url_for("halls.seating_and_papers", exam_id=exam.id, hall_id=hall.id))
            pvs = ensure_four_paper_versions(exam, created_by_id=current_user.id)
            sas = SeatAssignment.query.filter_by(exam_id=exam.id, hall_id=hall.id).all()
            created_codes = 0
            for sa in sas:
                lbl = seat_set_label(sa.seat.row_index, sa.seat.col_index)
                sa.paper_set_label = lbl
                get_or_create_trace_code(sa, pvs[lbl])
                created_codes += 1
            log_audit("hall.papers_generated", f"Generated 4 paper sets & {created_codes} trace codes for exam #{exam.id}")
            db.session.commit()
            flash(f"Generated Sets A/B/C/D and trace codes for {created_codes} occupied seat(s).", "success")
        return redirect(url_for("halls.seating_and_papers", exam_id=exam.id, hall_id=hall.id))

    assignments = SeatAssignment.query.filter_by(exam_id=exam.id, hall_id=hall.id).all()
    by_coord = {(a.seat.row_index, a.seat.col_index): a for a in assignments}
    seat_by_coord = {(s.row_index, s.col_index): s for s in hall.seats}
    grid = []
    for r in range(hall.rows):
        row_items = []
        for c in range(hall.cols):
            seat = seat_by_coord.get((r, c))
            row_items.append(
                {
                    "row": r,
                    "col": c,
                    "seat": seat,
                    "set_label": seat_set_label(r, c),
                    "assignment": by_coord.get((r, c)),
                }
            )
        grid.append(row_items)

    trace_by_seat = {
        t.seat_id: t for t in PaperTraceCode.query.filter_by(exam_id=exam.id, hall_id=hall.id).all()
    }
    eligible_students = User.query.filter_by(role="student", is_active=True).order_by(User.full_name).all()
    cameras = CameraSource.query.filter_by(hall_id=hall.id).all()
    cam_statuses = {c.id: hall_worker_manager.get_status(c.id) for c in cameras}
    return render_template(
        "halls/seating.html",
        exam=exam,
        hall=hall,
        grid=grid,
        assignments=assignments,
        trace_by_seat=trace_by_seat,
        eligible_students=eligible_students,
        cameras=cameras,
        cam_statuses=cam_statuses,
        can_manage_cams=can_manage_camera_for_hall(current_user, hall.id),
    )


@bp.route("/exam/<int:exam_id>/hall/<int:hall_id>/chart.pdf")
@roles_required("admin", "teacher")
def seating_chart_pdf(exam_id: int, hall_id: int):
    exam = get_exam_for_monitor_or_404(current_user, exam_id)
    hall = ExamHall.query.get_or_404(hall_id)
    assignments = SeatAssignment.query.filter_by(exam_id=exam.id, hall_id=hall.id).all()
    pdf_bytes = render_seating_chart_pdf(exam, hall, assignments)
    log_audit("hall.seating_pdf_exported", f"Downloaded seating chart PDF for exam #{exam.id} hall {hall.code}", commit=True)
    return Response(
        pdf_bytes,
        mimetype="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=seating_{exam.code}_{hall.code}.pdf"},
    )


@bp.route("/paper/<int:trace_id>/pdf")
@roles_required("admin", "teacher")
def download_paper_pdf(trace_id: int):
    tc = PaperTraceCode.query.get_or_404(trace_id)
    if not can_monitor_exam(current_user, tc.exam):
        abort(404)
    student = tc.student
    roll = student.student_profile.roll_number if (student and student.student_profile) else (student.username if student else "UNASSIGNED")
    pdf_bytes = render_paper_pdf(
        exam=tc.exam,
        hall=tc.hall,
        seat=tc.seat,
        student_name=student.full_name if student else "Unassigned Seat",
        student_roll=roll,
        paper_version=tc.paper_version,
        trace_code=tc.trace_code,
    )
    log_audit("paper.pdf_downloaded", f"Downloaded paper PDF for trace code {tc.trace_code}", target_type="paper_trace_code", target_id=tc.id, commit=True)
    return Response(
        pdf_bytes,
        mimetype="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={tc.trace_code}.pdf"},
    )


@bp.route("/trace", methods=["GET", "POST"])
@roles_required("admin", "teacher")
def trace_lookup():
    result = None
    code_query = ""
    if request.method == "POST":
        code_query = (request.form.get("trace_code") or "").strip().upper()
        if code_query:
            tc = PaperTraceCode.query.filter_by(trace_code=code_query).first()
            if tc and (current_user.is_admin or can_monitor_exam(current_user, tc.exam)):
                result = tc
                log_audit(
                    "paper.trace_lookup",
                    f"Trace code lookup succeeded: {code_query}",
                    target_type="paper_trace_code",
                    target_id=tc.id,
                    commit=True,
                )
            else:
                log_audit(
                    "paper.trace_lookup_miss",
                    f"Trace code lookup missed or unauthorized: {code_query}",
                    commit=True,
                )
                flash("Trace code not found within your authorized scope.", "warning")
    return render_template("halls/trace.html", result=result, code_query=code_query)


@bp.route("/attendance/<int:exam_id>", methods=["GET", "POST"])
@roles_required("admin", "teacher")
def attendance(exam_id: int):
    exam = get_exam_for_monitor_or_404(current_user, exam_id)
    if request.method == "POST":
        action = request.form.get("action")
        event_kind = request.form.get("event_kind") or "check_in"
        if action == "qr_token":
            token = (request.form.get("qr_token") or "").strip()
            ok, msg, rec = verify_and_record_qr_attendance(
                token,
                expected_exam_id=exam.id,
                recorded_by_id=current_user.id,
                event_kind=event_kind,
            )
            if ok:
                log_audit("attendance.qr_verified", f"QR {event_kind} recorded for student #{rec.student_user_id} exam #{exam.id}")
                db.session.commit()
                flash(msg, "success")
            else:
                db.session.rollback()
                flash(msg, "warning")
        elif action == "qr_image":
            f = request.files.get("qr_image")
            if not f:
                flash("Upload an image containing a QR code.", "error")
            else:
                decoded = decode_qr_from_image_bytes(f.read())
                if not decoded:
                    flash("OpenCV could not detect a QR code in the uploaded image.", "warning")
                else:
                    ok, msg, rec = verify_and_record_qr_attendance(
                        decoded[0],
                        expected_exam_id=exam.id,
                        recorded_by_id=current_user.id,
                        event_kind=event_kind,
                    )
                    if ok:
                        log_audit("attendance.qr_image_verified", f"QR image {event_kind} for student #{rec.student_user_id}")
                        db.session.commit()
                        flash(msg, "success")
                    else:
                        db.session.rollback()
                        flash(msg, "warning")
        elif action == "manual":
            sid = request.form.get("student_user_id", type=int)
            sa = SeatAssignment.query.filter_by(exam_id=exam.id, student_user_id=sid).first()
            ok, msg, rec = record_manual_attendance(
                exam_id=exam.id,
                student_user_id=sid,
                recorded_by_id=current_user.id,
                hall_id=sa.hall_id if sa else None,
                seat_id=sa.seat_id if sa else None,
                event_kind=event_kind,
                notes=request.form.get("notes") or "",
            )
            if ok:
                log_audit("attendance.manual", f"Manual {event_kind} recorded for student #{sid} exam #{exam.id}")
                db.session.commit()
                flash(msg, "success")
            else:
                db.session.rollback()
                flash(msg, "warning")
        return redirect(url_for("halls.attendance", exam_id=exam.id))

    seat_assignments = SeatAssignment.query.filter_by(exam_id=exam.id).all()
    qr_cards = [
        {
            "sa": sa,
            "signed_token": sign_attendance_token(sa),
            "qr_uri": make_qr_png_data_uri(sign_attendance_token(sa)),
        }
        for sa in seat_assignments
    ]
    records = AttendanceRecord.query.filter_by(exam_id=exam.id).order_by(AttendanceRecord.recorded_at.desc()).all()
    assigned_students = [a.student for a in ExamAssignment.query.filter_by(exam_id=exam.id).all()]
    if not assigned_students:
        assigned_students = [sa.student for sa in seat_assignments]
    return render_template(
        "halls/attendance.html",
        exam=exam,
        qr_cards=qr_cards,
        records=records,
        assigned_students=assigned_students,
    )


@bp.route("/camera/<int:camera_id>/start", methods=["POST"])
@roles_required("admin", "teacher")
def start_camera(camera_id: int):
    cam = CameraSource.query.get_or_404(camera_id)
    if not can_manage_camera_for_hall(current_user, cam.hall_id):
        abort(403)
    exam_id = request.form.get("exam_id", type=int)

    zones: list[SeatZone] = []
    if cam.hall_id:
        sa_by_seat = {
            sa.seat_id: sa.student_user_id
            for sa in SeatAssignment.query.filter_by(hall_id=cam.hall_id, exam_id=exam_id).all()
        } if exam_id else {}
        for seat in HallSeat.query.filter_by(hall_id=cam.hall_id).all():
            if seat.zone_polygon_json:
                try:
                    pts = tuple((float(p[0]), float(p[1])) for p in json.loads(seat.zone_polygon_json))
                except Exception:
                    continue
                zones.append(
                    SeatZone(
                        seat_id=seat.id,
                        seat_label=seat.seat_label,
                        row_index=seat.row_index,
                        col_index=seat.col_index,
                        polygon=pts,
                        assigned_student_id=sa_by_seat.get(seat.id),
                    )
                )

    app_obj = current_app._get_current_object()

    def on_event(cand, jpeg_bytes, clip_bytes):
        if not exam_id:
            return
        with app_obj.app_context():
            ev_img = save_evidence_bytes(jpeg_bytes, "image/jpeg", source="hall_cv", exam_id=exam_id) if jpeg_bytes else None
            ev = ProctoringEvent(
                exam_id=exam_id,
                student_user_id=cand.student_user_id,
                hall_id=cam.hall_id,
                seat_id=cand.seat_id,
                event_type=cand.event_type,
                source="simulation" if cam.is_simulated_fixture else "hall_cv",
                severity=cand.priority,
                confidence=cand.confidence,
                summary=cand.summary,
                evidence_file_id=ev_img.id if ev_img else None,
            )
            db.session.add(ev)
            db.session.flush()
            inc = Incident(
                incident_code=f"INC-H-{exam_id}-{secrets.token_hex(3).upper()}",
                exam_id=exam_id,
                student_user_id=cand.student_user_id,
                hall_id=cam.hall_id,
                seat_id=cand.seat_id,
                status="needs_review",
                priority=cand.priority,
                title=cand.summary[:200],
            )
            db.session.add(inc)
            db.session.flush()
            db.session.add(IncidentEvent(incident_id=inc.id, event_id=ev.id))
            db.session.commit()

    worker = HallStreamWorker(
        camera_id=cam.id,
        source_type=cam.source_type,
        source_uri=cam.source_uri,
        fixtures_dir=current_app.config["VIDEO_FIXTURES_DIR"],
        zones=zones,
        fps_target=cam.fps_target,
        buffer_seconds=int(current_app.config.get("HALL_BUFFER_SECONDS", 10)),
        is_simulated=cam.is_simulated_fixture,
        on_event=on_event,
    )
    ok, msg = hall_worker_manager.start_worker(
        worker, max_concurrent=int(current_app.config.get("HALL_MAX_CONCURRENT_STREAMS", 2))
    )
    cam.last_status = "connecting" if ok else "error"
    cam.last_error = None if ok else msg
    log_audit("hall.camera_started", f"Camera {cam.name}: {msg}", target_type="camera", target_id=cam.id)
    db.session.commit()
    flash(msg, "info" if ok else "warning")
    return redirect(request.referrer or url_for("halls.index"))


@bp.route("/camera/<int:camera_id>/stop", methods=["POST"])
@roles_required("admin", "teacher")
def stop_camera(camera_id: int):
    cam = CameraSource.query.get_or_404(camera_id)
    if not can_manage_camera_for_hall(current_user, cam.hall_id):
        abort(403)
    hall_worker_manager.stop_worker(cam.id)
    cam.last_status = "disconnected"
    log_audit("hall.camera_stopped", f"Stopped camera {cam.name}", target_type="camera", target_id=cam.id)
    db.session.commit()
    flash(f"Stopped camera '{cam.name}'.", "info")
    return redirect(request.referrer or url_for("halls.index"))


@bp.route("/camera/<int:camera_id>/frame.jpg")
@roles_required("admin", "teacher")
def camera_frame(camera_id: int):
    cam = CameraSource.query.get_or_404(camera_id)
    if cam.hall_id and not can_monitor_hall(current_user, cam.hall_id) and not current_user.is_admin:
        abort(403)
    data = hall_worker_manager.get_snapshot(cam.id)
    if not data:
        return ("", 204)
    return Response(data, mimetype="image/jpeg", headers={"Cache-Control": "no-store, private"})


@bp.route("/camera/<int:camera_id>/status")
@roles_required("admin", "teacher")
def camera_status(camera_id: int):
    cam = CameraSource.query.get_or_404(camera_id)
    if cam.hall_id and not can_monitor_hall(current_user, cam.hall_id) and not current_user.is_admin:
        abort(403)
    st = hall_worker_manager.get_status(cam.id)
    return jsonify(
        st
        or {
            "camera_id": cam.id,
            "status": cam.last_status,
            "is_simulated": cam.is_simulated_fixture,
            "frames_processed": 0,
            "last_error": cam.last_error,
            "detector_name": "no_local_hall_detector_installed",
        }
    )


@bp.route("/exam/<int:exam_id>/manual-incident", methods=["POST"])
@roles_required("admin", "teacher")
def log_manual_incident(exam_id: int):
    exam = get_exam_for_monitor_or_404(current_user, exam_id)
    hall_id = request.form.get("hall_id", type=int) or None
    seat_id = request.form.get("seat_id", type=int) or None
    student_id = request.form.get("student_user_id", type=int) or None
    summary = (request.form.get("summary") or "").strip()
    priority = (request.form.get("priority") or "medium").strip()
    if priority not in ("low", "medium", "high"):
        priority = "medium"
    if not summary:
        flash("Provide an observation summary.", "error")
        return redirect(request.referrer or url_for("halls.index"))

    ev = ProctoringEvent(
        exam_id=exam.id,
        student_user_id=student_id,
        hall_id=hall_id,
        seat_id=seat_id,
        event_type="manual_observation",
        source="manual",
        severity=priority,
        summary=f"{summary[:220]} (needs review)",
    )
    db.session.add(ev)
    db.session.flush()
    inc = Incident(
        incident_code=f"INC-M-{exam.id}-{secrets.token_hex(3).upper()}",
        exam_id=exam.id,
        student_user_id=student_id,
        hall_id=hall_id,
        seat_id=seat_id,
        status="needs_review",
        priority=priority,
        title=f"Invigilator observation: {summary[:120]}",
    )
    db.session.add(inc)
    db.session.flush()
    db.session.add(IncidentEvent(incident_id=inc.id, event_id=ev.id))
    log_audit("incident.manual_logged", f"Logged manual hall incident {inc.incident_code}", target_type="incident", target_id=inc.id)
    db.session.commit()
    flash(f"Observation logged as {inc.incident_code} for human review.", "success")
    return redirect(url_for("incidents.detail", incident_id=inc.id))
