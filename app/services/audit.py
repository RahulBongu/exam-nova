from __future__ import annotations

import json
from typing import Any

from flask import has_request_context, request
from flask_login import current_user

from app.extensions import db
from app.models.ops import AuditLog

_SENSITIVE_KEYS = {
    "password",
    "new_password",
    "old_password",
    "password_hash",
    "totp_secret",
    "secret",
    "token",
    "session_id",
    "csrf_token",
    "image_data",
    "snapshot",
    "exam_password",
}


def _scrub(data: Any) -> Any:
    if isinstance(data, dict):
        return {
            k: ("[REDACTED]" if str(k).lower() in _SENSITIVE_KEYS else _scrub(v))
            for k, v in data.items()
        }
    if isinstance(data, list):
        return [_scrub(x) for x in data]
    return data


def log_audit(
    action: str,
    summary: str,
    *,
    actor_user_id: int | None = None,
    actor_role: str | None = None,
    target_type: str | None = None,
    target_id: int | str | None = None,
    details: dict | None = None,
    commit: bool = False,
) -> AuditLog:
    ip_addr = None
    if actor_user_id is None and has_request_context() and getattr(current_user, "is_authenticated", False):
        actor_user_id = current_user.id
        actor_role = actor_role or current_user.role
    if has_request_context():
        ip_addr = request.remote_addr

    entry = AuditLog(
        actor_user_id=actor_user_id,
        actor_role=actor_role,
        action=action[:80],
        target_type=target_type[:64] if target_type else None,
        target_id=str(target_id)[:64] if target_id is not None else None,
        summary=summary[:255],
        details_json=json.dumps(_scrub(details)) if details else None,
        ip_address=ip_addr[:64] if ip_addr else None,
    )
    db.session.add(entry)
    if commit:
        db.session.commit()
    return entry
