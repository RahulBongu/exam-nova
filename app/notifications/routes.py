from __future__ import annotations

from flask import flash, redirect, render_template, request, url_for
from flask_login import current_user, login_required

from app.extensions import db
from app.models.academics import AcademicClass
from app.models.ops import Announcement, Notification, NotificationOutbox
from app.models.users import User
from app.notifications import bp
from app.services.audit import log_audit
from app.services.security import roles_required


@bp.route("/")
@login_required
def index():
    notifs = (
        Notification.query.filter_by(user_id=current_user.id)
        .order_by(Notification.created_at.desc())
        .limit(50)
        .all()
    )
    if current_user.is_student:
        announcements = Announcement.query.filter(
            Announcement.audience_role.in_(("all", "students"))
        ).order_by(Announcement.created_at.desc()).limit(20).all()
    elif current_user.is_teacher:
        announcements = Announcement.query.filter(
            Announcement.audience_role.in_(("all", "teachers"))
        ).order_by(Announcement.created_at.desc()).limit(20).all()
    else:
        announcements = Announcement.query.order_by(Announcement.created_at.desc()).limit(30).all()

    outbox = (
        NotificationOutbox.query.order_by(NotificationOutbox.created_at.desc()).limit(30).all()
        if current_user.role in ("admin", "teacher")
        else []
    )
    classes = AcademicClass.query.order_by(AcademicClass.code).all() if current_user.role in ("admin", "teacher") else []
    return render_template(
        "notifications/index.html",
        notifications=notifs,
        announcements=announcements,
        outbox=outbox,
        classes=classes,
    )


@bp.route("/mark-read/<int:notif_id>", methods=["POST"])
@login_required
def mark_read(notif_id: int):
    n = Notification.query.filter_by(id=notif_id, user_id=current_user.id).first_or_404()
    n.is_read = True
    db.session.commit()
    return redirect(url_for("notifications.index"))


@bp.route("/mark-all-read", methods=["POST"])
@login_required
def mark_all_read():
    Notification.query.filter_by(user_id=current_user.id, is_read=False).update({"is_read": True})
    db.session.commit()
    flash("All notifications marked as read.", "info")
    return redirect(url_for("notifications.index"))


@bp.route("/announcements", methods=["POST"])
@roles_required("admin", "teacher")
def create_announcement():
    title = (request.form.get("title") or "").strip()[:180]
    body = (request.form.get("body") or "").strip()
    audience = (request.form.get("audience_role") or "students").strip()
    if audience not in ("all", "students", "teachers"):
        audience = "students"
    if not (title and body):
        flash("Title and message are required.", "error")
        return redirect(url_for("notifications.index"))

    ann = Announcement(
        title=title,
        body=body,
        audience_role=audience,
        created_by_id=current_user.id,
    )
    db.session.add(ann)

    target_users = []
    if audience == "all":
        target_users = User.query.filter_by(is_active=True).all()
    elif audience == "students":
        target_users = User.query.filter_by(role="student", is_active=True).all()
    elif audience == "teachers":
        target_users = User.query.filter_by(role="teacher", is_active=True).all()
    for u in target_users:
        if u.id == current_user.id:
            continue
        db.session.add(
            Notification(
                user_id=u.id,
                category="announcement",
                title=title,
                body=body[:400],
                link_url=url_for("notifications.index"),
            )
        )
    log_audit("announcement.created", f"Published announcement '{title}' to {audience}")
    db.session.commit()
    flash("Announcement posted.", "success")
    return redirect(url_for("notifications.index"))
