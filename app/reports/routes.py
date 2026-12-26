from __future__ import annotations

from flask import Response, abort, render_template, request
from flask_login import current_user

from app.models.exams import Exam, ExamAttempt, Result
from app.models.monitoring import Incident
from app.models.offline import AttendanceRecord
from app.reports import bp
from app.services.audit import log_audit
from app.services.exports import export_payload
from app.services.security import get_exam_for_monitor_or_404, roles_required, teacher_exam_ids


@bp.route("/")
@roles_required("admin", "teacher")
def index():
    if current_user.is_admin:
        exams = Exam.query.order_by(Exam.created_at.desc()).all()
        incidents = Incident.query.all()
        results = Result.query.all()
    else:
        eids = teacher_exam_ids(current_user)
        exams = Exam.query.filter(Exam.id.in_(eids or {-1})).order_by(Exam.created_at.desc()).all()
        incidents = Incident.query.filter(Incident.exam_id.in_(eids or {-1})).all()
        results = Result.query.filter(Result.exam_id.in_(eids or {-1})).all()

    status_counts = {}
    for inc in incidents:
        status_counts[inc.status] = status_counts.get(inc.status, 0) + 1

    grade_buckets = {"0-39": 0, "40-59": 0, "60-79": 0, "80-100": 0}
    for r in results:
        p = float(r.percentage or 0)
        if p < 40:
            grade_buckets["0-39"] += 1
        elif p < 60:
            grade_buckets["40-59"] += 1
        elif p < 80:
            grade_buckets["60-79"] += 1
        else:
            grade_buckets["80-100"] += 1

    return render_template(
        "reports/index.html",
        exams=exams,
        total_incidents=len(incidents),
        status_counts=status_counts,
        grade_buckets=grade_buckets,
        total_results=len(results),
        avg_pct=round(sum(r.percentage for r in results) / len(results), 1) if results else 0.0,
    )


@bp.route("/export/results/<int:exam_id>")
@roles_required("admin", "teacher")
def export_results(exam_id: int):
    exam = get_exam_for_monitor_or_404(current_user, exam_id)
    fmt = request.args.get("format", "csv").lower()
    results = Result.query.filter_by(exam_id=exam.id).all()
    headers = ["Roll No.", "Student Name", "Obtained", "Max Marks", "Percentage", "Passed", "Grading Complete", "Published"]
    rows = []
    for r in results:
        roll = r.student.student_profile.roll_number if r.student.student_profile else r.student.username
        rows.append([roll, r.student.full_name, r.obtained_marks, r.max_marks, f"{r.percentage}%", "Yes" if r.passed else "No", "Yes" if r.grading_complete else "Pending", "Yes" if r.is_published else "No"])
    data, mime, fname = export_payload(fmt, f"results_{exam.code}", f"Results - {exam.title}", f"Exam Code: {exam.code}", headers, rows)
    log_audit("report.results_exported", f"Exported results ({fmt}) for exam #{exam.id}", target_type="exam", target_id=exam.id, commit=True)
    return Response(data, mimetype=mime, headers={"Content-Disposition": f"attachment; filename={fname}"})


@bp.route("/export/incidents/<int:exam_id>")
@roles_required("admin", "teacher")
def export_incidents(exam_id: int):
    exam = get_exam_for_monitor_or_404(current_user, exam_id)
    fmt = request.args.get("format", "csv").lower()
    incidents = Incident.query.filter_by(exam_id=exam.id).order_by(Incident.created_at.desc()).all()
    headers = ["Code", "Status", "Priority", "Student", "Title", "Resolution Reason", "Created At (UTC)"]
    rows = [
        [
            i.incident_code,
            i.status,
            i.priority,
            i.student.full_name if i.student else "-",
            i.title,
            i.resolution_reason or "",
            i.created_at.strftime("%Y-%m-%d %H:%M") if i.created_at else "",
        ]
        for i in incidents
    ]
    data, mime, fname = export_payload(fmt, f"incidents_{exam.code}", f"Incidents - {exam.title}", "Human-review signals (not proven misconduct)", headers, rows)
    log_audit("report.incidents_exported", f"Exported incidents ({fmt}) for exam #{exam.id}", target_type="exam", target_id=exam.id, commit=True)
    return Response(data, mimetype=mime, headers={"Content-Disposition": f"attachment; filename={fname}"})


@bp.route("/export/attendance/<int:exam_id>")
@roles_required("admin", "teacher")
def export_attendance(exam_id: int):
    exam = get_exam_for_monitor_or_404(current_user, exam_id)
    fmt = request.args.get("format", "csv").lower()
    recs = AttendanceRecord.query.filter_by(exam_id=exam.id).order_by(AttendanceRecord.recorded_at.asc()).all()
    headers = ["Roll No.", "Student", "Hall", "Seat", "Event", "Method", "Time (UTC)"]
    rows = []
    for r in recs:
        roll = r.student.student_profile.roll_number if r.student.student_profile else r.student.username
        rows.append([
            roll,
            r.student.full_name,
            r.hall.code if r.hall else "-",
            r.seat.seat_label if r.seat else "-",
            r.event_kind,
            r.method,
            r.recorded_at.strftime("%Y-%m-%d %H:%M:%S") if r.recorded_at else "",
        ])
    data, mime, fname = export_payload(fmt, f"attendance_{exam.code}", f"Attendance - {exam.title}", f"Exam Code: {exam.code}", headers, rows)
    log_audit("report.attendance_exported", f"Exported attendance ({fmt}) for exam #{exam.id}", target_type="exam", target_id=exam.id, commit=True)
    return Response(data, mimetype=mime, headers={"Content-Disposition": f"attachment; filename={fname}"})


@bp.route("/my/result/<int:result_id>.pdf")
@roles_required("student")
def student_result_pdf(result_id: int):
    res = Result.query.filter_by(id=result_id, student_user_id=current_user.id, is_published=True).first_or_404()
    roll = current_user.student_profile.roll_number if current_user.student_profile else current_user.username
    data, mime, fname = export_payload(
        "pdf",
        f"result_{res.exam.code}_{roll}",
        f"Official Result — {res.exam.title}",
        f"Student: {current_user.full_name} ({roll})",
        ["Exam Code", "Subject", "Obtained", "Max Marks", "Percentage", "Status"],
        [[res.exam.code, res.exam.subject.name if res.exam.subject else "-", res.obtained_marks, res.max_marks, f"{res.percentage}%", "Pass" if res.passed else "Needs Review / Below Pass"]],
    )
    return Response(data, mimetype=mime, headers={"Content-Disposition": f"attachment; filename={fname}"})
