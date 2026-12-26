from __future__ import annotations

import json
import secrets
from datetime import datetime, timezone

from flask import Response, abort, current_app, flash, jsonify, redirect, render_template, request, url_for
from flask_login import current_user

from app.extensions import db, socketio
from app.models.exams import Exam, ExamAssignment, ExamAttempt
from app.models.monitoring import Incident, IncidentEvent, MonitoringSession, ProctoringEvent
from app.models.ops import Notification
from app.models.users import User, utcnow
from app.online_monitoring import bp
from app.services.audit import log_audit
from app.services.evidence_storage import decode_data_url_image, save_evidence_bytes
from app.services.live_cache import live_snapshot_cache
from app.services.monitoring_rules import (
    CLIENT_ALLOWED_EVENTS,
    EVENT_RULES,
    cooldown_tracker,
    get_rule_config_snapshot,
)
from app.services.security import (
    can_monitor_exam,
    event_rate_limiter,
    get_exam_for_monitor_or_404,
    roles_required,
    teacher_exam_ids,
)
from app.services.vision_status import get_vision_status


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _create_incident_for_event(ev: ProctoringEvent) -> Incident:
    code = f"INC-{ev.exam_id}-{secrets.token_hex(3).upper()}"
    rule = EVENT_RULES.get(ev.event_type)
    inc = Incident(
        incident_code=code,
        exam_id=ev.exam_id,
        student_user_id=ev.student_user_id,
        hall_id=ev.hall_id,
        seat_id=ev.seat_id,
        status="needs_review",
        priority=ev.severity,
        title=rule.label if rule else f"{ev.event_type} (needs review)",
    )
    db.session.add(inc)
    db.session.flush()
    db.session.add(IncidentEvent(incident_id=inc.id, event_id=ev.id))
    return inc


@bp.route("/")
@roles_required("admin", "teacher")
def index():
    if current_user.is_admin:
        exams = Exam.query.filter(Exam.mode.in_(("online", "hybrid"))).order_by(Exam.created_at.desc()).all()
    else:
        eids = teacher_exam_ids(current_user)
        exams = (
            Exam.query.filter(Exam.id.in_(eids or {-1}), Exam.mode.in_(("online", "hybrid")))
            .order_by(Exam.created_at.desc())
            .all()
        )
    return render_template("monitoring/index.html", exams=exams)


@bp.route("/exam/<int:exam_id>")
@roles_required("admin", "teacher")
def live_exam(exam_id: int):
    exam = get_exam_for_monitor_or_404(current_user, exam_id)
    assignments = ExamAssignment.query.filter_by(exam_id=exam.id).all()
    attempts_by_sid = {a.student_user_id: a for a in ExamAttempt.query.filter_by(exam_id=exam.id).all()}
    sessions_by_sid = {
        s.student_user_id: s for s in MonitoringSession.query.filter_by(exam_id=exam.id).all()
    }
    now = utcnow()

    student_cards = []
    for asgn in assignments:
        st = asgn.student
        att = attempts_by_sid.get(st.id)
        ms = sessions_by_sid.get(st.id)
        hb_age = None
        if att and att.last_heartbeat_at:
            hb_age = int((now - _as_utc(att.last_heartbeat_at)).total_seconds())
        answered_count = len(att.answers) if att else 0
        total_q = len(json.loads(att.layout_json)["questions"]) if att else len(exam.exam_questions)
        snap_present = live_snapshot_cache.get(exam.id, st.id) is not None
        conn_state = "not_started"
        if att:
            if att.status in ("submitted", "auto_submitted", "graded"):
                conn_state = "submitted"
            elif hb_age is not None and hb_age > 15:
                conn_state = "heartbeat_absent"
            else:
                conn_state = "connected"
        student_cards.append(
            {
                "student": st,
                "roll": st.student_profile.roll_number if st.student_profile else st.username,
                "attempt": att,
                "session": ms,
                "conn_state": conn_state,
                "hb_age": hb_age,
                "answered_count": answered_count,
                "total_q": total_q,
                "snap_present": snap_present,
                "exempt": bool(asgn.monitoring_exempt or (st.student_profile and st.student_profile.monitoring_exemption)),
            }
        )

    events = (
        ProctoringEvent.query.filter_by(exam_id=exam.id)
        .order_by(ProctoringEvent.observed_at.desc())
        .limit(80)
        .all()
    )
    return render_template(
        "monitoring/live_exam.html",
        exam=exam,
        student_cards=student_cards,
        events=events,
        rules=get_rule_config_snapshot(),
        vision=get_vision_status(),
    )


@bp.route("/rules")
@roles_required("admin", "teacher")
def rules_view():
    return jsonify(get_rule_config_snapshot())


@bp.route("/exam/<int:exam_id>/student/<int:student_id>/snapshot")
@roles_required("admin", "teacher")
def get_live_snapshot(exam_id: int, student_id: int):
    get_exam_for_monitor_or_404(current_user, exam_id)
    snap = live_snapshot_cache.get(
        exam_id,
        student_id,
        ttl_seconds=int(current_app.config.get("LIVE_SNAPSHOT_TTL_SECONDS", 30)),
    )
    if snap is None:
        return ("", 204)
    return Response(
        snap.jpeg_bytes,
        mimetype="image/jpeg",
        headers={"Cache-Control": "no-store, private"},
    )


@bp.route("/api/attempt/<int:attempt_id>/snapshot", methods=["POST"])
@roles_required("student")
def upload_live_snapshot(attempt_id: int):
    """Stores a low-res preview STRICTLY IN MEMORY (never written to disk)."""
    attempt = ExamAttempt.query.get_or_404(attempt_id)
    if attempt.student_user_id != current_user.id:
        abort(404)
    if attempt.status != "in_progress":
        return jsonify({"status": "ignored_finalized"}), 409

    if not event_rate_limiter.record_hit(
        f"snap:{current_user.id}:{attempt.id}", max_hits=30, window_seconds=60
    ):
        return jsonify({"error": "Snapshot rate limit exceeded."}), 429

    payload = request.get_json(silent=True) or {}
    img_url = payload.get("image_data") or ""
    max_b = int(current_app.config.get("LIVE_SNAPSHOT_MAX_BYTES", 350 * 1024))
    raw, err = decode_data_url_image(img_url, max_bytes=max_b)
    if not raw:
        return jsonify({"error": err}), 400

    ts_iso = utcnow().isoformat()
    live_snapshot_cache.put(
        attempt.exam_id,
        current_user.id,
        raw,
        ts_iso,
        ttl_seconds=int(current_app.config.get("LIVE_SNAPSHOT_TTL_SECONDS", 30)),
    )
    socketio.emit(
        "snapshot_updated",
        {
            "exam_id": attempt.exam_id,
            "student_user_id": current_user.id,
            "captured_at": ts_iso,
        },
        room=f"exam:{attempt.exam_id}:monitors",
    )
    return jsonify({"status": "cached_in_memory", "captured_at": ts_iso})


@bp.route("/api/attempt/<int:attempt_id>/event", methods=["POST"])
@roles_required("student")
def ingest_browser_event(attempt_id: int):
    """Validates, rate-limits, applies 30s cooldown, and stores browser/CV observations."""
    attempt = ExamAttempt.query.get_or_404(attempt_id)
    if attempt.student_user_id != current_user.id:
        abort(404)
    if attempt.status != "in_progress":
        return jsonify({"status": "ignored_finalized"}), 409

    if not event_rate_limiter.record_hit(
        f"ev:{current_user.id}:{attempt.id}", max_hits=40, window_seconds=60
    ):
        return jsonify({"error": "Event rate limit exceeded."}), 429

    payload = request.get_json(silent=True) or {}
    event_type = str(payload.get("event_type") or "").strip()
    if event_type not in CLIENT_ALLOWED_EVENTS:
        return jsonify({"error": f"Unsupported event_type '{event_type}'."}), 400

    rule = EVENT_RULES[event_type]
    now = utcnow()
    if not cooldown_tracker.allow(
        attempt.exam_id,
        current_user.id,
        event_type,
        now=now,
        cooldown_seconds=rule.cooldown_seconds,
    ):
        return jsonify({"status": "cooldown_suppressed", "event_type": event_type})

    source = str(payload.get("source") or "browser").strip()
    if source not in ("browser", "webcam_cv", "audio_transient"):
        source = "browser"
    conf = payload.get("confidence")
    if conf is not None:
        try:
            conf = max(0.0, min(1.0, float(conf)))
        except (TypeError, ValueError):
            conf = None

    model_info = str(payload.get("model_info") or "")[:160] or None
    detail = str(payload.get("detail") or "")[:200]

    # Store single JPEG evidence ONLY when camera monitoring is enabled, consent accepted, & valid image provided.
    ev_file = None
    img_url = payload.get("image_data")
    if (
        img_url
        and attempt.exam.monitoring_enabled
        and attempt.exam.require_webcam
        and attempt.consent_accepted_at is not None
    ):
        max_b = int(current_app.config.get("EVIDENCE_MAX_BYTES", 2 * 1024 * 1024))
        raw, _ = decode_data_url_image(img_url, max_bytes=max_b)
        if raw:
            ev_file = save_evidence_bytes(
                raw, "image/jpeg", source="online_event", exam_id=attempt.exam_id
            )

    summary = f"{rule.label}" + (f" — {detail}" if detail else "")
    ev = ProctoringEvent(
        exam_id=attempt.exam_id,
        student_user_id=current_user.id,
        attempt_id=attempt.id,
        event_type=event_type,
        source=source,
        severity=rule.priority,
        confidence=conf,
        model_info=model_info,
        threshold_info=rule.trigger_description[:160],
        summary=summary[:255],
        metadata_json=json.dumps({"detail": detail}) if detail else None,
        evidence_file_id=ev_file.id if ev_file else None,
        observed_at=now,
    )
    db.session.add(ev)
    db.session.flush()
    incident = _create_incident_for_event(ev)
    db.session.commit()

    socketio.emit(
        "monitoring_event",
        {
            "event_uid": ev.event_uid,
            "incident_id": incident.id,
            "incident_code": incident.incident_code,
            "exam_id": ev.exam_id,
            "student_user_id": current_user.id,
            "student_name": current_user.full_name,
            "event_type": ev.event_type,
            "label": rule.label,
            "severity": ev.severity,
            "source": ev.source,
            "summary": ev.summary,
            "has_evidence": ev_file is not None,
            "observed_at": ev.observed_at.isoformat(),
        },
        room=f"exam:{ev.exam_id}:monitors",
    )
    return jsonify(
        {
            "status": "recorded",
            "event_uid": ev.event_uid,
            "incident_id": incident.id,
            "has_evidence": ev_file is not None,
            "notice": "Event logged for human review. It is not a conclusion.",
        }
    )


@bp.route("/exam/<int:exam_id>/warn/<int:student_id>", methods=["POST"])
@roles_required("admin", "teacher")
def send_student_warning(exam_id: int, student_id: int):
    exam = get_exam_for_monitor_or_404(current_user, exam_id)
    if not ExamAssignment.query.filter_by(exam_id=exam.id, student_user_id=student_id).first():
        abort(404)
    message = (request.form.get("message") or "").strip()
    if not message:
        message = "Please keep your focus on the examination screen and contact your invigilator if you need help."
    message = message[:400]

    db.session.add(
        Notification(
            user_id=student_id,
            category="exam_notice",
            title=f"Invigilator notice — {exam.code}",
            body=message,
            link_url=url_for("exams.my_exams"),
        )
    )
    log_audit(
        "monitoring.warning_sent",
        f"Sent neutral notice to student #{student_id} in exam #{exam.id}",
        target_type="exam",
        target_id=exam.id,
        details={"message": message},
    )
    db.session.commit()

    socketio.emit(
        "student_notice",
        {"exam_id": exam.id, "message": message, "sent_at": utcnow().isoformat()},
        room=f"student:{student_id}:session",
    )
    if request.is_json or "application/json" in request.headers.get("Accept", ""):
        return jsonify({"status": "sent"})
    flash("Neutral notice delivered to student.", "success")
    return redirect(url_for("monitoring.live_exam", exam_id=exam.id))


@bp.route("/event/<int:event_id>/ack", methods=["POST"])
@roles_required("admin", "teacher")
def acknowledge_event(event_id: int):
    ev = ProctoringEvent.query.get_or_404(event_id)
    if not can_monitor_exam(current_user, ev.exam):
        abort(404)
    ev.acknowledged = True
    ev.acknowledged_by_id = current_user.id
    log_audit("monitoring.event_ack", f"Acknowledged event {ev.event_uid}", target_type="proctoring_event", target_id=ev.id)
    db.session.commit()
    if request.is_json or "application/json" in request.headers.get("Accept", ""):
        return jsonify({"status": "acknowledged"})
    flash("Event acknowledged.", "info")
    return redirect(url_for("monitoring.live_exam", exam_id=ev.exam_id))
