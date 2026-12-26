from __future__ import annotations

import json
import secrets
import uuid
from datetime import datetime, timezone

from flask import (
    Response,
    abort,
    flash,
    jsonify,
    redirect,
    render_template,
    request,
    session,
    url_for,
)
from flask_login import current_user
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from app.exams import bp
from app.extensions import db
from app.models.academics import AcademicClass, StudentEnrollment, Subject, TeacherAssignment
from app.models.exams import (
    AttemptAnswer,
    Exam,
    ExamAssignment,
    ExamAttempt,
    ExamQuestion,
    ExamVersion,
    QuestionBankItem,
    QuestionOption,
    Result,
)
from app.models.monitoring import MonitoringSession, ProctoringEvent
from app.models.offline import PaperVersion
from app.models.users import User, utcnow
from app.services.audit import log_audit
from app.services.csv_utils import make_csv_bytes, parse_csv_upload
from app.services.exam_engine import (
    compute_attempt_deadline,
    finalize_attempt,
    generate_deterministic_layout,
    get_or_create_exam_version,
    grade_attempt,
    is_attempt_expired,
    record_manual_grade,
    remaining_seconds,
    strip_answer_keys,
    sweep_expired_attempts,
)
from app.services.security import (
    can_manage_exam,
    can_monitor_exam,
    can_teacher_access_subject,
    get_exam_for_manage_or_404,
    get_exam_for_monitor_or_404,
    roles_required,
    teacher_class_ids,
    teacher_exam_ids,
    teacher_subject_ids,
)
from app.services.vision_status import get_vision_status


def _parse_dt(val: str | None) -> datetime | None:
    if not val:
        return None
    try:
        dt = datetime.fromisoformat(val.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


# ---------------- Question Bank ---------------- #


@bp.route("/questions", methods=["GET", "POST"])
@roles_required("admin", "teacher")
def questions():
    if request.method == "POST":
        if current_user.is_teacher and current_user.teacher_profile and current_user.teacher_profile.is_invigilator_only:
            abort(403)
        action = request.form.get("action") or "create"
        if action == "create":
            qtype = (request.form.get("question_type") or "mcq_single").strip()
            subject_id = request.form.get("subject_id", type=int)
            prompt = (request.form.get("prompt_text") or "").strip()
            topic = (request.form.get("topic") or "").strip()[:100]
            difficulty = (request.form.get("difficulty") or "medium").strip()
            marks = max(0.0, request.form.get("marks", 1.0, type=float))
            neg = max(0.0, request.form.get("negative_marks", 0.0, type=float))
            explanation = (request.form.get("explanation") or "").strip()
            allow_shuffle = request.form.get("allow_option_shuffle") == "on"

            if not prompt:
                flash("Question prompt is required.", "error")
                return redirect(url_for("exams.questions"))
            if subject_id and not can_teacher_access_subject(current_user, subject_id):
                abort(403)

            q = QuestionBankItem(
                subject_id=subject_id,
                created_by_id=current_user.id,
                question_type=qtype,
                topic=topic,
                difficulty=difficulty,
                prompt_text=prompt,
                marks=marks,
                negative_marks=neg,
                explanation=explanation,
                allow_option_shuffle=allow_shuffle,
            )
            db.session.add(q)
            db.session.flush()

            if qtype == "true_false":
                correct_tf = (request.form.get("tf_correct") or "true").lower()
                db.session.add(
                    QuestionOption(
                        question_id=q.id,
                        option_key=uuid.uuid4().hex,
                        text="True",
                        is_correct=(correct_tf == "true"),
                        sort_order=0,
                    )
                )
                db.session.add(
                    QuestionOption(
                        question_id=q.id,
                        option_key=uuid.uuid4().hex,
                        text="False",
                        is_correct=(correct_tf == "false"),
                        sort_order=1,
                    )
                )
            elif qtype in ("mcq_single", "mcq_multi"):
                correct_indices = set(request.form.getlist("correct_option"))
                opts_added = 0
                for idx in range(1, 7):
                    txt = (request.form.get(f"option_{idx}") or "").strip()
                    if not txt:
                        continue
                    db.session.add(
                        QuestionOption(
                            question_id=q.id,
                            option_key=uuid.uuid4().hex,
                            text=txt,
                            is_correct=(str(idx) in correct_indices),
                            sort_order=opts_added,
                        )
                    )
                    opts_added += 1
                if opts_added < 2:
                    db.session.rollback()
                    flash("Multiple-choice questions require at least 2 options.", "error")
                    return redirect(url_for("exams.questions"))
                if not correct_indices:
                    db.session.rollback()
                    flash("Select at least one correct option.", "error")
                    return redirect(url_for("exams.questions"))

            log_audit("question.created", f"Created {qtype} question #{q.id}", target_type="question", target_id=q.id)
            db.session.commit()
            flash("Question added to bank.", "success")
            return redirect(url_for("exams.questions"))

        if action == "delete":
            qid = request.form.get("question_id", type=int)
            q = QuestionBankItem.query.get_or_404(qid)
            if not current_user.is_admin and q.created_by_id != current_user.id:
                abort(403)
            q.is_archived = True
            log_audit("question.archived", f"Archived question #{q.id}", target_type="question", target_id=q.id)
            db.session.commit()
            flash("Question archived.", "info")
            return redirect(url_for("exams.questions"))

        if action == "import_csv":
            f = request.files.get("csv_file")
            if not f or not f.filename.lower().endswith(".csv"):
                flash("Upload a valid .csv question file.", "error")
                return redirect(url_for("exams.questions"))
            try:
                _, rows = parse_csv_upload(f.read(), max_rows=1000)
            except ValueError as exc:
                flash(str(exc), "error")
                return redirect(url_for("exams.questions"))
            subj_by_code = {s.code.upper(): s.id for s in Subject.query.all()}
            created = 0
            for row in rows:
                prompt = row.get("prompt_text", "")
                if not prompt:
                    continue
                qtype = row.get("question_type", "mcq_single")
                if qtype not in ("mcq_single", "mcq_multi", "true_false", "short_answer", "long_answer"):
                    continue
                sid = subj_by_code.get((row.get("subject_code") or "").upper())
                if sid and not can_teacher_access_subject(current_user, sid):
                    continue
                q = QuestionBankItem(
                    subject_id=sid,
                    created_by_id=current_user.id,
                    question_type=qtype,
                    topic=row.get("topic", ""),
                    prompt_text=prompt,
                    marks=float(row.get("marks") or 1),
                    negative_marks=float(row.get("negative_marks") or 0),
                    explanation=row.get("explanation", ""),
                )
                db.session.add(q)
                db.session.flush()
                if qtype == "true_false":
                    c = (row.get("correct") or "true").lower()
                    db.session.add(QuestionOption(question_id=q.id, option_key=uuid.uuid4().hex, text="True", is_correct=(c == "true"), sort_order=0))
                    db.session.add(QuestionOption(question_id=q.id, option_key=uuid.uuid4().hex, text="False", is_correct=(c == "false"), sort_order=1))
                elif qtype in ("mcq_single", "mcq_multi"):
                    corr = {x.strip().upper() for x in (row.get("correct") or "").split("|") if x.strip()}
                    for i, ltr in enumerate(("A", "B", "C", "D")):
                        txt = row.get(f"option_{ltr.lower()}") or ""
                        if txt:
                            db.session.add(
                                QuestionOption(
                                    question_id=q.id,
                                    option_key=uuid.uuid4().hex,
                                    text=txt,
                                    is_correct=(ltr in corr),
                                    sort_order=i,
                                )
                            )
                created += 1
            log_audit("question.csv_import", f"Imported {created} questions via CSV")
            db.session.commit()
            flash(f"Imported {created} questions.", "success")
            return redirect(url_for("exams.questions"))

    search = (request.args.get("q") or "").strip()
    qtype_filter = (request.args.get("type") or "").strip()
    page = max(1, request.args.get("page", 1, type=int))

    query = QuestionBankItem.query.filter_by(is_archived=False)
    if not current_user.is_admin:
        sids = teacher_subject_ids(current_user)
        if sids:
            query = query.filter(
                (QuestionBankItem.subject_id.in_(sids)) | (QuestionBankItem.created_by_id == current_user.id)
            )
        else:
            query = query.filter_by(created_by_id=current_user.id)
    if search:
        query = query.filter(
            (QuestionBankItem.prompt_text.ilike(f"%{search}%"))
            | (QuestionBankItem.topic.ilike(f"%{search}%"))
        )
    if qtype_filter:
        query = query.filter_by(question_type=qtype_filter)
    pagination = query.order_by(QuestionBankItem.created_at.desc()).paginate(page=page, per_page=20, error_out=False)

    subjects = (
        Subject.query.order_by(Subject.code).all()
        if current_user.is_admin
        else Subject.query.filter(Subject.id.in_(teacher_subject_ids(current_user) or {-1})).order_by(Subject.code).all()
    )
    return render_template(
        "exams/questions.html",
        questions=pagination.items,
        pagination=pagination,
        subjects=subjects,
        search=search,
        qtype_filter=qtype_filter,
    )


@bp.route("/questions/export")
@roles_required("admin", "teacher")
def export_questions():
    query = QuestionBankItem.query.filter_by(is_archived=False)
    if not current_user.is_admin:
        sids = teacher_subject_ids(current_user)
        query = query.filter(
            (QuestionBankItem.subject_id.in_(sids or {-1})) | (QuestionBankItem.created_by_id == current_user.id)
        )
    rows = []
    for q in query.order_by(QuestionBankItem.id).all():
        corr = "|".join(o.text for o in q.options if o.is_correct)
        rows.append([q.id, q.subject.code if q.subject else "", q.question_type, q.topic or "", q.prompt_text, q.marks, q.negative_marks, corr])
    log_audit("question.exported", f"Exported {len(rows)} questions to CSV", commit=True)
    data = make_csv_bytes(["id", "subject_code", "type", "topic", "prompt", "marks", "negative_marks", "correct_answers"], rows)
    return Response(data, mimetype="text/csv", headers={"Content-Disposition": "attachment; filename=question_bank.csv"})


# ---------------- Exam Management (Teacher / Admin) ---------------- #


@bp.route("/manage", methods=["GET", "POST"])
@roles_required("admin", "teacher")
def manage_exams():
    if request.method == "POST":
        if current_user.is_teacher and current_user.teacher_profile and current_user.teacher_profile.is_invigilator_only:
            abort(403)
        title = (request.form.get("title") or "").strip()
        code = (request.form.get("code") or f"EX-{secrets.token_hex(3).upper()}").strip().upper()
        subject_id = request.form.get("subject_id", type=int)
        class_id = request.form.get("class_id", type=int)
        mode = (request.form.get("mode") or "online").strip()
        duration = max(1, min(600, request.form.get("duration_minutes", 60, type=int)))
        pass_marks = max(0.0, request.form.get("pass_marks", 10.0, type=float))
        pool_size = request.form.get("pool_size", type=int) or None
        exam_pw = (request.form.get("exam_password") or "").strip()

        if not (title and subject_id and class_id):
            flash("Title, subject, and class are required.", "error")
            return redirect(url_for("exams.manage_exams"))
        if Exam.query.filter_by(code=code).first():
            flash("Exam code already exists.", "error")
            return redirect(url_for("exams.manage_exams"))
        if not current_user.is_admin:
            if not (
                TeacherAssignment.query.filter_by(
                    teacher_user_id=current_user.id, class_id=class_id, subject_id=subject_id
                ).first()
            ):
                abort(403)

        exam = Exam(
            code=code,
            title=title,
            instructions=(request.form.get("instructions") or "").strip(),
            subject_id=subject_id,
            class_id=class_id,
            created_by_id=current_user.id,
            mode=mode if mode in ("online", "offline", "hybrid") else "online",
            status="draft",
            starts_at=_parse_dt(request.form.get("starts_at")),
            ends_at=_parse_dt(request.form.get("ends_at")),
            duration_minutes=duration,
            pass_marks=pass_marks,
            negative_marking_enabled=request.form.get("negative_marking_enabled") == "on",
            pool_size=pool_size,
            shuffle_questions=request.form.get("shuffle_questions") == "on",
            shuffle_options=request.form.get("shuffle_options") == "on",
            exam_password_hash=generate_password_hash(exam_pw, method="scrypt") if exam_pw else None,
            allow_resume=request.form.get("allow_resume") != "off",
            require_webcam=request.form.get("require_webcam") == "on",
            require_microphone_level=request.form.get("require_microphone_level") == "on",
            require_fullscreen=request.form.get("require_fullscreen") == "on",
            monitoring_enabled=request.form.get("monitoring_enabled") != "off",
            allow_feedback_after_release=request.form.get("allow_feedback_after_release") == "on",
            result_release_at=_parse_dt(request.form.get("result_release_at")),
        )
        db.session.add(exam)
        db.session.flush()
        log_audit("exam.created", f"Created exam {code} - {title}", target_type="exam", target_id=exam.id)
        db.session.commit()
        flash(f"Exam '{title}' created.", "success")
        return redirect(url_for("exams.exam_detail", exam_id=exam.id))

    if current_user.is_admin:
        exams = Exam.query.order_by(Exam.created_at.desc()).all()
        classes = AcademicClass.query.order_by(AcademicClass.code).all()
        subjects = Subject.query.order_by(Subject.code).all()
    else:
        eids = teacher_exam_ids(current_user)
        exams = Exam.query.filter(Exam.id.in_(eids or {-1})).order_by(Exam.created_at.desc()).all()
        cids = teacher_class_ids(current_user)
        sids = teacher_subject_ids(current_user)
        classes = AcademicClass.query.filter(AcademicClass.id.in_(cids or {-1})).order_by(AcademicClass.code).all()
        subjects = Subject.query.filter(Subject.id.in_(sids or {-1})).order_by(Subject.code).all()
    return render_template("exams/manage.html", exams=exams, classes=classes, subjects=subjects)


@bp.route("/<int:exam_id>/manage", methods=["GET", "POST"])
@roles_required("admin", "teacher")
def exam_detail(exam_id: int):
    exam = get_exam_for_monitor_or_404(current_user, exam_id)
    can_edit = can_manage_exam(current_user, exam)

    if request.method == "POST":
        if not can_edit:
            abort(403)
        action = request.form.get("action")
        if action == "attach_questions":
            qids = request.form.getlist("question_ids", type=int)
            added = 0
            cur_max = len(exam.exam_questions)
            for qid in qids:
                if ExamQuestion.query.filter_by(exam_id=exam.id, question_id=qid).first():
                    continue
                q = QuestionBankItem.query.get(qid)
                if q and not q.is_archived:
                    db.session.add(ExamQuestion(exam_id=exam.id, question_id=qid, sort_order=cur_max + added))
                    added += 1
            db.session.flush()
            exam.max_marks = round(
                sum((eq.marks_override if eq.marks_override is not None else eq.question.marks) for eq in exam.exam_questions),
                2,
            )
            log_audit("exam.questions_attached", f"Attached {added} questions to exam #{exam.id}", target_type="exam", target_id=exam.id)
            db.session.commit()
            flash(f"Attached {added} question(s).", "success")
        elif action == "remove_question":
            eq_id = request.form.get("exam_question_id", type=int)
            eq = ExamQuestion.query.filter_by(id=eq_id, exam_id=exam.id).first_or_404()
            db.session.delete(eq)
            db.session.flush()
            exam.max_marks = round(
                sum((item.marks_override if item.marks_override is not None else item.question.marks) for item in exam.exam_questions),
                2,
            )
            db.session.commit()
            flash("Question removed from exam.", "info")
        elif action == "assign_class_students":
            enrollments = StudentEnrollment.query.filter_by(class_id=exam.class_id).all()
            added = 0
            for enr in enrollments:
                if not ExamAssignment.query.filter_by(exam_id=exam.id, student_user_id=enr.student_user_id).first():
                    db.session.add(ExamAssignment(exam_id=exam.id, student_user_id=enr.student_user_id, is_eligible=True))
                    added += 1
            log_audit("exam.students_assigned", f"Assigned {added} class students to exam #{exam.id}", target_type="exam", target_id=exam.id)
            db.session.commit()
            flash(f"Assigned {added} student(s) from class.", "success")
        elif action == "assign_student":
            sid = request.form.get("student_user_id", type=int)
            extra = max(0, request.form.get("extra_time_minutes", 0, type=int))
            exempt = request.form.get("monitoring_exempt") == "on"
            if sid and not ExamAssignment.query.filter_by(exam_id=exam.id, student_user_id=sid).first():
                db.session.add(
                    ExamAssignment(
                        exam_id=exam.id,
                        student_user_id=sid,
                        extra_time_minutes=extra,
                        monitoring_exempt=exempt,
                        accommodation_note=(request.form.get("accommodation_note") or "").strip()[:255],
                    )
                )
                db.session.commit()
                flash("Student assigned.", "success")
        elif action == "update_status":
            new_status = (request.form.get("status") or "").strip()
            if new_status in ("draft", "scheduled", "published", "active", "completed", "cancelled"):
                if new_status in ("published", "active"):
                    if not exam.exam_questions:
                        flash("Attach at least one question before publishing.", "error")
                        return redirect(url_for("exams.exam_detail", exam_id=exam.id))
                    exam.max_marks = round(
                        sum((eq.marks_override if eq.marks_override is not None else eq.question.marks) for eq in exam.exam_questions),
                        2,
                    )
                    # Snapshot canonical immutable version on publish/activate
                    get_or_create_exam_version(exam, created_by_id=current_user.id, set_label="CANONICAL-V1")
                exam.status = new_status
                log_audit("exam.status_changed", f"Exam #{exam.id} status -> {new_status}", target_type="exam", target_id=exam.id)
                db.session.commit()
                flash(f"Exam status updated to {new_status}.", "success")
        elif action == "publish_results":
            exam.results_published = True
            exam.results_published_at = utcnow()
            for r in Result.query.filter_by(exam_id=exam.id).all():
                r.is_published = True
                r.published_at = exam.results_published_at
            log_audit("exam.results_published", f"Published results for exam #{exam.id}", target_type="exam", target_id=exam.id)
            db.session.commit()
            flash("Results published to assigned students.", "success")
        elif action == "unpublish_results":
            exam.results_published = False
            for r in Result.query.filter_by(exam_id=exam.id).all():
                r.is_published = False
            log_audit("exam.results_unpublished", f"Unpublished results for exam #{exam.id}", target_type="exam", target_id=exam.id)
            db.session.commit()
            flash("Results hidden from students.", "info")
        elif action == "import_paper_csv":
            f = request.files.get("csv_file")
            if not f or not f.filename.lower().endswith(".csv"):
                flash("Upload a valid .csv file of paper responses.", "error")
                return redirect(url_for("exams.exam_detail", exam_id=exam.id))
            try:
                _, rows = parse_csv_upload(f.read(), max_rows=3000)
            except ValueError as exc:
                flash(str(exc), "error")
                return redirect(url_for("exams.exam_detail", exam_id=exam.id))
            exam_ver = get_or_create_exam_version(exam, created_by_id=current_user.id, set_label="CANONICAL-V1")
            snap = json.loads(exam_ver.snapshot_json)
            snap_by_qid = {int(q["question_id"]): q for q in snap["questions"]}
            letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
            imported = 0
            errors = 0
            for row in rows:
                uname = (row.get("username") or "").strip().lower()
                student = User.query.filter_by(username=uname, role="student").first()
                qid = int(row["question_id"]) if (row.get("question_id") or "").isdigit() else None
                choice = (row.get("selected_option") or "").strip().upper()
                set_lbl = (row.get("set_label") or "A").strip().upper()
                if not student or not qid or qid not in snap_by_qid:
                    errors += 1
                    continue
                att = ExamAttempt.query.filter_by(exam_id=exam.id, student_user_id=student.id).first()
                if att is None:
                    layout = strip_answer_keys(generate_deterministic_layout(snap, seed=f"paper:{exam.id}:{student.id}:{set_lbl}"))
                    att = ExamAttempt(
                        exam_id=exam.id,
                        student_user_id=student.id,
                        exam_version_id=exam_ver.id,
                        paper_seed=f"paper-{set_lbl}",
                        layout_json=json.dumps(layout),
                        status="submitted",
                        started_at=utcnow(),
                        deadline_at=utcnow(),
                        submitted_at=utcnow(),
                        submission_source="paper_csv",
                    )
                    db.session.add(att)
                    db.session.flush()
                # Map option letter within the student's set layout OR canonical order to stable option_key
                q_snap = snap_by_qid[qid]
                opts = q_snap.get("options", [])
                chosen_keys = []
                for token in [t.strip() for t in choice.split("|") if t.strip()]:
                    if token in letters and letters.index(token) < len(opts):
                        chosen_keys.append(opts[letters.index(token)]["option_key"])
                    else:
                        # Support passing raw option_key directly
                        if any(o["option_key"] == token for o in opts):
                            chosen_keys.append(token)
                ans = AttemptAnswer.query.filter_by(attempt_id=att.id, question_id=qid).first()
                if ans is None:
                    ans = AttemptAnswer(attempt_id=att.id, question_id=qid)
                    db.session.add(ans)
                ans.selected_option_keys_json = json.dumps(chosen_keys)
                imported += 1
            for att in ExamAttempt.query.filter_by(exam_id=exam.id, submission_source="paper_csv").all():
                grade_attempt(att)
            log_audit("exam.paper_csv_imported", f"Imported {imported} paper answers ({errors} skipped) for exam #{exam.id}")
            db.session.commit()
            flash(f"Imported {imported} paper answers ({errors} skipped).", "success" if imported else "warning")
        return redirect(url_for("exams.exam_detail", exam_id=exam.id))

    sweep_expired_attempts(exam.id)
    attached_ids = {eq.question_id for eq in exam.exam_questions}
    available_questions = (
        QuestionBankItem.query.filter_by(is_archived=False, subject_id=exam.subject_id)
        .filter(~QuestionBankItem.id.in_(attached_ids or {-1}))
        .order_by(QuestionBankItem.id.desc())
        .all()
    )
    all_students = User.query.filter_by(role="student", is_active=True).order_by(User.full_name).all()
    attempts = ExamAttempt.query.filter_by(exam_id=exam.id).order_by(ExamAttempt.started_at.desc()).all()
    results = Result.query.filter_by(exam_id=exam.id).all()
    return render_template(
        "exams/detail.html",
        exam=exam,
        can_edit=can_edit,
        available_questions=available_questions,
        all_students=all_students,
        attempts=attempts,
        results=results,
    )


@bp.route("/<int:exam_id>/grading", methods=["GET", "POST"])
@roles_required("admin", "teacher")
def grading(exam_id: int):
    exam = get_exam_for_manage_or_404(current_user, exam_id)
    if request.method == "POST":
        attempt_id = request.form.get("attempt_id", type=int)
        question_id = request.form.get("question_id", type=int)
        new_score = request.form.get("score", type=float)
        reason = (request.form.get("reason") or "Manual teacher grading").strip()
        feedback = (request.form.get("feedback") or "").strip()
        att = ExamAttempt.query.filter_by(id=attempt_id, exam_id=exam.id).first_or_404()
        try:
            record_manual_grade(att, question_id, new_score, grader_id=current_user.id, reason=reason, feedback=feedback)
            log_audit(
                "exam.grade_updated",
                f"Graded attempt #{att.id} Q#{question_id} -> {new_score}",
                target_type="exam_attempt",
                target_id=att.id,
                details={"reason": reason},
            )
            db.session.commit()
            flash("Grade saved and audited.", "success")
        except ValueError as exc:
            db.session.rollback()
            flash(str(exc), "error")
        return redirect(url_for("exams.grading", exam_id=exam.id))

    attempts = ExamAttempt.query.filter_by(exam_id=exam.id).order_by(ExamAttempt.submitted_at.desc().nulls_last()).all()
    parsed = []
    for att in attempts:
        snap = json.loads(att.exam_version.snapshot_json)
        snap_by_qid = {int(q["question_id"]): q for q in snap["questions"]}
        ans_by_qid = {int(a.question_id): a for a in att.answers}
        parsed.append({"attempt": att, "questions": snap["questions"], "snap_by_qid": snap_by_qid, "ans_by_qid": ans_by_qid})
    return render_template("exams/grading.html", exam=exam, parsed_attempts=parsed)


# ---------------- Student Exam Flow ---------------- #


@bp.route("/my")
@roles_required("student")
def my_exams():
    sweep_expired_attempts()
    assignments = (
        ExamAssignment.query.filter_by(student_user_id=current_user.id)
        .join(Exam)
        .order_by(Exam.starts_at.asc().nulls_last(), Exam.created_at.desc())
        .all()
    )
    attempts_by_exam = {
        a.exam_id: a for a in ExamAttempt.query.filter_by(student_user_id=current_user.id).all()
    }
    results_by_exam = {
        r.exam_id: r
        for r in Result.query.filter_by(student_user_id=current_user.id, is_published=True).all()
    }
    return render_template(
        "student/my_exams.html",
        assignments=assignments,
        attempts_by_exam=attempts_by_exam,
        results_by_exam=results_by_exam,
    )


@bp.route("/my/results")
@roles_required("student")
def my_results():
    results = (
        Result.query.filter_by(student_user_id=current_user.id, is_published=True)
        .order_by(Result.published_at.desc())
        .all()
    )
    return render_template("student/results.html", results=results)


@bp.route("/<int:exam_id>/preflight", methods=["GET", "POST"])
@roles_required("student")
def preflight(exam_id: int):
    assignment = ExamAssignment.query.filter_by(exam_id=exam_id, student_user_id=current_user.id).first()
    if assignment is None:
        abort(404)
    exam = assignment.exam
    if not assignment.is_eligible:
        flash("You are currently marked ineligible for this examination.", "error")
        return redirect(url_for("exams.my_exams"))
    if exam.status not in ("published", "active"):
        flash("This examination is not open for starting yet.", "warning")
        return redirect(url_for("exams.my_exams"))

    existing_attempt = ExamAttempt.query.filter_by(exam_id=exam.id, student_user_id=current_user.id).first()
    if existing_attempt and existing_attempt.status in ("submitted", "auto_submitted", "graded"):
        return redirect(url_for("exams.submission_confirm", attempt_id=existing_attempt.id))
    if existing_attempt and existing_attempt.status == "in_progress":
        if is_attempt_expired(existing_attempt):
            finalize_attempt(existing_attempt, source="timeout_server")
            return redirect(url_for("exams.submission_confirm", attempt_id=existing_attempt.id))
        if exam.allow_resume:
            return redirect(url_for("exams.take_attempt", attempt_id=existing_attempt.id))

    exempt = bool(
        assignment.monitoring_exempt
        or (current_user.student_profile and current_user.student_profile.monitoring_exemption)
    )
    vision = get_vision_status()

    if request.method == "POST":
        if exam.exam_password_hash:
            given_pw = request.form.get("exam_password") or ""
            if not check_password_hash(exam.exam_password_hash, given_pw):
                flash("Incorrect examination access password.", "error")
                return render_template("student/preflight.html", exam=exam, assignment=assignment, exempt=exempt, vision=vision), 400
        if exam.monitoring_enabled and not exempt and request.form.get("consent_accepted") != "on":
            flash("Please review and acknowledge the examination monitoring notice to continue.", "error")
            return render_template("student/preflight.html", exam=exam, assignment=assignment, exempt=exempt, vision=vision), 400

        now = utcnow()
        if exam.starts_at and now < _as_utc(exam.starts_at):
            flash("This examination window has not opened yet.", "warning")
            return redirect(url_for("exams.my_exams"))
        if exam.ends_at and now > _as_utc(exam.ends_at):
            flash("This examination window has already closed.", "error")
            return redirect(url_for("exams.my_exams"))

        exam_ver = get_or_create_exam_version(exam, created_by_id=exam.created_by_id, set_label="CANONICAL-V1")
        snap = json.loads(exam_ver.snapshot_json)
        seed = f"exam:{exam.id}:student:{current_user.id}:ver:{exam_ver.id}"
        layout = strip_answer_keys(generate_deterministic_layout(snap, seed=seed))
        deadline = compute_attempt_deadline(exam, assignment, now)
        tab_token = secrets.token_hex(16)

        preflight_data = {
            "exempt": exempt,
            "camera_state": request.form.get("camera_state", "unknown"),
            "mic_state": request.form.get("mic_state", "not_required"),
            "fullscreen_ok": request.form.get("fullscreen_ok") == "true",
            "id_check": "manual_review" if (exam.require_webcam and not exempt) else "not_required",
        }
        attempt = ExamAttempt(
            exam_id=exam.id,
            student_user_id=current_user.id,
            exam_version_id=exam_ver.id,
            paper_seed=seed,
            layout_json=json.dumps(layout),
            status="in_progress",
            consent_accepted_at=now if request.form.get("consent_accepted") == "on" else None,
            preflight_json=json.dumps(preflight_data),
            active_tab_token=tab_token,
            started_at=now,
            deadline_at=deadline,
            last_heartbeat_at=now,
        )
        try:
            db.session.add(attempt)
            db.session.flush()
            db.session.add(
                MonitoringSession(
                    exam_id=exam.id,
                    student_user_id=current_user.id,
                    attempt_id=attempt.id,
                    status="active",
                    camera_state="exempt" if exempt else preflight_data["camera_state"][:32],
                    mic_state=preflight_data["mic_state"][:32],
                    model_state="ready" if vision.get("face_landmarker_ready") else "unavailable",
                    id_check_state="not_configured" if not vision.get("yunet_sface_ready") else "manual_review",
                    last_heartbeat_at=now,
                )
            )
            log_audit("exam.attempt_started", f"Started attempt #{attempt.id} for exam #{exam.id}", target_type="exam_attempt", target_id=attempt.id)
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            attempt = ExamAttempt.query.filter_by(exam_id=exam.id, student_user_id=current_user.id).first()
            if attempt:
                return redirect(url_for("exams.take_attempt", attempt_id=attempt.id))
            flash("Could not start attempt due to a conflict.", "error")
            return redirect(url_for("exams.my_exams"))

        return redirect(url_for("exams.take_attempt", attempt_id=attempt.id))

    return render_template("student/preflight.html", exam=exam, assignment=assignment, exempt=exempt, vision=vision)


@bp.route("/attempt/<int:attempt_id>")
@roles_required("student")
def take_attempt(attempt_id: int):
    attempt = ExamAttempt.query.get_or_404(attempt_id)
    if attempt.student_user_id != current_user.id:
        abort(404)
    if attempt.status in ("submitted", "auto_submitted", "graded"):
        return redirect(url_for("exams.submission_confirm", attempt_id=attempt.id))
    if is_attempt_expired(attempt):
        finalize_attempt(attempt, source="timeout_server")
        return redirect(url_for("exams.submission_confirm", attempt_id=attempt.id))

    layout = strip_answer_keys(json.loads(attempt.layout_json))
    saved_answers = {}
    for a in attempt.answers:
        saved_answers[str(a.question_id)] = {
            "selected_option_keys": json.loads(a.selected_option_keys_json) if a.selected_option_keys_json else [],
            "text_answer": a.text_answer or "",
            "marked_for_review": bool(a.marked_for_review),
            "client_revision": a.client_revision,
        }
    pf = json.loads(attempt.preflight_json) if attempt.preflight_json else {}
    return render_template(
        "student/take_exam.html",
        attempt=attempt,
        exam=attempt.exam,
        layout=layout,
        saved_answers=saved_answers,
        remaining_sec=remaining_seconds(attempt),
        exempt=bool(pf.get("exempt")),
        vision=get_vision_status(),
    )


@bp.route("/api/attempt/<int:attempt_id>/autosave", methods=["POST"])
@roles_required("student")
def api_autosave(attempt_id: int):
    attempt = ExamAttempt.query.get_or_404(attempt_id)
    if attempt.student_user_id != current_user.id:
        abort(404)
    if attempt.status != "in_progress":
        return jsonify({"error": "Attempt is already finalized.", "status": attempt.status}), 409
    if is_attempt_expired(attempt):
        finalize_attempt(attempt, source="timeout_server")
        return jsonify({"error": "Time expired; attempt auto-submitted.", "status": "auto_submitted"}), 409

    payload = request.get_json(silent=True) or {}
    qid = payload.get("question_id")
    if not isinstance(qid, int):
        return jsonify({"error": "Valid integer question_id required."}), 400
    layout = json.loads(attempt.layout_json)
    valid_q_map = {int(q["question_id"]): q for q in layout["questions"]}
    if qid not in valid_q_map:
        return jsonify({"error": "Question is not in this attempt."}), 400

    valid_opt_keys = {o["option_key"] for o in valid_q_map[qid].get("options", [])}
    sel = payload.get("selected_option_keys")
    if sel is not None:
        if not isinstance(sel, list):
            return jsonify({"error": "selected_option_keys must be a list."}), 400
        sel = [str(k) for k in sel if str(k) in valid_opt_keys]
        if valid_q_map[qid]["question_type"] in ("mcq_single", "true_false") and len(sel) > 1:
            sel = sel[:1]
    text_ans = str(payload.get("text_answer", ""))[:10000] if payload.get("text_answer") is not None else None
    marked = bool(payload.get("marked_for_review", False))
    rev = int(payload.get("client_revision", 1)) if str(payload.get("client_revision", "")).isdigit() else 1

    ans = AttemptAnswer.query.filter_by(attempt_id=attempt.id, question_id=qid).first()
    if ans is None:
        ans = AttemptAnswer(attempt_id=attempt.id, question_id=qid, client_revision=0)
        db.session.add(ans)
    elif rev < (ans.client_revision or 0):
        # Idempotent stale-write guard
        return jsonify({"status": "ignored_stale", "server_revision": ans.client_revision, "remaining_seconds": remaining_seconds(attempt)})

    if sel is not None:
        ans.selected_option_keys_json = json.dumps(sorted(sel))
    if text_ans is not None:
        ans.text_answer = text_ans
    ans.marked_for_review = marked
    ans.client_revision = max(rev, ans.client_revision or 0)
    ans.saved_at = utcnow()
    attempt.last_heartbeat_at = utcnow()
    db.session.commit()
    return jsonify({
        "status": "saved",
        "saved_at": ans.saved_at.isoformat(),
        "server_revision": ans.client_revision,
        "remaining_seconds": remaining_seconds(attempt),
    })


@bp.route("/api/attempt/<int:attempt_id>/heartbeat", methods=["POST"])
@roles_required("student")
def api_heartbeat(attempt_id: int):
    attempt = ExamAttempt.query.get_or_404(attempt_id)
    if attempt.student_user_id != current_user.id:
        abort(404)
    if attempt.status != "in_progress":
        return jsonify({"status": attempt.status, "remaining_seconds": 0})
    if is_attempt_expired(attempt):
        finalize_attempt(attempt, source="timeout_server")
        return jsonify({"status": "auto_submitted", "remaining_seconds": 0})

    now = utcnow()
    attempt.last_heartbeat_at = now
    ms = MonitoringSession.query.filter_by(attempt_id=attempt.id).first()
    payload = request.get_json(silent=True) or {}
    if ms:
        ms.last_heartbeat_at = now
        ms.status = "active"
        if payload.get("camera_state"):
            ms.camera_state = str(payload["camera_state"])[:32]
        if payload.get("mic_state"):
            ms.mic_state = str(payload["mic_state"])[:32]
        if payload.get("model_state"):
            ms.model_state = str(payload["model_state"])[:64]

    db.session.commit()
    return jsonify({
        "status": "ok",
        "server_time": now.isoformat(),
        "remaining_seconds": remaining_seconds(attempt),
    })


@bp.route("/attempt/<int:attempt_id>/submit", methods=["POST"])
@roles_required("student")
def submit_attempt(attempt_id: int):
    attempt = ExamAttempt.query.get_or_404(attempt_id)
    if attempt.student_user_id != current_user.id:
        abort(404)
    source = "timeout_server" if is_attempt_expired(attempt) else "manual"
    finalize_attempt(attempt, source=source)
    ms = MonitoringSession.query.filter_by(attempt_id=attempt.id).first()
    if ms:
        ms.status = "ended"
        ms.ended_at = utcnow()
    log_audit("exam.attempt_submitted", f"Submitted attempt #{attempt.id} ({source})", target_type="exam_attempt", target_id=attempt.id, commit=True)
    if request.headers.get("Accept", "").startswith("application/json") or request.is_json:
        return jsonify({"status": attempt.status, "redirect": url_for("exams.submission_confirm", attempt_id=attempt.id)})
    return redirect(url_for("exams.submission_confirm", attempt_id=attempt.id))


@bp.route("/attempt/<int:attempt_id>/submitted")
@roles_required("student")
def submission_confirm(attempt_id: int):
    attempt = ExamAttempt.query.get_or_404(attempt_id)
    if attempt.student_user_id != current_user.id:
        abort(404)
    published_result = (
        Result.query.filter_by(attempt_id=attempt.id, is_published=True).first()
    )
    return render_template("student/submitted.html", attempt=attempt, published_result=published_result)
