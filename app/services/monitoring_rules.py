"""Single source of truth for monitoring thresholds, cooldowns, neutral wording,
and validated incident status transitions.

All monitoring signals are observations marked "needs review" or "suspicious event"
and MUST NEVER automatically declare guilt, impose penalties, block results, or alter marks.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import threading


@dataclass(frozen=True)
class EventRuleSpec:
    event_type: str
    label: str
    priority: str  # low, medium, high
    trigger_description: str
    neutral_explanation: str
    threshold_seconds: float = 0.0
    min_confidence: float | None = None
    consecutive_checks: int = 1
    cooldown_seconds: int = 30
    requires_model: str | None = None


DEFAULT_COOLDOWN_SECONDS = 30

EVENT_RULES: dict[str, EventRuleSpec] = {
    "face_absent": EventRuleSpec(
        event_type="face_absent",
        label="Face not visible (needs review)",
        priority="medium",
        trigger_description="Continuously absent for > 5 seconds",
        neutral_explanation="No face was observed in the camera frame for over 5 seconds. Lighting, camera angle, or stepping briefly out of frame can cause this.",
        threshold_seconds=5.0,
        requires_model="face_landmarker",
    ),
    "multiple_faces": EventRuleSpec(
        event_type="multiple_faces",
        label="More than one face observed (needs review)",
        priority="high",
        trigger_description="More than one face continuously for > 2 seconds",
        neutral_explanation="Multiple faces were estimated in the camera view. Someone walking behind the student or a poster can trigger this signal.",
        threshold_seconds=2.0,
        requires_model="face_landmarker",
    ),
    "head_turned": EventRuleSpec(
        event_type="head_turned",
        label="Sustained head turn or downward gaze (needs review)",
        priority="low",
        trigger_description="Yaw > 30 deg or downward pitch > 20 deg for > 4 seconds",
        neutral_explanation="Head orientation deviated from calibration for over 4 seconds. Writing notes, reading a prompt, or stretching can trigger this.",
        threshold_seconds=4.0,
        requires_model="face_landmarker",
    ),
    "phone_detected": EventRuleSpec(
        event_type="phone_detected",
        label="Possible mobile phone in frame (needs review)",
        priority="high",
        trigger_description="Confidence >= 0.50 in 3 consecutive inference checks",
        neutral_explanation="An object detector flagged a possible phone-shaped object. Reflections, wallets, or calculators can cause false positives.",
        min_confidence=0.50,
        consecutive_checks=3,
        requires_model="object_detector",
    ),
    "sustained_speech": EventRuleSpec(
        event_type="sustained_speech",
        label="Sustained sound above threshold (needs review)",
        priority="low",
        trigger_description="Transient RMS above threshold for > 4 seconds (no audio saved)",
        neutral_explanation="Background speech-level audio volume persisted for over 4 seconds. Traffic, fans, or shared rooms can cause this. No audio is recorded.",
        threshold_seconds=4.0,
    ),
    "tab_hidden": EventRuleSpec(
        event_type="tab_hidden",
        label="Exam tab hidden or window unfocused (needs review)",
        priority="medium",
        trigger_description="Immediate visibilitychange / blur event",
        neutral_explanation="The exam browser tab lost focus. System notifications, battery warnings, or accidental clicks can trigger this; it is not proof of misconduct.",
    ),
    "fullscreen_exit": EventRuleSpec(
        event_type="fullscreen_exit",
        label="Fullscreen exited (needs review)",
        priority="medium",
        trigger_description="Immediate fullscreenchange exit event",
        neutral_explanation="The exam window left fullscreen mode. Pressing Escape or OS dialogs can cause this.",
    ),
    "copy_paste_attempt": EventRuleSpec(
        event_type="copy_paste_attempt",
        label="Copy/paste or context menu action (needs review)",
        priority="low",
        trigger_description="Copy, paste, or right-click triggered inside exam UI",
        neutral_explanation="A clipboard or context-menu shortcut was used inside the exam page and blocked where permitted.",
    ),
    "device_stopped": EventRuleSpec(
        event_type="device_stopped",
        label="Camera or microphone stopped (needs review)",
        priority="high",
        trigger_description="Required media track ended or permission revoked",
        neutral_explanation="A required camera or microphone feed stopped. Hardware disconnects or browser permission resets can trigger this.",
    ),
    "heartbeat_absent": EventRuleSpec(
        event_type="heartbeat_absent",
        label="Session heartbeat absent (needs review)",
        priority="high",
        trigger_description="No server heartbeat received for > 15 seconds",
        neutral_explanation="The browser stopped sending status heartbeats for over 15 seconds. Network drops or device sleep can cause this.",
        threshold_seconds=15.0,
    ),
    "concurrent_login": EventRuleSpec(
        event_type="concurrent_login",
        label="Second login detected for active attempt (needs review)",
        priority="high",
        trigger_description="Server observed a second session token during an active attempt",
        neutral_explanation="Another sign-in occurred for the same student account while an attempt was active. Switching devices after a crash can trigger this.",
    ),
    "extra_display": EventRuleSpec(
        event_type="extra_display",
        label="Extra display reported (needs review)",
        priority="medium",
        trigger_description="Reported only when browser Screen Details / isExtended API is available",
        neutral_explanation="The browser reported an extended display. Note: normal browsers cannot reliably detect every external display or device.",
    ),
    # Offline hall rule events (pure functions emit these types)
    "hall_phone_in_zone": EventRuleSpec(
        event_type="hall_phone_in_zone",
        label="Possible phone in mapped seat zone (needs review)",
        priority="high",
        trigger_description="Object detector observed cell phone within a mapped seat polygon",
        neutral_explanation="A possible phone-like object overlapped a mapped seat area. Human invigilator verification is required.",
        min_confidence=0.50,
    ),
    "hall_seat_empty": EventRuleSpec(
        event_type="hall_seat_empty",
        label="Mapped seat empty > 10s (needs review)",
        priority="medium",
        trigger_description="No person detected inside assigned seat zone for > 10 seconds",
        neutral_explanation="An assigned seat appeared unoccupied for over 10 seconds. Approved washroom breaks or occlusion can cause this.",
        threshold_seconds=10.0,
    ),
    "hall_extra_person": EventRuleSpec(
        event_type="hall_extra_person",
        label="Extra person outside seat zones (needs review)",
        priority="medium",
        trigger_description="Person detected outside mapped seat zones",
        neutral_explanation="A person appeared outside mapped seating zones. Authorized invigilators or staff moving down aisles can trigger this.",
    ),
    "hall_repeated_head_turn": EventRuleSpec(
        event_type="hall_repeated_head_turn",
        label="Repeated head turns toward neighbor (needs review)",
        priority="low",
        trigger_description="3 head turns toward a neighboring zone within 60 seconds",
        neutral_explanation="Three head-turn observations occurred within 60 seconds. Weak signal requiring human context.",
        threshold_seconds=60.0,
    ),
    "hall_arm_reach": EventRuleSpec(
        event_type="hall_arm_reach",
        label="Arm/hand reaching into neighbor zone (needs review)",
        priority="medium",
        trigger_description="Wrist/hand keypoint inside adjacent seat zone for > 2 seconds",
        neutral_explanation="A pose observation placed a hand/arm near an adjacent seat zone for over 2 seconds. Passing stationery or stretching can cause this.",
        threshold_seconds=2.0,
    ),
    "manual_observation": EventRuleSpec(
        event_type="manual_observation",
        label="Invigilator observation (needs review)",
        priority="medium",
        trigger_description="Entered manually by authorized teacher/invigilator",
        neutral_explanation="Observation logged manually by an invigilator for formal review.",
    ),
    "id_verification_review": EventRuleSpec(
        event_type="id_verification_review",
        label="Identity verification needs manual check",
        priority="medium",
        trigger_description="Live snapshot comparison was uncertain, unavailable, or skipped",
        neutral_explanation="The system never auto-denies an exam from face matching. An invigilator should verify the student manually.",
    ),
}

HALL_THRESHOLDS = {
    "empty_seat_seconds": 10.0,
    "head_turn_count": 3,
    "head_turn_window_seconds": 60.0,
    "arm_reach_seconds": 2.0,
    "phone_min_confidence": 0.50,
}

# Allowed client-submitted browser event types (server-only events excluded).
CLIENT_ALLOWED_EVENTS = {
    "face_absent",
    "multiple_faces",
    "head_turned",
    "phone_detected",
    "sustained_speech",
    "tab_hidden",
    "fullscreen_exit",
    "copy_paste_attempt",
    "device_stopped",
    "extra_display",
}

INCIDENT_STATUSES = (
    "needs_review",
    "under_review",
    "false_positive",
    "escalated",
    "resolved",
    "closed",
)

# Server-validated state transitions for human review workflow
ALLOWED_INCIDENT_TRANSITIONS: dict[str, set[str]] = {
    "needs_review": {"under_review", "false_positive", "escalated", "resolved"},
    "under_review": {"false_positive", "escalated", "resolved", "needs_review"},
    "escalated": {"under_review", "resolved", "false_positive"},
    "false_positive": {"closed", "under_review"},
    "resolved": {"closed", "under_review"},
    "closed": {"under_review"},
}


def can_transition_incident(from_status: str, to_status: str) -> bool:
    if to_status not in INCIDENT_STATUSES:
        return False
    return to_status in ALLOWED_INCIDENT_TRANSITIONS.get(from_status, set())


class EventCooldownTracker:
    """Thread-safe cooldown tracker preventing alert flooding (default 30s per exam/student/type)."""

    def __init__(self, default_cooldown_seconds: int = DEFAULT_COOLDOWN_SECONDS) -> None:
        self._lock = threading.Lock()
        self._last_seen: dict[tuple[int, int | None, str], datetime] = {}
        self.default_cooldown_seconds = default_cooldown_seconds

    def allow(
        self,
        exam_id: int,
        student_user_id: int | None,
        event_type: str,
        now: datetime | None = None,
        cooldown_seconds: int | None = None,
    ) -> bool:
        ts = now or datetime.now(timezone.utc)
        cd = self.default_cooldown_seconds if cooldown_seconds is None else cooldown_seconds
        key = (exam_id, student_user_id, event_type)
        with self._lock:
            prev = self._last_seen.get(key)
            if prev is not None and (ts - prev).total_seconds() < cd:
                return False
            self._last_seen[key] = ts
            return True

    def reset(self) -> None:
        with self._lock:
            self._last_seen.clear()


cooldown_tracker = EventCooldownTracker()


def get_rule_config_snapshot() -> dict:
    return {
        "default_cooldown_seconds": DEFAULT_COOLDOWN_SECONDS,
        "heartbeat_timeout_seconds": 15,
        "hall_thresholds": dict(HALL_THRESHOLDS),
        "rules": [
            {
                "event_type": r.event_type,
                "label": r.label,
                "priority": r.priority,
                "trigger_description": r.trigger_description,
                "neutral_explanation": r.neutral_explanation,
                "cooldown_seconds": r.cooldown_seconds,
                "requires_model": r.requires_model,
            }
            for r in EVENT_RULES.values()
        ],
    }
