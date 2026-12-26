"""Conservative collusion-review analyzer over stable option_key IDs.

Rule (documented in code & UI):
Compare only pairs of students who share the same canonical ExamVersion question set.
Let:
  W_both_wrong   = count of objective questions where BOTH students selected an incorrect option
                   (same or different incorrect option).
  W_shared_same  = count of objective questions where BOTH students selected the EXACT SAME
                   incorrect option_key (or exact same incorrect key set for mcq_multi).
Flag a pair for human review ("needs review") iff:
  W_shared_same >= 4  AND  (W_shared_same / W_both_wrong) >= 0.75

Similarity is NOT proof of cheating. This report is strictly teacher/admin-only.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field


MIN_SHARED_WRONG = 4
MIN_RATIO = 0.75


@dataclass
class ResponseBundle:
    student_user_id: int
    student_name: str
    roll_number: str
    exam_version_id: int
    paper_set_label: str
    # question_id -> tuple(sorted(selected option_keys))
    selected_by_qid: dict[int, tuple[str, ...]]
    seat_row: int | None = None
    seat_col: int | None = None
    seat_label: str | None = None


@dataclass
class MatchedQuestion:
    question_id: int
    prompt_text: str
    selected_option_keys: tuple[str, ...]
    selected_texts: list[str]
    correct_texts: list[str]


@dataclass
class CollusionPairResult:
    student_a_id: int
    student_a_name: str
    student_a_roll: str
    student_a_set: str
    student_a_seat: str | None
    student_b_id: int
    student_b_name: str
    student_b_roll: str
    student_b_set: str
    student_b_seat: str | None
    shared_same_wrong: int
    both_wrong: int
    ratio: float
    seat_distance: float | None
    matched_questions: list[MatchedQuestion] = field(default_factory=list)
    exam_version_id: int = 0


def analyze_collusion_pairs(
    snapshot: dict,
    bundles: list[ResponseBundle],
    *,
    min_shared_wrong: int = MIN_SHARED_WRONG,
    min_ratio: float = MIN_RATIO,
) -> list[CollusionPairResult]:
    """Pure function comparing objective responses via stable option_key IDs."""
    # Map objective questions -> canonical correct option_key tuple + option text lookup
    objective_meta: dict[int, dict] = {}
    for q in snapshot.get("questions", []):
        if q.get("question_type") not in ("mcq_single", "mcq_multi", "true_false"):
            continue
        qid = int(q["question_id"])
        opts = q.get("options", [])
        correct_keys = tuple(sorted(o["option_key"] for o in opts if o.get("is_correct")))
        opt_text = {o["option_key"]: o["text"] for o in opts}
        valid_keys = set(opt_text.keys())
        objective_meta[qid] = {
            "prompt": q.get("prompt_text", ""),
            "correct_keys": correct_keys,
            "opt_text": opt_text,
            "valid_keys": valid_keys,
        }

    flagged: list[CollusionPairResult] = []
    n = len(bundles)
    for i in range(n):
        a = bundles[i]
        for j in range(i + 1, n):
            b = bundles[j]
            # Only compare compatible exam versions (same canonical snapshot).
            if a.exam_version_id != b.exam_version_id:
                continue

            both_wrong = 0
            shared_same = 0
            matches: list[MatchedQuestion] = []

            for qid, meta in objective_meta.items():
                sel_a = tuple(sorted(k for k in a.selected_by_qid.get(qid, ()) if k in meta["valid_keys"]))
                sel_b = tuple(sorted(k for k in b.selected_by_qid.get(qid, ()) if k in meta["valid_keys"]))
                if not sel_a or not sel_b:
                    continue
                a_wrong = sel_a != meta["correct_keys"]
                b_wrong = sel_b != meta["correct_keys"]
                if a_wrong and b_wrong:
                    both_wrong += 1
                    if sel_a == sel_b:
                        shared_same += 1
                        matches.append(
                            MatchedQuestion(
                                question_id=qid,
                                prompt_text=meta["prompt"],
                                selected_option_keys=sel_a,
                                selected_texts=[meta["opt_text"][k] for k in sel_a],
                                correct_texts=[meta["opt_text"][k] for k in meta["correct_keys"]],
                            )
                        )

            if both_wrong == 0:
                continue
            ratio = shared_same / both_wrong
            if shared_same >= min_shared_wrong and ratio >= min_ratio:
                dist = None
                if (
                    a.seat_row is not None
                    and a.seat_col is not None
                    and b.seat_row is not None
                    and b.seat_col is not None
                ):
                    dist = round(math.hypot(a.seat_row - b.seat_row, a.seat_col - b.seat_col), 2)
                flagged.append(
                    CollusionPairResult(
                        student_a_id=a.student_user_id,
                        student_a_name=a.student_name,
                        student_a_roll=a.roll_number,
                        student_a_set=a.paper_set_label,
                        student_a_seat=a.seat_label,
                        student_b_id=b.student_user_id,
                        student_b_name=b.student_name,
                        student_b_roll=b.roll_number,
                        student_b_set=b.paper_set_label,
                        student_b_seat=b.seat_label,
                        shared_same_wrong=shared_same,
                        both_wrong=both_wrong,
                        ratio=round(ratio, 4),
                        seat_distance=dist,
                        matched_questions=matches,
                        exam_version_id=a.exam_version_id,
                    )
                )

    flagged.sort(key=lambda r: (r.shared_same_wrong, r.ratio), reverse=True)
    return flagged


def analyze_exam_collusion(exam_id: int) -> dict:
    """Loads persisted attempts & paper versions for an exam and runs collusion analysis."""
    from app.models.exams import ExamAttempt, ExamVersion
    from app.models.offline import SeatAssignment

    seat_map = {
        sa.student_user_id: sa for sa in SeatAssignment.query.filter_by(exam_id=exam_id).all()
    }
    versions = ExamVersion.query.filter_by(exam_id=exam_id).all()
    all_results: list[CollusionPairResult] = []
    pairs_checked = 0

    for ver in versions:
        attempts = ExamAttempt.query.filter_by(exam_id=exam_id, exam_version_id=ver.id).all()
        if len(attempts) < 2:
            continue
        snap = json.loads(ver.snapshot_json)
        bundles: list[ResponseBundle] = []
        for att in attempts:
            user = att.student
            roll = user.student_profile.roll_number if user.student_profile else user.username
            sa = seat_map.get(user.id)
            sel_map: dict[int, tuple[str, ...]] = {}
            for ans in att.answers:
                if ans.selected_option_keys_json:
                    try:
                        keys = json.loads(ans.selected_option_keys_json)
                        if isinstance(keys, list):
                            sel_map[int(ans.question_id)] = tuple(sorted(str(k) for k in keys))
                    except ValueError:
                        pass
            bundles.append(
                ResponseBundle(
                    student_user_id=user.id,
                    student_name=user.full_name,
                    roll_number=roll,
                    exam_version_id=ver.id,
                    paper_set_label=sa.paper_set_label if sa else (ver.set_label or "ONLINE"),
                    selected_by_qid=sel_map,
                    seat_row=sa.seat.row_index if sa else None,
                    seat_col=sa.seat.col_index if sa else None,
                    seat_label=sa.seat.seat_label if sa else None,
                )
            )
        n = len(bundles)
        pairs_checked += (n * (n - 1)) // 2
        all_results.extend(analyze_collusion_pairs(snap, bundles))

    return {
        "exam_id": exam_id,
        "min_shared_wrong": MIN_SHARED_WRONG,
        "min_ratio": MIN_RATIO,
        "pairs_checked": pairs_checked,
        "flagged_pairs": all_results,
    }
