from __future__ import annotations

import secrets

from flask import abort, flash, redirect, render_template, request, url_for
from flask_login import current_user, login_required

from app.extensions import db
from app.models.exams import Exam, ExamAssignment
from app.models.ops import SupportMessage, SupportTicket
from app.services.audit import log_audit
from app.support import bp


@bp.route("/", methods=["GET", "POST"])
@login_required
def index():
    if request.method == "POST":
        subject = (request.form.get("subject") or "").strip()[:180]
        body = (request.form.get("body") or "").strip()
        category = (request.form.get("category") or "technical").strip()
        exam_id = request.form.get("exam_id", type=int) or None
        if category not in ("technical", "camera", "accommodation", "result", "complaint", "other"):
            category = "technical"
        if not (subject and body):
            flash("Subject and description are required.", "error")
            return redirect(url_for("support.index"))

        code = f"TKT-{secrets.token_hex(3).upper()}"
        t = SupportTicket(
            ticket_code=code,
            created_by_id=current_user.id,
            exam_id=exam_id,
            category=category,
            subject=subject,
            status="open",
        )
        db.session.add(t)
        db.session.flush()
        db.session.add(SupportMessage(ticket_id=t.id, sender_id=current_user.id, body=body[:4000]))
        log_audit("support.ticket_created", f"Created support ticket {code}", target_type="support_ticket", target_id=t.id)
        db.session.commit()
        flash(f"Support ticket {code} created.", "success")
        return redirect(url_for("support.detail", ticket_id=t.id))

    if current_user.is_student:
        tickets = SupportTicket.query.filter_by(created_by_id=current_user.id).order_by(SupportTicket.updated_at.desc()).all()
        exams = [a.exam for a in ExamAssignment.query.filter_by(student_user_id=current_user.id).all()]
    else:
        tickets = SupportTicket.query.order_by(SupportTicket.updated_at.desc()).all()
        exams = Exam.query.order_by(Exam.created_at.desc()).all()
    return render_template("support/index.html", tickets=tickets, exams=exams)


@bp.route("/<int:ticket_id>", methods=["GET", "POST"])
@login_required
def detail(ticket_id: int):
    t = SupportTicket.query.get_or_404(ticket_id)
    if current_user.is_student and t.created_by_id != current_user.id:
        abort(404)

    if request.method == "POST":
        action = request.form.get("action") or "reply"
        if action == "reply":
            body = (request.form.get("body") or "").strip()
            if body:
                db.session.add(SupportMessage(ticket_id=t.id, sender_id=current_user.id, body=body[:4000]))
                if current_user.role in ("admin", "teacher") and t.status == "open":
                    t.status = "in_progress"
                db.session.commit()
                flash("Reply posted.", "success")
        elif action == "set_status" and current_user.role in ("admin", "teacher"):
            st = (request.form.get("status") or "").strip()
            if st in ("open", "in_progress", "resolved", "closed"):
                t.status = st
                log_audit("support.status_changed", f"Ticket {t.ticket_code} -> {st}", target_type="support_ticket", target_id=t.id)
                db.session.commit()
                flash("Ticket status updated.", "info")
        return redirect(url_for("support.detail", ticket_id=t.id))

    return render_template("support/detail.html", ticket=t)
