from __future__ import annotations

from flask import Response, abort, flash, redirect, render_template, request, send_file, url_for
from flask_login import current_user

from app.extensions import db
from app.incidents import bp
from app.models.exams import Exam
from app.models.monitoring import EvidenceFile, Incident, IncidentReview, StudentAppeal
from app.models.ops import Notification, NotificationOutbox
from app.services.audit import log_audit
from app.services.collusion import analyze_exam_collusion
from app.services.evidence_storage import resolve_evidence_path
from app.services.monitoring_rules import ALLOWED_INCIDENT_TRANSITIONS, INCIDENT_STATUSES, can_transition_incident
from app.services.security import (
    can_monitor_exam,
    get_exam_for_monitor_or_404,
    roles_required,
    teacher_exam_ids,
)


@bp.route("/")
@roles_required("admin", "teacher")
def index():
    status_filter = (request.args.get("status") or "").strip()
    exam_filter = request.args.get("exam_id", type=int)

    q = Incident.query
    if not current_user.is_admin:
        eids = teacher_exam_ids(current_user)
        q = q.filter(Incident.exam_id.in_(eids or {-1}))
    if status_filter and status_filter in INCIDENT_STATUSES:
        q = q.filter_by(status=status_filter)
    if exam_filter:
        q = q.filter_by(exam_id=exam_filter)
    incidents = q.order_by(Incident.created_at.desc()).limit(150).all()

    exams = (
        Exam.query.order_by(Exam.created_at.desc()).all()
        if current_user.is_admin
        else Exam.query.filter(Exam.id.in_(teacher_exam_ids(current_user) or {-1})).order_by(Exam.created_at.desc()).all()
    )
    return render_template(
        "incidents/index.html",
        incidents=incidents,
        exams=exams,
        statuses=INCIDENT_STATUSES,
        status_filter=status_filter,
        exam_filter=exam_filter,
    )


@bp.route("/<int:incident_id>", methods=["GET", "POST"])
@roles_required("admin", "teacher")
def detail(incident_id: int):
    inc = Incident.query.get_or_404(incident_id)
    if not can_monitor_exam(current_user, inc.exam):
        abort(404)

    if request.method == "POST":
        action = request.form.get("action") or "review"
        if action == "review":
            to_status = (request.form.get("to_status") or "").strip()
            note = (request.form.get("note") or "").strip()
            res_reason = (request.form.get("resolution_reason") or "").strip()[:255]
            student_notice = (request.form.get("student_notice") or "").strip()
            req_response = request.form.get("student_response_requested") == "on"

            if not note:
                flash("A documented reviewer note is required.", "error")
                return redirect(url_for("incidents.detail", incident_id=inc.id))
            if to_status != inc.status and not can_transition_incident(inc.status, to_status):
                flash(f"Invalid transition from '{inc.status}' to '{to_status}'.", "error")
                return redirect(url_for("incidents.detail", incident_id=inc.id))

            prev = inc.status
            inc.status = to_status
            inc.assigned_reviewer_id = current_user.id
            if res_reason:
                inc.resolution_reason = res_reason
            if student_notice:
                inc.student_notice = student_notice
            inc.student_response_requested = req_response

            db.session.add(
                IncidentReview(
                    incident_id=inc.id,
                    reviewer_user_id=current_user.id,
                    from_status=prev,
                    to_status=to_status,
                    note=note,
                    is_internal=True,
                )
            )
            if student_notice and inc.student_user_id:
                db.session.add(
                    Notification(
                        user_id=inc.student_user_id,
                        category="incident_notice",
                        title=f"Notice regarding {inc.exam.code} ({inc.incident_code})",
                        body=student_notice[:400],
                        link_url=url_for("incidents.my_notices"),
                    )
                )
            log_audit(
                "incident.reviewed",
                f"Incident {inc.incident_code}: {prev} -> {to_status}",
                target_type="incident",
                target_id=inc.id,
                details={"reason": res_reason},
            )
            db.session.commit()
            flash("Incident review saved.", "success")
        elif action == "queue_notice":
            subj = (request.form.get("subject") or f"Review Notice — {inc.incident_code}").strip()[:180]
            body = (request.form.get("body") or "").strip()
            recipient = (request.form.get("recipient_label") or "College Examination Committee").strip()[:160]
            if body:
                db.session.add(
                    NotificationOutbox(
                        incident_id=inc.id,
                        recipient_label=recipient,
                        channel="college_notice",
                        subject=subj,
                        body=body,
                        status="queued_not_sent",
                        created_by_id=current_user.id,
                    )
                )
                log_audit(
                    "outbox.queued",
                    f"Queued unsent notice for incident {inc.incident_code}",
                    target_type="incident",
                    target_id=inc.id,
                )
                db.session.commit()
                flash("Notice queued in local outbox (status: queued_not_sent — nothing sent externally).", "info")
        elif action == "toggle_hold":
            for link in inc.event_links:
                if link.event.evidence_file:
                    link.event.evidence_file.retention_hold = not link.event.evidence_file.retention_hold
            log_audit("evidence.hold_toggled", f"Toggled retention hold for incident {inc.incident_code}", target_type="incident", target_id=inc.id)
            db.session.commit()
            flash("Retention hold toggled for attached evidence.", "info")
        elif action == "reply_appeal":
            appeal_id = request.form.get("appeal_id", type=int)
            appeal = StudentAppeal.query.filter_by(id=appeal_id, incident_id=inc.id).first_or_404()
            appeal.reviewer_reply = (request.form.get("reviewer_reply") or "").strip()[:1000]
            appeal.status = "reviewed"
            log_audit("appeal.reviewed", f"Reviewed student appeal #{appeal.id} on {inc.incident_code}")
            db.session.commit()
            flash("Response recorded on student appeal.", "success")
        return redirect(url_for("incidents.detail", incident_id=inc.id))

    allowed_next = sorted(ALLOWED_INCIDENT_TRANSITIONS.get(inc.status, set()) | {inc.status})
    return render_template("incidents/detail.html", incident=inc, allowed_next=allowed_next)


@bp.route("/evidence/<public_token>")
@roles_required("admin", "teacher")
def view_evidence(public_token: str):
    """Serves private evidence ONLY through authorization-checked & audited route."""
    rec = EvidenceFile.query.filter_by(public_token=public_token).first_or_404()
    if not current_user.is_admin:
        if rec.exam is None or not can_monitor_exam(current_user, rec.exam):
            abort(404)
    path = resolve_evidence_path(rec)
    if path is None:
        abort(404)
    log_audit(
        "evidence.accessed",
        f"Accessed evidence {rec.public_token}",
        target_type="evidence_file",
        target_id=rec.id,
        commit=True,
    )
    as_dl = request.args.get("download") == "1"
    return send_file(
        path,
        mimetype=rec.media_type,
        as_attachment=as_dl,
        download_name=f"evidence_{rec.public_token[:10]}{path.suffix}",
    )


@bp.route("/collusion/<int:exam_id>")
@roles_required("admin", "teacher")
def collusion_report(exam_id: int):
    exam = get_exam_for_monitor_or_404(current_user, exam_id)
    report = analyze_exam_collusion(exam.id)
    log_audit("report.collusion_viewed", f"Viewed collusion-review report for exam #{exam.id}", target_type="exam", target_id=exam.id, commit=True)
    return render_template("incidents/collusion.html", exam=exam, report=report)


@bp.route("/my-notices", methods=["GET", "POST"])
@roles_required("student")
def my_notices():
    """Students see ONLY neutral notices & appeal forms for their own cases (NO internal notes)."""
    if request.method == "POST":
        inc_id = request.form.get("incident_id", type=int)
        explanation = (request.form.get("explanation") or "").strip()
        inc = Incident.query.filter_by(id=inc_id, student_user_id=current_user.id).first_or_404()
        if not inc.student_notice:
            abort(404)
        if not explanation:
            flash("Please enter your explanation.", "error")
        else:
            db.session.add(
                StudentAppeal(
                    incident_id=inc.id,
                    student_user_id=current_user.id,
                    explanation=explanation[:2000],
                    status="submitted",
                )
            )
            log_audit("appeal.submitted", f"Student submitted response on {inc.incident_code}", target_type="incident", target_id=inc.id)
            db.session.commit()
            flash("Your response has been submitted for human review.", "success")
        return redirect(url_for("incidents.my_notices"))

    notices = (
        Incident.query.filter(
            Incident.student_user_id == current_user.id,
            Incident.student_notice.isnot(None),
        )
        .order_by(Incident.updated_at.desc())
        .all()
    )
    return render_template("student/notices.html", notices=notices)
