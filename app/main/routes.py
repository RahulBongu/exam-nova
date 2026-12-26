from __future__ import annotations

from flask import current_app, jsonify, redirect, render_template, url_for
from flask_login import current_user, login_required
from sqlalchemy import text

from app.extensions import db
from app.main import bp
from app.models.exams import Exam, ExamAssignment, Result
from app.models.monitoring import Incident, ProctoringEvent
from app.models.offline import CameraSource, ExamHall
from app.models.ops import Announcement, AuditLog, Notification, SupportTicket
from app.models.users import User
from app.services.security import teacher_exam_ids
from app.services.vision_status import get_vision_status


@bp.route("/")
def index():
    if current_user.is_authenticated:
        return redirect(url_for("main.dashboard"))
    return render_template("main/landing.html")


@bp.route("/features")
def features():
    return render_template("main/features.html")


@bp.route("/privacy")
def privacy():
    from app.services.evidence_storage import get_configured_retention_days

    return render_template(
        "main/privacy.html", retention_days=get_configured_retention_days()
    )


@bp.route("/dashboard")
@login_required
def dashboard():
    if current_user.is_admin:
        return redirect(url_for("admin.dashboard"))
    if current_user.is_teacher:
        my_ids = teacher_exam_ids(current_user)
        exams = Exam.query.filter(Exam.id.in_(my_ids)).order_by(Exam.created_at.desc()).all() if my_ids else []
        open_incidents = (
            Incident.query.filter(
                Incident.exam_id.in_(my_ids),
                Incident.status.in_(("needs_review", "under_review", "escalated")),
            ).count()
            if my_ids
            else 0
        )
        pending_tickets = SupportTicket.query.filter(
            SupportTicket.status.in_(("open", "in_progress"))
        ).count()
        unread_count = Notification.query.filter_by(user_id=current_user.id, is_read=False).count()
        recent_events = (
            ProctoringEvent.query.filter(ProctoringEvent.exam_id.in_(my_ids))
            .order_by(ProctoringEvent.observed_at.desc())
            .limit(8)
            .all()
            if my_ids
            else []
        )
        return render_template(
            "teacher/dashboard.html",
            exams=exams,
            open_incidents=open_incidents,
            pending_tickets=pending_tickets,
            unread_count=unread_count,
            recent_events=recent_events,
            active_exams_count=sum(1 for e in exams if e.status in ("published", "active")),
            completed_exams_count=sum(1 for e in exams if e.status == "completed"),
        )

    # Student dashboard
    assignments = (
        ExamAssignment.query.filter_by(student_user_id=current_user.id)
        .join(Exam)
        .order_by(Exam.starts_at.asc().nulls_last(), Exam.created_at.desc())
        .all()
    )
    published_results = (
        Result.query.filter_by(student_user_id=current_user.id, is_published=True)
        .order_by(Result.published_at.desc())
        .limit(5)
        .all()
    )
    announcements = (
        Announcement.query.filter(Announcement.audience_role.in_(("all", "students")))
        .order_by(Announcement.created_at.desc())
        .limit(5)
        .all()
    )
    unread_count = Notification.query.filter_by(user_id=current_user.id, is_read=False).count()
    open_tickets = SupportTicket.query.filter(
        SupportTicket.created_by_id == current_user.id,
        SupportTicket.status.in_(("open", "in_progress")),
    ).count()
    student_notices = (
        Incident.query.filter(
            Incident.student_user_id == current_user.id,
            Incident.student_notice.isnot(None),
        )
        .order_by(Incident.updated_at.desc())
        .limit(5)
        .all()
    )
    return render_template(
        "student/dashboard.html",
        assignments=assignments,
        published_results=published_results,
        announcements=announcements,
        unread_count=unread_count,
        open_tickets=open_tickets,
        student_notices=student_notices,
    )


@bp.route("/health")
def health():
    return jsonify({"status": "ok", "service": "smart-examguard", "env": current_app.config["ENV_NAME"]})


@bp.route("/health/ready")
def health_ready():
    try:
        db.session.execute(text("SELECT 1"))
        db_ok = True
        db_err = None
    except Exception as exc:
        db_ok = False
        db_err = str(exc)
    # Core readiness depends on app + DB, NOT optional AI/camera status.
    code = 200 if db_ok else 503
    return (
        jsonify(
            {
                "status": "ready" if db_ok else "degraded",
                "database": "ok" if db_ok else "error",
                "database_error": db_err,
                "optional_vision_note": "Check /health/vision for optional CV assets.",
            }
        ),
        code,
    )


@bp.route("/health/vision")
def health_vision():
    status = get_vision_status()
    cams = CameraSource.query.all()
    cam_summary = {
        "configured": len(cams),
        "active": sum(1 for c in cams if c.last_status == "active"),
        "disconnected": sum(1 for c in cams if c.last_status != "active"),
    }
    status["cameras"] = cam_summary
    return jsonify(status)
