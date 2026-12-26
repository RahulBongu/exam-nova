"""Authenticated & resource-authorized Socket.IO event handlers."""

from __future__ import annotations

from flask_login import current_user
from flask_socketio import ConnectionRefusedError, emit, join_room, leave_room

from app.extensions import db
from app.models.exams import Exam, ExamAssignment
from app.services.security import can_monitor_exam, can_monitor_hall


def register_socket_handlers(sio) -> None:
    """Explicitly registers handlers on the active SocketIO server instance
    so multiple create_app() calls (e.g. pytest) always have auth guards active.
    """

    @sio.on("connect")
    def on_connect():
        if not current_user.is_authenticated or not current_user.is_active:
            raise ConnectionRefusedError("authentication required")
        if current_user.is_student:
            join_room(f"student:{current_user.id}:session")
        emit("connected", {"role": current_user.role, "user_id": current_user.id})

    @sio.on("join_exam_monitor")
    def on_join_exam_monitor(data):
        if not current_user.is_authenticated or current_user.role not in ("admin", "teacher"):
            emit("auth_error", {"error": "Forbidden: monitor role required."})
            return {"ok": False, "error": "forbidden"}
        exam_id = (data or {}).get("exam_id")
        if not isinstance(exam_id, int):
            return {"ok": False, "error": "invalid_exam_id"}
        exam = db.session.get(Exam, exam_id)
        if exam is None or not can_monitor_exam(current_user, exam):
            emit("auth_error", {"error": "Not authorized for this examination."})
            return {"ok": False, "error": "not_authorized"}
        room = f"exam:{exam.id}:monitors"
        join_room(room)
        emit("joined_room", {"room": room})
        return {"ok": True, "room": room}

    @sio.on("leave_exam_monitor")
    def on_leave_exam_monitor(data):
        exam_id = (data or {}).get("exam_id")
        if isinstance(exam_id, int):
            leave_room(f"exam:{exam_id}:monitors")
        return {"ok": True}

    @sio.on("join_hall_monitor")
    def on_join_hall_monitor(data):
        if not current_user.is_authenticated or current_user.role not in ("admin", "teacher"):
            emit("auth_error", {"error": "Forbidden."})
            return {"ok": False, "error": "forbidden"}
        hall_id = (data or {}).get("hall_id")
        exam_id = (data or {}).get("exam_id")
        if not isinstance(hall_id, int):
            return {"ok": False, "error": "invalid_hall_id"}
        if not can_monitor_hall(current_user, hall_id, exam_id if isinstance(exam_id, int) else None):
            emit("auth_error", {"error": "Not authorized for this hall."})
            return {"ok": False, "error": "not_authorized"}
        room = f"hall:{hall_id}:monitors"
        join_room(room)
        emit("joined_room", {"room": room})
        return {"ok": True, "room": room}

    @sio.on("join_student_exam")
    def on_join_student_exam(data):
        if not current_user.is_authenticated or not current_user.is_student:
            return {"ok": False, "error": "forbidden"}
        exam_id = (data or {}).get("exam_id")
        if not isinstance(exam_id, int):
            return {"ok": False, "error": "invalid_exam_id"}
        asgn = ExamAssignment.query.filter_by(exam_id=exam_id, student_user_id=current_user.id).first()
        if asgn is None:
            return {"ok": False, "error": "not_assigned"}
        room = f"student:{current_user.id}:session"
        join_room(room)
        return {"ok": True, "room": room}
