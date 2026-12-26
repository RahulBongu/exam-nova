"""Pure detection rule functions for offline examination halls.

Separated completely from model inference so pytest can verify every threshold,
geometry edge case, and cooldown without video hardware or weights.
All emitted events are weak review signals ("needs review"), never proof of misconduct.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from app.services.monitoring_rules import HALL_THRESHOLDS


@dataclass(frozen=True)
class SeatZone:
    seat_id: int
    seat_label: str
    row_index: int
    col_index: int
    # Polygon vertices normalized to [0..1]x[0..1] (rect or arbitrary polygon)
    polygon: tuple[tuple[float, float], ...]
    assigned_student_id: int | None = None


@dataclass(frozen=True)
class DetectionBox:
    label: str  # "person", "cell phone", etc.
    confidence: float
    # Normalized [x1, y1, x2, y2] in 0..1
    x1: float
    y1: float
    x2: float
    y2: float

    @property
    def center(self) -> tuple[float, float]:
        return ((self.x1 + self.x2) / 2.0, (self.y1 + self.y2) / 2.0)


@dataclass(frozen=True)
class HeadTurnObservation:
    seat_id: int
    direction: str  # "left", "right"
    timestamp: float


@dataclass(frozen=True)
class WristObservation:
    source_seat_id: int
    # Normalized wrist/hand coordinate
    x: float
    y: float
    timestamp: float


@dataclass(frozen=True)
class HallEventCandidate:
    event_type: str
    priority: str
    seat_id: int | None
    seat_label: str | None
    student_user_id: int | None
    confidence: float | None
    summary: str
    timestamp: float


def point_in_polygon(px: float, py: float, polygon: tuple[tuple[float, float], ...]) -> bool:
    """Ray-casting point-in-polygon check (handles rectangles & arbitrary polygons)."""
    n = len(polygon)
    if n < 3:
        return False
    inside = False
    j = n - 1
    for i in range(n):
        xi, yi = polygon[i]
        xj, yj = polygon[j]
        intersects = ((yi > py) != (yj > py)) and (
            px < (xj - xi) * (py - yi) / ((yj - yi) or 1e-12) + xi
        )
        if intersects:
            inside = not inside
        j = i
    return inside


def _find_containing_zone(px: float, py: float, zones: list[SeatZone]) -> SeatZone | None:
    for z in zones:
        if point_in_polygon(px, py, z.polygon):
            return z
    return None


@dataclass
class HallRuleState:
    empty_since: dict[int, float] = field(default_factory=dict)
    head_turns: dict[int, list[float]] = field(default_factory=dict)
    arm_reach_since: dict[tuple[int, int], float] = field(default_factory=dict)


def evaluate_hall_frame(
    *,
    timestamp: float,
    zones: list[SeatZone],
    detections: list[DetectionBox],
    head_turns: list[HeadTurnObservation] | None = None,
    wrists: list[WristObservation] | None = None,
    state: HallRuleState | None = None,
    thresholds: dict | None = None,
) -> tuple[list[HallEventCandidate], HallRuleState]:
    """Evaluates normalized detections/pose against seat zones at a frame timestamp."""
    st = state if state is not None else HallRuleState()
    cfg = HALL_THRESHOLDS if thresholds is None else {**HALL_THRESHOLDS, **thresholds}
    events: list[HallEventCandidate] = []

    occupied_seat_ids: set[int] = set()
    phone_min = float(cfg["phone_min_confidence"])

    for det in detections:
        cx, cy = det.center
        lbl = det.label.strip().lower()
        zone = _find_containing_zone(cx, cy, zones)

        if lbl == "cell phone" and det.confidence >= phone_min:
            events.append(
                HallEventCandidate(
                    event_type="hall_phone_in_zone",
                    priority="high",
                    seat_id=zone.seat_id if zone else None,
                    seat_label=zone.seat_label if zone else None,
                    student_user_id=zone.assigned_student_id if zone else None,
                    confidence=round(float(det.confidence), 3),
                    summary=f"Possible phone observed in {'seat ' + zone.seat_label if zone else 'hall area'} (needs review)",
                    timestamp=timestamp,
                )
            )
        elif lbl == "person":
            if zone is not None:
                occupied_seat_ids.add(zone.seat_id)
            else:
                events.append(
                    HallEventCandidate(
                        event_type="hall_extra_person",
                        priority="medium",
                        seat_id=None,
                        seat_label=None,
                        student_user_id=None,
                        confidence=round(float(det.confidence), 3),
                        summary="Person observed outside mapped seat zones (needs review)",
                        timestamp=timestamp,
                    )
                )

    # Assigned mapped seat empty > 10s
    empty_limit = float(cfg["empty_seat_seconds"])
    for z in zones:
        if z.assigned_student_id is None:
            st.empty_since.pop(z.seat_id, None)
            continue
        if z.seat_id in occupied_seat_ids:
            st.empty_since.pop(z.seat_id, None)
        else:
            since = st.empty_since.setdefault(z.seat_id, timestamp)
            if (timestamp - since) > empty_limit:
                events.append(
                    HallEventCandidate(
                        event_type="hall_seat_empty",
                        priority="medium",
                        seat_id=z.seat_id,
                        seat_label=z.seat_label,
                        student_user_id=z.assigned_student_id,
                        confidence=None,
                        summary=f"Mapped seat {z.seat_label} appeared empty for over {int(empty_limit)}s (needs review)",
                        timestamp=timestamp,
                    )
                )

    # Repeated head turns toward a neighbor zone: 3 in 60s
    turn_limit = int(cfg["head_turn_count"])
    turn_window = float(cfg["head_turn_window_seconds"])
    zone_by_id = {z.seat_id: z for z in zones}
    if head_turns:
        for ht in head_turns:
            history = [t for t in st.head_turns.get(ht.seat_id, []) if (ht.timestamp - t) <= turn_window]
            history.append(ht.timestamp)
            st.head_turns[ht.seat_id] = history
            if len(history) >= turn_limit:
                z = zone_by_id.get(ht.seat_id)
                events.append(
                    HallEventCandidate(
                        event_type="hall_repeated_head_turn",
                        priority="low",
                        seat_id=ht.seat_id,
                        seat_label=z.seat_label if z else None,
                        student_user_id=z.assigned_student_id if z else None,
                        confidence=None,
                        summary=f"{len(history)} head turns toward neighboring zone in {int(turn_window)}s (needs review)",
                        timestamp=ht.timestamp,
                    )
                )

    # Hand/arm reaching into neighboring zone > 2s
    reach_limit = float(cfg["arm_reach_seconds"])
    active_reach_keys: set[tuple[int, int]] = set()
    if wrists:
        for w in wrists:
            target = _find_containing_zone(w.x, w.y, zones)
            if target is None or target.seat_id == w.source_seat_id:
                continue
            key = (w.source_seat_id, target.seat_id)
            active_reach_keys.add(key)
            since = st.arm_reach_since.setdefault(key, w.timestamp)
            if (w.timestamp - since) > reach_limit:
                src = zone_by_id.get(w.source_seat_id)
                events.append(
                    HallEventCandidate(
                        event_type="hall_arm_reach",
                        priority="medium",
                        seat_id=w.source_seat_id,
                        seat_label=src.seat_label if src else None,
                        student_user_id=src.assigned_student_id if src else None,
                        confidence=None,
                        summary=f"Arm/hand near neighboring seat {target.seat_label} for >{int(reach_limit)}s (needs review)",
                        timestamp=w.timestamp,
                    )
                )
    # Clear ended reaches
    for key in list(st.arm_reach_since.keys()):
        if key not in active_reach_keys:
            del st.arm_reach_since[key]

    return events, st
