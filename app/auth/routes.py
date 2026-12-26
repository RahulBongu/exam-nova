from __future__ import annotations

import secrets

from flask import current_app, flash, redirect, render_template, request, session, url_for
from flask_login import current_user, login_required, login_user, logout_user

from app.auth import bp
from app.extensions import db
from app.models.exams import ExamAttempt
from app.models.monitoring import ProctoringEvent
from app.models.users import LoginHistory, User, utcnow
from app.services.audit import log_audit
from app.services.security import (
    generate_totp_secret,
    login_rate_limiter,
    safe_redirect_target,
    totp_qr_data_uri,
    verify_totp_code,
)


def _record_login_history(identifier: str, user_id: int | None, succeeded: bool, reason: str = ""):
    db.session.add(
        LoginHistory(
            user_id=user_id,
            identifier_attempted=identifier[:255],
            ip_address=(request.remote_addr or "")[:64],
            user_agent=(request.headers.get("User-Agent") or "")[:255],
            succeeded=succeeded,
            failure_reason=reason[:80] if reason else None,
        )
    )


def _flag_concurrent_student_login(user: User) -> None:
    """If a student signs in again while holding an active attempt, flag for review."""
    active_attempts = ExamAttempt.query.filter_by(
        student_user_id=user.id, status="in_progress"
    ).all()
    for att in active_attempts:
        ev = ProctoringEvent(
            exam_id=att.exam_id,
            student_user_id=user.id,
            attempt_id=att.id,
            event_type="concurrent_login",
            source="server",
            severity="high",
            summary="Second login detected while an exam attempt is active (needs review)",
            threshold_info="Distinct session token created during active attempt",
        )
        db.session.add(ev)
        log_audit(
            "monitoring.concurrent_login",
            f"Second login observed for active attempt #{att.id}",
            actor_user_id=user.id,
            actor_role=user.role,
            target_type="exam_attempt",
            target_id=att.id,
        )


@bp.route("/login", methods=["GET", "POST"])
def login():
    if current_user.is_authenticated:
        return redirect(url_for("main.dashboard"))

    portal_role = request.args.get("role", "student").strip().lower()
    if portal_role not in ("student", "teacher", "admin"):
        portal_role = "student"

    if request.method == "POST":
        identifier = (request.form.get("identifier") or "").strip().lower()
        password = request.form.get("password") or ""
        totp_code = (request.form.get("totp_code") or "").strip()
        portal_role = (request.form.get("portal_role") or portal_role).strip().lower()
        next_url = request.form.get("next") or request.args.get("next")

        rl_key = f"login:{request.remote_addr or 'local'}:{identifier}"
        locked, wait_sec = login_rate_limiter.is_locked(rl_key)
        if locked:
            flash(f"Too many failed attempts. Please wait {wait_sec} seconds before trying again.", "error")
            return render_template("auth/login.html", portal_role=portal_role, next_url=next_url), 429

        max_att = int(current_app.config.get("LOGIN_MAX_ATTEMPTS", 5))
        win_sec = int(current_app.config.get("LOGIN_WINDOW_SECONDS", 300))
        lock_sec = int(current_app.config.get("LOGIN_LOCKOUT_SECONDS", 300))

        user = (
            User.query.filter(
                (db.func.lower(User.email) == identifier)
                | (db.func.lower(User.username) == identifier)
            ).first()
            if identifier
            else None
        )

        if not user or not user.check_password(password):
            allowed = login_rate_limiter.record_hit(
                rl_key, max_hits=max_att, window_seconds=win_sec, lockout_seconds=lock_sec
            )
            _record_login_history(identifier, user.id if user else None, False, "invalid_credentials")
            db.session.commit()
            status = 429 if not allowed else 401
            flash(
                "Too many failed attempts. Account temporarily throttled."
                if not allowed
                else "Invalid username/email or password.",
                "error",
            )
            return render_template("auth/login.html", portal_role=portal_role, next_url=next_url), status

        if not user.is_active:
            _record_login_history(identifier, user.id, False, "inactive_account")
            db.session.commit()
            flash("This account has been deactivated. Contact your administrator.", "error")
            return render_template("auth/login.html", portal_role=portal_role, next_url=next_url), 403

        if user.totp_enabled:
            if not verify_totp_code(user.totp_secret, totp_code):
                login_rate_limiter.record_hit(
                    rl_key, max_hits=max_att, window_seconds=win_sec, lockout_seconds=lock_sec
                )
                _record_login_history(identifier, user.id, False, "invalid_totp")
                db.session.commit()
                flash("Valid 6-digit authenticator code is required for this account.", "error")
                return (
                    render_template(
                        "auth/login.html",
                        portal_role=portal_role,
                        next_url=next_url,
                        require_totp=True,
                        identifier=identifier,
                    ),
                    401,
                )

        # Success
        login_rate_limiter.reset(rl_key)
        if user.is_student and user.active_session_token:
            _flag_concurrent_student_login(user)

        new_token = secrets.token_hex(24)
        user.active_session_token = new_token
        user.last_login_at = utcnow()
        session.clear()
        session["eg_session_token"] = new_token
        login_user(user, remember=False)
        _record_login_history(identifier, user.id, True)
        log_audit(
            "auth.login",
            f"User {user.username} signed in ({user.role})",
            actor_user_id=user.id,
            actor_role=user.role,
            target_type="user",
            target_id=user.id,
        )
        db.session.commit()

        if user.must_change_password:
            return redirect(url_for("auth.change_password"))
        return redirect(safe_redirect_target(next_url, url_for("main.dashboard")))

    return render_template("auth/login.html", portal_role=portal_role, next_url=request.args.get("next", ""))


@bp.route("/logout", methods=["POST"])
@login_required
def logout():
    uid, uname, urole = current_user.id, current_user.username, current_user.role
    current_user.active_session_token = None
    log_audit(
        "auth.logout",
        f"User {uname} signed out",
        actor_user_id=uid,
        actor_role=urole,
        target_type="user",
        target_id=uid,
    )
    db.session.commit()
    logout_user()
    session.clear()
    flash("You have been signed out.", "info")
    return redirect(url_for("auth.login"))


@bp.route("/change-password", methods=["GET", "POST"])
@login_required
def change_password():
    if request.method == "POST":
        old_pw = request.form.get("current_password") or ""
        new_pw = request.form.get("new_password") or ""
        confirm_pw = request.form.get("confirm_password") or ""

        if not current_user.check_password(old_pw):
            flash("Current password is incorrect.", "error")
            return render_template("auth/change_password.html"), 400
        if len(new_pw) < 10:
            flash("New password must be at least 10 characters long.", "error")
            return render_template("auth/change_password.html"), 400
        if new_pw == old_pw:
            flash("New password must differ from your current password.", "error")
            return render_template("auth/change_password.html"), 400
        if new_pw != confirm_pw:
            flash("New passwords do not match.", "error")
            return render_template("auth/change_password.html"), 400

        current_user.set_password(new_pw)
        current_user.must_change_password = False
        log_audit(
            "auth.password_changed",
            f"Password updated for {current_user.username}",
            target_type="user",
            target_id=current_user.id,
        )
        db.session.commit()
        flash("Password updated successfully.", "success")
        return redirect(url_for("main.dashboard"))

    return render_template("auth/change_password.html")


@bp.route("/profile", methods=["GET", "POST"])
@login_required
def profile():
    if request.method == "POST":
        action = request.form.get("action") or "update_profile"
        if action == "update_profile":
            # Students cannot alter role, roll number, class, or identity status.
            phone = (request.form.get("phone") or "").strip()[:32]
            if current_user.is_student and current_user.student_profile:
                current_user.student_profile.phone = phone
            elif current_user.is_teacher and current_user.teacher_profile:
                current_user.teacher_profile.phone = phone
            elif current_user.is_admin:
                full_name = (request.form.get("full_name") or "").strip()[:160]
                if full_name:
                    current_user.full_name = full_name
            log_audit(
                "auth.profile_updated",
                f"Profile contact details updated for {current_user.username}",
                target_type="user",
                target_id=current_user.id,
            )
            db.session.commit()
            flash("Profile saved.", "success")
            return redirect(url_for("auth.profile"))

    history = (
        LoginHistory.query.filter_by(user_id=current_user.id)
        .order_by(LoginHistory.created_at.desc())
        .limit(15)
        .all()
    )
    return render_template("auth/profile.html", history=history)


@bp.route("/totp", methods=["GET", "POST"])
@login_required
def totp_settings():
    pending_secret = session.get("pending_totp_secret")
    if request.method == "POST":
        action = request.form.get("action")
        if action == "begin":
            pending_secret = generate_totp_secret()
            session["pending_totp_secret"] = pending_secret
        elif action == "enable":
            code = request.form.get("totp_code") or ""
            if not pending_secret:
                flash("Start 2FA setup first.", "error")
                return redirect(url_for("auth.totp_settings"))
            if not verify_totp_code(pending_secret, code):
                flash("Invalid authenticator code. Please try again.", "error")
                return (
                    render_template(
                        "auth/totp.html",
                        pending_secret=pending_secret,
                        qr_uri=totp_qr_data_uri(pending_secret, current_user.email),
                    ),
                    400,
                )
            current_user.totp_secret = pending_secret
            current_user.totp_enabled = True
            session.pop("pending_totp_secret", None)
            log_audit(
                "auth.totp_enabled",
                f"Enabled TOTP 2FA for {current_user.username}",
                target_type="user",
                target_id=current_user.id,
            )
            db.session.commit()
            flash("Two-factor authentication is now enabled.", "success")
            return redirect(url_for("auth.totp_settings"))
        elif action == "disable":
            pw = request.form.get("current_password") or ""
            if not current_user.check_password(pw):
                flash("Current password required to disable 2FA.", "error")
                return render_template("auth/totp.html", pending_secret=None, qr_uri=None), 400
            current_user.totp_enabled = False
            current_user.totp_secret = None
            session.pop("pending_totp_secret", None)
            log_audit(
                "auth.totp_disabled",
                f"Disabled TOTP 2FA for {current_user.username}",
                target_type="user",
                target_id=current_user.id,
            )
            db.session.commit()
            flash("Two-factor authentication disabled.", "info")
            return redirect(url_for("auth.totp_settings"))

    qr_uri = (
        totp_qr_data_uri(pending_secret, current_user.email)
        if pending_secret and not current_user.totp_enabled
        else None
    )
    return render_template("auth/totp.html", pending_secret=pending_secret, qr_uri=qr_uri)
