"""Exam versioning, deterministic shuffling with stable option IDs,
authoritative server timing, auto-grading, and timeout finalization.
"""

from __future__ import annotations

import hashlib
import json
import random
from datetime import datetime, timedelta, timezone

from app.extensions import db
from app.models.exams import (
    AttemptAnswer,
    Exam,
    ExamAssignment,
    ExamAttempt,
    ExamVersion,
    GradeAudit,
    Result,
)
from app.models.users import utcnow


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def build_exam_snapshot(exam: Exam) -> dict:
    """Serializes questions & options with stable option_key IDs into immutable JSON."""
    items = []
    for eq in sorted(exam.exam_questions, key=lambda x: (x.sort_order, x.id)):
        q = eq.question
        marks = eq.marks_override if eq.marks_override is not None else q.marks
        neg = eq.negative_override if eq.negative_override is not None else q.negative_marks
        if not exam.negative_marking_enabled:
            neg = 0.0
        options = [
            {
                "option_key": opt.option_key,
                "text": opt.text,
                "is_correct": bool(opt.is_correct),
                "sort_order": opt.sort_order,
            }
            for opt in sorted(q.options, key=lambda o: (o.sort_order, o.id))
        ]
        items.append(
            {
                "question_id": q.id,
                "question_type": q.question_type,
                "topic": q.topic or "",
                "prompt_text": q.prompt_text,
                "marks": float(marks),
                "negative_marks": float(neg),
                "explanation": q.explanation or "",
                "allow_option_shuffle": bool(q.allow_option_shuffle),
                "options": options,
            }
        )
    return {
        "exam_id": exam.id,
        "title": exam.title,
        "duration_minutes": exam.duration_minutes,
        "pass_marks": float(exam.pass_marks),
        "negative_marking_enabled": bool(exam.negative_marking_enabled),
        "pool_size": exam.pool_size,
        "shuffle_questions": bool(exam.shuffle_questions),
        "shuffle_options": bool(exam.shuffle_options),
        "questions": items,
    }


def get_or_create_exam_version(
    exam: Exam, *, created_by_id: int | None = None, set_label: str = "ONLINE-V1", force_new: bool = False
) -> ExamVersion:
    if not force_new:
        existing = (
            ExamVersion.query.filter_by(exam_id=exam.id, set_label=set_label)
            .order_by(ExamVersion.version_number.desc())
            .first()
        )
        if existing:
            return existing
    latest = (
        ExamVersion.query.filter_by(exam_id=exam.id)
        .order_by(ExamVersion.version_number.desc())
        .first()
    )
    next_num = (latest.version_number + 1) if latest else 1
    snap = build_exam_snapshot(exam)
    ver = ExamVersion(
        exam_id=exam.id,
        version_number=next_num,
        set_label=set_label,
        snapshot_json=json.dumps(snap),
        created_by_id=created_by_id,
    )
    db.session.add(ver)
    db.session.flush()
    return ver


def generate_deterministic_layout(snapshot: dict, seed: str) -> dict:
    """Produces deterministic shuffled question & option order WITHOUT answer keys."""
    rng = random.Random(hashlib.sha256(seed.encode("utf-8")).hexdigest())
    questions = list(snapshot["questions"])

    pool_size = snapshot.get("pool_size")
    if pool_size and 0 < pool_size < len(questions):
        rng.shuffle(questions)
        questions = questions[:pool_size]
    elif snapshot.get("shuffle_questions", True):
        rng.shuffle(questions)

    safe_questions = []
    for idx, q in enumerate(questions, start=1):
        opts = list(q.get("options", []))
        if snapshot.get("shuffle_options", True) and q.get("allow_option_shuffle", True):
            if q["question_type"] in ("mcq_single", "mcq_multi"):
                rng.shuffle(opts)
        safe_opts = [
            {"option_key": o["option_key"], "text": o["text"]}
            for o in opts
        ]
        safe_questions.append(
            {
                "position": idx,
                "question_id": q["question_id"],
                "question_type": q["question_type"],
                "prompt_text": q["prompt_text"],
                "marks": q["marks"],
                "negative_marks": q["negative_marks"],
                "options": safe_opts,
            }
        )
    return {
        "exam_id": snapshot["exam_id"],
        "title": snapshot["title"],
        "questions": safe_questions,
        "total_marks": round(sum(q["marks"] for q in safe_questions), 2),
    }


def strip_answer_keys(layout_or_dict: dict) -> dict:
    """Defense-in-depth sanitizer ensuring no answer-key fields reach student payloads."""
    forbidden = {"is_correct", "correct_keys", "explanation", "answer_key"}

    def clean(obj):
        if isinstance(obj, dict):
            return {k: clean(v) for k, v in obj.items() if k not in forbidden}
        if isinstance(obj, list):
            return [clean(x) for x in obj]
        return obj

    return clean(layout_or_dict)


def compute_attempt_deadline(exam: Exam, assignment: ExamAssignment | None, started_at: datetime) -> datetime:
    extra = assignment.extra_time_minutes if assignment else 0
    dur_end = _as_utc(started_at) + timedelta(minutes=exam.duration_minutes + max(0, extra))
    exam_end = _as_utc(exam.ends_at)
    if exam_end is not None and extra == 0:
        return min(dur_end, exam_end)
    if exam_end is not None and extra > 0:
        return min(dur_end, exam_end + timedelta(minutes=extra))
    return dur_end


def is_attempt_expired(attempt: ExamAttempt, now: datetime | None = None) -> bool:
    ts = _as_utc(now or utcnow())
    return ts >= _as_utc(attempt.deadline_at)


def remaining_seconds(attempt: ExamAttempt, now: datetime | None = None) -> int:
    ts = _as_utc(now or utcnow())
    diff = (_as_utc(attempt.deadline_at) - ts).total_seconds()
    return max(0, int(diff))


def score_objective_question(q_snap: dict, selected_keys: list[str] | None) -> float | None:
    """Scores objective items strictly using stable option_key IDs."""
    qtype = q_snap["question_type"]
    if qtype not in ("mcq_single", "mcq_multi", "true_false"):
        return None
    marks = float(q_snap["marks"])
    neg = float(q_snap.get("negative_marks") or 0.0)
    correct_keys = {o["option_key"] for o in q_snap.get("options", []) if o.get("is_correct")}
    valid_keys = {o["option_key"] for o in q_snap.get("options", [])}
    picked = {k for k in (selected_keys or []) if k in valid_keys}

    if not picked:
        return 0.0
    if qtype in ("mcq_single", "true_false"):
        if len(picked) == 1 and picked == correct_keys:
            return marks
        return -neg if neg > 0 else 0.0
    # mcq_multi: exact set match awards full marks; otherwise negative or zero
    if picked == correct_keys:
        return marks
    return -neg if neg > 0 else 0.0


def grade_attempt(attempt: ExamAttempt, *, finalize_if_all_objective: bool = True) -> Result:
    """Auto-grades objective items and recomputes Result respecting manual scores & bounds."""
    snapshot = json.loads(attempt.exam_version.snapshot_json)
    snap_by_qid = {int(q["question_id"]): q for q in snapshot["questions"]}
    layout = json.loads(attempt.layout_json)
    layout_qids = [int(q["question_id"]) for q in layout["questions"]]
    max_possible = round(sum(float(snap_by_qid[qid]["marks"]) for qid in layout_qids if qid in snap_by_qid), 2)

    ans_by_qid = {int(a.question_id): a for a in attempt.answers}
    total = 0.0
    all_graded = True

    for qid in layout_qids:
        q_snap = snap_by_qid.get(qid)
        if not q_snap:
            continue
        ans = ans_by_qid.get(qid)
        qtype = q_snap["question_type"]
        if qtype in ("mcq_single", "mcq_multi", "true_false"):
            picked = json.loads(ans.selected_option_keys_json) if (ans and ans.selected_option_keys_json) else []
            auto = score_objective_question(q_snap, picked)
            if ans is None:
                if auto is not None:
                    total += auto
            else:
                ans.auto_score = auto
                # Manual override wins if explicitly set by teacher
                effective = ans.manual_score if ans.manual_score is not None else auto
                ans.final_score = float(effective) if effective is not None else 0.0
                total += ans.final_score
        else:
            if ans is None:
                # Unanswered short/long still needs teacher check? Treat blank as 0 if auto-complete
                all_graded = False
            elif ans.manual_score is not None:
                ans.final_score = float(ans.manual_score)
                total += ans.final_score
            else:
                all_graded = False

    # Prevent exceeding exam max_marks bounds; floor at 0 unless negative marking permitted
    exam = attempt.exam
    min_bound = -max_possible if exam.negative_marking_enabled else 0.0
    total = max(min_bound, min(max_possible, round(total, 2)))
    pct = round((total / max_possible) * 100.0, 2) if max_possible > 0 else 0.0
    passed = total >= float(exam.pass_marks)

    res = Result.query.filter_by(exam_id=attempt.exam_id, student_user_id=attempt.student_user_id).first()
    if res is None:
        res = Result(
            exam_id=attempt.exam_id,
            student_user_id=attempt.student_user_id,
            attempt_id=attempt.id,
        )
        db.session.add(res)
    res.obtained_marks = total
    res.max_marks = max_possible
    res.percentage = pct
    res.passed = passed
    res.grading_complete = all_graded
    res.is_published = bool(exam.results_published)
    res.published_at = exam.results_published_at if exam.results_published else None

    if all_graded and finalize_if_all_objective and attempt.status in ("submitted", "auto_submitted"):
        attempt.status = "graded"

    db.session.flush()
    return res


def finalize_attempt(attempt: ExamAttempt, *, source: str = "manual", now: datetime | None = None) -> Result:
    """Idempotent attempt submission & objective auto-grading."""
    if attempt.status in ("submitted", "auto_submitted", "graded"):
        return attempt.result or grade_attempt(attempt)
    ts = _as_utc(now or utcnow())
    attempt.status = "auto_submitted" if source == "timeout_server" else "submitted"
    attempt.submitted_at = ts
    attempt.submission_source = source
    res = grade_attempt(attempt)
    db.session.commit()
    return res


def sweep_expired_attempts(exam_id: int | None = None) -> int:
    """Auto-submits any in-progress attempt whose server deadline has passed."""
    q = ExamAttempt.query.filter_by(status="in_progress")
    if exam_id is not None:
        q = q.filter_by(exam_id=exam_id)
    now = _as_utc(utcnow())
    count = 0
    for att in q.all():
        if now >= _as_utc(att.deadline_at):
            att.status = "auto_submitted"
            att.submitted_at = _as_utc(att.deadline_at)
            att.submission_source = "timeout_server"
            grade_attempt(att)
            count += 1
    if count:
        db.session.commit()
    return count


def record_manual_grade(
    attempt: ExamAttempt,
    question_id: int,
    new_score: float,
    *,
    grader_id: int,
    reason: str,
    feedback: str = "",
) -> AttemptAnswer:
    snapshot = json.loads(attempt.exam_version.snapshot_json)
    snap_by_qid = {int(q["question_id"]): q for q in snapshot["questions"]}
    if question_id not in snap_by_qid:
        raise ValueError("Question not part of this exam version.")
    q_snap = snap_by_qid[question_id]
    max_q = float(q_snap["marks"])
    min_q = -float(q_snap.get("negative_marks") or 0.0) if attempt.exam.negative_marking_enabled else 0.0
    if new_score < min_q or new_score > max_q:
        raise ValueError(f"Score must be between {min_q} and {max_q}.")

    ans = AttemptAnswer.query.filter_by(attempt_id=attempt.id, question_id=question_id).first()
    if ans is None:
        ans = AttemptAnswer(attempt_id=attempt.id, question_id=question_id)
        db.session.add(ans)
        db.session.flush()
    old_score = ans.manual_score if ans.manual_score is not None else ans.auto_score
    ans.manual_score = float(new_score)
    ans.final_score = float(new_score)
    ans.grader_feedback = feedback.strip()[:1000] if feedback else ans.grader_feedback
    ans.graded_by_id = grader_id
    ans.graded_at = utcnow()

    db.session.add(
        GradeAudit(
            attempt_id=attempt.id,
            question_id=question_id,
            changed_by_id=grader_id,
            old_score=old_score,
            new_score=float(new_score),
            reason=reason.strip()[:255] or "Manual grading update",
        )
    )
    grade_attempt(attempt)
    return ans
