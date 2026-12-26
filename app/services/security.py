from __future__ import annotations

import base64
import io
import threading
import time
from collections import defaultdict, deque
from functools import wraps

import pyotp
import qrcode
from flask import abort, current_app, flash, jsonify, redirect, request, url_for
from flask_login import current_user

from app.extensions import db
from app.models.academics import StudentEnrollment, TeacherAssignment
from app.models.exams import Exam, ExamAssignment
from app.models.offline import InvigilatorAssignment
from app.models.users import User


def _wants_json() -> bool:
    if request.path.startswith("/api/") or "/api/" in request.path:
        return True
    accept = request.headers.get("Accept", "")
    return "application/json" in accept and "text/html" not in accept


def roles_required(*roles: str):
    """Server-side RBAC decorator enforcing role membership on every route."""

    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            if not current_user.is_authenticated:
                if _wants_json():
                    return jsonify({"error": "Authentication required."}), 401
                return redirect(url_for("auth.login", next=request.path))
            if not current_user.is_active:
                abort(403)
            if current_user.role not in roles:
                if _wants_json():
                    return jsonify({"error": "You do not have permission for this action."}), 403
                abort(403)
            return fn(*args, **kwargs)

        return wrapper

    return decorator


def can_teacher_access_class(user: User, class_id: int) -> bool:
    if user.is_admin:
        return True
    if not user.is_teacher:
        return False
    return (
        TeacherAssignment.query.filter_by(teacher_user_id=user.id, class_id=class_id).first()
        is not None
    )


def can_teacher_access_subject(user: User, subject_id: int) -> bool:
    if user.is_admin:
        return True
    if not user.is_teacher:
        return False
    return (
        TeacherAssignment.query.filter_by(teacher_user_id=user.id, subject_id=subject_id).first()
        is not None
    )


def teacher_class_ids(user: User) -> set[int]:
    if user.is_admin:
        return set()
    rows = TeacherAssignment.query.filter_by(teacher_user_id=user.id).all()
    return {r.class_id for r in rows}


def teacher_subject_ids(user: User) -> set[int]:
    if user.is_admin:
        return set()
    rows = TeacherAssignment.query.filter_by(teacher_user_id=user.id).all()
    return {r.subject_id for r in rows}


def teacher_exam_ids(user: User) -> set[int]:
    if not user.is_teacher:
        return set()
    t_classes = teacher_class_ids(user)
    t_subjects = teacher_subject_ids(user)
    invig = InvigilatorAssignment.query.filter_by(teacher_user_id=user.id).all()
    invig_ids = {r.exam_id for r in invig}
    exams = Exam.query.all()
    allowed = set(invig_ids)
    for ex in exams:
        if ex.created_by_id == user.id:
            allowed.add(ex.id)
        elif (
            user.teacher_profile
            and not user.teacher_profile.is_invigilator_only
            and ex.class_id in t_classes
            and ex.subject_id in t_subjects
        ):
            allowed.add(ex.id)
    return allowed


def can_manage_exam(user: User, exam: Exam) -> bool:
    """Teachers can manage assigned/created exams unless invigilator-only."""
    if user.is_admin:
        return True
    if not user.is_teacher:
        return False
    if user.teacher_profile and user.teacher_profile.is_invigilator_only:
        return False
    if exam.created_by_id == user.id:
        return True
    return (
        TeacherAssignment.query.filter_by(
            teacher_user_id=user.id, class_id=exam.class_id, subject_id=exam.subject_id
        ).first()
        is not None
    )


def can_monitor_exam(user: User, exam: Exam) -> bool:
    """Includes assigned invigilators for monitoring & incident review."""
    if user.is_admin:
        return True
    if not user.is_teacher:
        return False
    if can_manage_exam(user, exam):
        return True
    return (
        InvigilatorAssignment.query.filter_by(exam_id=exam.id, teacher_user_id=user.id).first()
        is not None
    )


def can_monitor_hall(user: User, hall_id: int, exam_id: int | None = None) -> bool:
    if user.is_admin:
        return True
    if not user.is_teacher:
        return False
    q = InvigilatorAssignment.query.filter_by(teacher_user_id=user.id, hall_id=hall_id)
    if exam_id is not None:
        q = q.filter_by(exam_id=exam_id)
    if q.first() is not None:
        return True
    if exam_id is not None:
        exam = db.session.get(Exam, exam_id)
        if exam and can_manage_exam(user, exam):
            return True
    return False


def can_manage_camera_for_hall(user: User, hall_id: int | None) -> bool:
    """Only admins or explicitly authorized invigilators may start/stop cameras."""
    if user.is_admin:
        return True
    if not user.is_teacher or hall_id is None:
        return False
    return (
        InvigilatorAssignment.query.filter_by(
            teacher_user_id=user.id, hall_id=hall_id, can_manage_cameras=True
        ).first()
        is not None
    )


def can_teacher_access_student(user: User, student_user_id: int) -> bool:
    if user.is_admin:
        return True
    if not user.is_teacher:
        return False
    t_classes = teacher_class_ids(user)
    if t_classes:
        enrolled = (
            StudentEnrollment.query.filter(
                StudentEnrollment.student_user_id == student_user_id,
                StudentEnrollment.class_id.in_(t_classes),
            ).first()
            is not None
        )
        if enrolled:
            return True
    # Invigilator scope: assigned to an exam the student takes
    my_exams = teacher_exam_ids(user)
    if my_exams:
        return (
            ExamAssignment.query.filter(
                ExamAssignment.student_user_id == student_user_id,
                ExamAssignment.exam_id.in_(my_exams),
            ).first()
            is not None
        )
    return False


def is_student_assigned_to_exam(student_user_id: int, exam_id: int) -> bool:
    return (
        ExamAssignment.query.filter_by(exam_id=exam_id, student_user_id=student_user_id).first()
        is not None
    )


def get_exam_for_monitor_or_404(user: User, exam_id: int) -> Exam:
    exam = db.session.get(Exam, exam_id)
    if exam is None:
        abort(404)
    if not can_monitor_exam(user, exam):
        # Hide existence of another teacher's exam to limit enumeration.
        abort(404)
    return exam


def get_exam_for_manage_or_404(user: User, exam_id: int) -> Exam:
    exam = db.session.get(Exam, exam_id)
    if exam is None:
        abort(404)
    if not can_manage_exam(user, exam):
        abort(404 if not can_monitor_exam(user, exam) else 403)
    return exam


class SlidingRateLimiter:
    """Thread-safe sliding window rate limiter (login attempts & browser events)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._lockouts: dict[str, float] = {}

    def is_locked(self, key: str) -> tuple[bool, int]:
        now = time.monotonic()
        with self._lock:
            until = self._lockouts.get(key, 0.0)
            if until > now:
                return True, int(until - now) + 1
            if key in self._lockouts:
                del self._lockouts[key]
            return False, 0

    def record_hit(
        self,
        key: str,
        *,
        max_hits: int,
        window_seconds: int,
        lockout_seconds: int = 0,
    ) -> bool:
        """Returns True if allowed, False if limit exceeded."""
        now = time.monotonic()
        with self._lock:
            until = self._lockouts.get(key, 0.0)
            if until > now:
                return False
            q = self._buckets[key]
            cutoff = now - window_seconds
            while q and q[0] < cutoff:
                q.popleft()
            if len(q) >= max_hits:
                if lockout_seconds > 0:
                    self._lockouts[key] = now + lockout_seconds
                return False
            q.append(now)
            if len(q) >= max_hits and lockout_seconds > 0:
                self._lockouts[key] = now + lockout_seconds
            return True

    def reset(self, key: str) -> None:
        with self._lock:
            self._buckets.pop(key, None)
            self._lockouts.pop(key, None)


login_rate_limiter = SlidingRateLimiter()
event_rate_limiter = SlidingRateLimiter()


def generate_totp_secret() -> str:
    return pyotp.random_base32()


def verify_totp_code(secret: str | None, code: str | None) -> bool:
    if not secret or not code:
        return False
    cleaned = "".join(ch for ch in str(code) if ch.isdigit())
    if len(cleaned) != 6:
        return False
    return pyotp.TOTP(secret).verify(cleaned, valid_window=1)


def totp_qr_data_uri(secret: str, account_email: str, issuer: str = "Smart ExamGuard") -> str:
    uri = pyotp.TOTP(secret).provisioning_uri(name=account_email, issuer_name=issuer)
    img = qrcode.make(uri)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def enforce_password_change_redirect():
    """Redirects authenticated users with must_change_password=True."""
    if not current_user.is_authenticated:
        return None
    if not current_user.must_change_password:
        return None
    allowed_endpoints = {
        "auth.change_password",
        "auth.logout",
        "static",
        "main.health",
        "main.health_ready",
        "main.health_vision",
    }
    if request.endpoint in allowed_endpoints:
        return None
    if _wants_json():
        return jsonify({"error": "Password change required before continuing."}), 403
    flash("Please set a new personal password before accessing the platform.", "warning")
    return redirect(url_for("auth.change_password"))


def safe_redirect_target(target: str | None, fallback: str) -> str:
    if not target:
        return fallback
    if target.startswith("/") and not target.startswith("//") and "\\" not in target:
        return target
    return fallback
