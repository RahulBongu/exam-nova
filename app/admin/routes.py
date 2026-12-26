from __future__ import annotations

import secrets

from flask import current_app, flash, redirect, render_template, request, url_for
from flask_login import current_user

from app.admin import bp
from app.extensions import db
from app.models.academics import (
    AcademicClass,
    Department,
    StudentEnrollment,
    Subject,
    TeacherAssignment,
)
from app.models.exams import Exam
from app.models.monitoring import Incident, ProctoringEvent
from app.models.offline import CameraSource, ExamHall, HallSeat, InvigilatorAssignment
from app.models.ops import AuditLog, RetentionDeletionLog, SystemSetting
from app.models.users import StudentProfile, TeacherProfile, User
from app.services.audit import log_audit
from app.services.csv_utils import parse_csv_upload
from app.services.evidence_storage import get_configured_retention_days, run_evidence_retention
from app.services.security import roles_required
from app.services.vision_status import get_vision_status


@bp.route("/")
@roles_required("admin")
def dashboard():
    stats = {
        "teachers": User.query.filter_by(role="teacher", is_active=True).count(),
        "students": User.query.filter_by(role="student", is_active=True).count(),
        "classes": AcademicClass.query.count(),
        "subjects": Subject.query.count(),
        "exams_upcoming": Exam.query.filter(Exam.status.in_(("draft", "scheduled", "published"))).count(),
        "exams_active": Exam.query.filter_by(status="active").count(),
        "exams_completed": Exam.query.filter_by(status="completed").count(),
        "open_incidents": Incident.query.filter(
            Incident.status.in_(("needs_review", "under_review", "escalated"))
        ).count(),
        "halls": ExamHall.query.filter_by(is_active=True).count(),
        "cameras_total": CameraSource.query.count(),
        "cameras_active": CameraSource.query.filter_by(last_status="active").count(),
    }
    recent_audits = AuditLog.query.order_by(AuditLog.created_at.desc()).limit(12).all()
    vision = get_vision_status()
    return render_template("admin/dashboard.html", stats=stats, recent_audits=recent_audits, vision=vision)


@bp.route("/teachers", methods=["GET", "POST"])
@roles_required("admin")
def teachers():
    if request.method == "POST":
        action = request.form.get("action") or "create"
        if action == "create":
            full_name = (request.form.get("full_name") or "").strip()
            username = (request.form.get("username") or "").strip().lower()
            email = (request.form.get("email") or "").strip().lower()
            emp_code = (request.form.get("employee_code") or "").strip().upper()
            dept_id = request.form.get("department_id", type=int)
            designation = (request.form.get("designation") or "Faculty").strip()
            is_invig = request.form.get("is_invigilator_only") == "on"
            temp_password = (request.form.get("temp_password") or "").strip() or secrets.token_urlsafe(10)

            if not (full_name and username and email and emp_code):
                flash("Full name, username, email, and employee code are required.", "error")
                return redirect(url_for("admin.teachers"))
            if User.query.filter((User.email == email) | (User.username == username)).first():
                flash("A user with that email or username already exists.", "error")
                return redirect(url_for("admin.teachers"))
            if TeacherProfile.query.filter_by(employee_code=emp_code).first():
                flash("Employee code already exists.", "error")
                return redirect(url_for("admin.teachers"))

            user = User(
                username=username,
                email=email,
                full_name=full_name,
                role="teacher",
                is_active=True,
                must_change_password=True,
            )
            user.set_password(temp_password)
            db.session.add(user)
            db.session.flush()
            db.session.add(
                TeacherProfile(
                    user_id=user.id,
                    employee_code=emp_code,
                    department_id=dept_id,
                    designation=designation,
                    is_invigilator_only=is_invig,
                )
            )
            log_audit(
                "admin.teacher_created",
                f"Created teacher {username} ({emp_code})",
                target_type="user",
                target_id=user.id,
                details={"invigilator_only": is_invig},
            )
            db.session.commit()
            flash(
                f"Teacher '{full_name}' created. Temporary password (shown once): {temp_password}",
                "success",
            )
            return redirect(url_for("admin.teachers"))

        if action == "toggle_active":
            uid = request.form.get("user_id", type=int)
            user = User.query.filter_by(id=uid, role="teacher").first_or_404()
            user.is_active = not user.is_active
            log_audit(
                "admin.teacher_status",
                f"Set teacher {user.username} active={user.is_active}",
                target_type="user",
                target_id=user.id,
            )
            db.session.commit()
            flash(f"Updated status for {user.full_name}.", "info")
            return redirect(url_for("admin.teachers"))

    q = (request.form.get("q") or request.args.get("q") or "").strip()
    page = max(1, request.args.get("page", 1, type=int))
    query = User.query.filter_by(role="teacher")
    if q:
        like = f"%{q}%"
        query = query.filter(
            (User.full_name.ilike(like)) | (User.username.ilike(like)) | (User.email.ilike(like))
        )
    pagination = query.order_by(User.full_name.asc()).paginate(page=page, per_page=20, error_out=False)
    departments = Department.query.order_by(Department.name.asc()).all()
    return render_template(
        "admin/teachers.html",
        teachers=pagination.items,
        pagination=pagination,
        departments=departments,
        q=q,
    )


@bp.route("/students", methods=["GET", "POST"])
@roles_required("admin")
def students():
    import_errors: list[str] = []
    import_created = 0
    if request.method == "POST":
        action = request.form.get("action") or "create"
        if action == "create":
            full_name = (request.form.get("full_name") or "").strip()
            username = (request.form.get("username") or "").strip().lower()
            email = (request.form.get("email") or "").strip().lower()
            roll = (request.form.get("roll_number") or "").strip().upper()
            dept_id = request.form.get("department_id", type=int)
            class_id = request.form.get("class_id", type=int)
            guardian = (request.form.get("guardian_contact") or "").strip()[:160]
            temp_password = (request.form.get("temp_password") or "").strip() or secrets.token_urlsafe(10)

            if not (full_name and username and email and roll):
                flash("Full name, username, email, and roll number are required.", "error")
                return redirect(url_for("admin.students"))
            if User.query.filter((User.email == email) | (User.username == username)).first():
                flash("User with that email or username already exists.", "error")
                return redirect(url_for("admin.students"))
            if StudentProfile.query.filter_by(roll_number=roll).first():
                flash("Roll number already exists.", "error")
                return redirect(url_for("admin.students"))

            user = User(
                username=username,
                email=email,
                full_name=full_name,
                role="student",
                is_active=True,
                must_change_password=True,
            )
            user.set_password(temp_password)
            db.session.add(user)
            db.session.flush()
            db.session.add(
                StudentProfile(
                    user_id=user.id,
                    roll_number=roll,
                    department_id=dept_id,
                    class_id=class_id,
                    guardian_contact=guardian,
                )
            )
            if class_id:
                db.session.add(StudentEnrollment(student_user_id=user.id, class_id=class_id))
            log_audit(
                "admin.student_created",
                f"Registered student {username} ({roll})",
                target_type="user",
                target_id=user.id,
            )
            db.session.commit()
            flash(
                f"Student '{full_name}' registered. Temporary password (shown once): {temp_password}",
                "success",
            )
            return redirect(url_for("admin.students"))

        if action == "import_csv":
            f = request.files.get("csv_file")
            if not f or not f.filename.lower().endswith(".csv"):
                flash("Please upload a valid .csv file.", "error")
                return redirect(url_for("admin.students"))
            try:
                headers, rows = parse_csv_upload(f.read(), max_rows=2000)
            except ValueError as exc:
                flash(str(exc), "error")
                return redirect(url_for("admin.students"))
            required = {"full_name", "username", "email", "roll_number"}
            if not required.issubset(set(headers)):
                flash(f"CSV must contain columns: {', '.join(sorted(required))}", "error")
                return redirect(url_for("admin.students"))

            class_by_code = {c.code.upper(): c for c in AcademicClass.query.all()}
            dept_by_code = {d.code.upper(): d for d in Department.query.all()}
            for idx, row in enumerate(rows, start=2):
                fn = row.get("full_name", "")
                un = row.get("username", "").lower()
                em = row.get("email", "").lower()
                rn = row.get("roll_number", "").upper()
                if not (fn and un and em and rn):
                    import_errors.append(f"Row {idx}: missing required field.")
                    continue
                if "@" not in em:
                    import_errors.append(f"Row {idx}: invalid email '{em}'.")
                    continue
                if User.query.filter((User.username == un) | (User.email == em)).first():
                    import_errors.append(f"Row {idx}: duplicate username/email '{un}'.")
                    continue
                if StudentProfile.query.filter_by(roll_number=rn).first():
                    import_errors.append(f"Row {idx}: duplicate roll number '{rn}'.")
                    continue
                cls = class_by_code.get((row.get("class_code") or "").upper())
                dept = dept_by_code.get((row.get("department_code") or "").upper())
                if cls and not dept:
                    dept = cls.department
                pw = row.get("temp_password") or secrets.token_urlsafe(10)
                u = User(
                    full_name=fn,
                    username=un,
                    email=em,
                    role="student",
                    is_active=True,
                    must_change_password=True,
                )
                u.set_password(pw)
                db.session.add(u)
                db.session.flush()
                db.session.add(
                    StudentProfile(
                        user_id=u.id,
                        roll_number=rn,
                        department_id=dept.id if dept else None,
                        class_id=cls.id if cls else None,
                        guardian_contact=(row.get("guardian_contact") or "")[:160],
                    )
                )
                if cls:
                    db.session.add(StudentEnrollment(student_user_id=u.id, class_id=cls.id))
                import_created += 1

            log_audit(
                "admin.student_csv_import",
                f"Imported {import_created} students ({len(import_errors)} row errors)",
                target_type="student_import",
            )
            db.session.commit()
            flash(
                f"CSV import complete: {import_created} created, {len(import_errors)} row errors.",
                "success" if import_created else "warning",
            )

        if action == "toggle_active":
            uid = request.form.get("user_id", type=int)
            user = User.query.filter_by(id=uid, role="student").first_or_404()
            user.is_active = not user.is_active
            log_audit(
                "admin.student_status",
                f"Set student {user.username} active={user.is_active}",
                target_type="user",
                target_id=user.id,
            )
            db.session.commit()
            flash(f"Updated status for {user.full_name}.", "info")
            return redirect(url_for("admin.students"))

        if action == "toggle_exemption":
            uid = request.form.get("user_id", type=int)
            reason = (request.form.get("reason") or "Approved accommodation").strip()[:255]
            user = User.query.filter_by(id=uid, role="student").first_or_404()
            if user.student_profile:
                user.student_profile.monitoring_exemption = not user.student_profile.monitoring_exemption
                user.student_profile.exemption_reason = (
                    reason if user.student_profile.monitoring_exemption else None
                )
                log_audit(
                    "admin.student_exemption",
                    f"Set monitoring exemption={user.student_profile.monitoring_exemption} for {user.username}",
                    target_type="user",
                    target_id=user.id,
                )
                db.session.commit()
                flash("Monitoring exemption updated.", "info")
            return redirect(url_for("admin.students"))

    q = (request.args.get("q") or "").strip()
    page = max(1, request.args.get("page", 1, type=int))
    query = User.query.filter_by(role="student")
    if q:
        like = f"%{q}%"
        query = query.filter(
            (User.full_name.ilike(like)) | (User.username.ilike(like)) | (User.email.ilike(like))
        )
    pagination = query.order_by(User.full_name.asc()).paginate(page=page, per_page=25, error_out=False)
    departments = Department.query.order_by(Department.name.asc()).all()
    classes = AcademicClass.query.order_by(AcademicClass.code.asc()).all()
    return render_template(
        "admin/students.html",
        students=pagination.items,
        pagination=pagination,
        departments=departments,
        classes=classes,
        q=q,
        import_errors=import_errors,
    )


@bp.route("/academics", methods=["GET", "POST"])
@roles_required("admin")
def academics():
    if request.method == "POST":
        action = request.form.get("action")
        if action == "create_department":
            code = (request.form.get("code") or "").strip().upper()
            name = (request.form.get("name") or "").strip()
            if code and name and not Department.query.filter_by(code=code).first():
                d = Department(code=code, name=name, description=(request.form.get("description") or "").strip())
                db.session.add(d)
                log_audit("admin.department_created", f"Created department {code} - {name}")
                db.session.commit()
                flash(f"Department {code} created.", "success")
            else:
                flash("Provide unique department code and name.", "error")
        elif action == "create_class":
            code = (request.form.get("code") or "").strip().upper()
            name = (request.form.get("name") or "").strip()
            dept_id = request.form.get("department_id", type=int)
            if code and name and dept_id and not AcademicClass.query.filter_by(code=code).first():
                c = AcademicClass(
                    code=code,
                    name=name,
                    department_id=dept_id,
                    semester=(request.form.get("semester") or "").strip(),
                    academic_year=(request.form.get("academic_year") or "").strip(),
                )
                db.session.add(c)
                log_audit("admin.class_created", f"Created class {code} - {name}")
                db.session.commit()
                flash(f"Class {code} created.", "success")
            else:
                flash("Provide unique class code, name, and department.", "error")
        elif action == "create_subject":
            code = (request.form.get("code") or "").strip().upper()
            name = (request.form.get("name") or "").strip()
            dept_id = request.form.get("department_id", type=int)
            credits = request.form.get("credits", 3, type=int)
            if code and name and dept_id and not Subject.query.filter_by(code=code).first():
                s = Subject(code=code, name=name, department_id=dept_id, credits=max(1, min(12, credits)))
                db.session.add(s)
                log_audit("admin.subject_created", f"Created subject {code} - {name}")
                db.session.commit()
                flash(f"Subject {code} created.", "success")
            else:
                flash("Provide unique subject code, name, and department.", "error")
        return redirect(url_for("admin.academics"))

    return render_template(
        "admin/academics.html",
        departments=Department.query.order_by(Department.code.asc()).all(),
        classes=AcademicClass.query.order_by(AcademicClass.code.asc()).all(),
        subjects=Subject.query.order_by(Subject.code.asc()).all(),
    )


@bp.route("/assignments", methods=["GET", "POST"])
@roles_required("admin")
def assignments():
    if request.method == "POST":
        action = request.form.get("action")
        if action == "assign_teacher":
            t_id = request.form.get("teacher_user_id", type=int)
            c_id = request.form.get("class_id", type=int)
            s_id = request.form.get("subject_id", type=int)
            if t_id and c_id and s_id:
                if not TeacherAssignment.query.filter_by(
                    teacher_user_id=t_id, class_id=c_id, subject_id=s_id
                ).first():
                    db.session.add(
                        TeacherAssignment(teacher_user_id=t_id, class_id=c_id, subject_id=s_id)
                    )
                    log_audit(
                        "admin.teacher_assigned",
                        f"Assigned teacher #{t_id} to class #{c_id}, subject #{s_id}",
                        target_type="teacher_assignment",
                    )
                    db.session.commit()
                    flash("Teacher assignment saved.", "success")
                else:
                    flash("Assignment already exists.", "info")
        elif action == "enroll_student":
            st_id = request.form.get("student_user_id", type=int)
            c_id = request.form.get("class_id", type=int)
            if st_id and c_id:
                if not StudentEnrollment.query.filter_by(student_user_id=st_id, class_id=c_id).first():
                    db.session.add(StudentEnrollment(student_user_id=st_id, class_id=c_id))
                    log_audit(
                        "admin.student_enrolled",
                        f"Enrolled student #{st_id} into class #{c_id}",
                        target_type="enrollment",
                    )
                    db.session.commit()
                    flash("Student enrolled.", "success")
        elif action == "assign_invigilator":
            e_id = request.form.get("exam_id", type=int)
            h_id = request.form.get("hall_id", type=int) or None
            t_id = request.form.get("teacher_user_id", type=int)
            can_cam = request.form.get("can_manage_cameras") == "on"
            if e_id and t_id:
                if not InvigilatorAssignment.query.filter_by(
                    exam_id=e_id, hall_id=h_id, teacher_user_id=t_id
                ).first():
                    db.session.add(
                        InvigilatorAssignment(
                            exam_id=e_id,
                            hall_id=h_id,
                            teacher_user_id=t_id,
                            can_manage_cameras=can_cam,
                        )
                    )
                    log_audit(
                        "admin.invigilator_assigned",
                        f"Assigned invigilator #{t_id} to exam #{e_id} hall #{h_id}",
                        details={"can_manage_cameras": can_cam},
                    )
                    db.session.commit()
                    flash("Invigilator assigned.", "success")
        elif action == "remove_teacher_assignment":
            aid = request.form.get("assignment_id", type=int)
            row = TeacherAssignment.query.get_or_404(aid)
            db.session.delete(row)
            log_audit("admin.teacher_unassigned", f"Removed teacher assignment #{aid}")
            db.session.commit()
            flash("Assignment removed.", "info")
        return redirect(url_for("admin.assignments"))

    return render_template(
        "admin/assignments.html",
        teachers=User.query.filter_by(role="teacher", is_active=True).order_by(User.full_name).all(),
        students=User.query.filter_by(role="student", is_active=True).order_by(User.full_name).all(),
        classes=AcademicClass.query.order_by(AcademicClass.code).all(),
        subjects=Subject.query.order_by(Subject.code).all(),
        exams=Exam.query.order_by(Exam.created_at.desc()).all(),
        halls=ExamHall.query.order_by(ExamHall.code).all(),
        teacher_assignments=TeacherAssignment.query.all(),
        invigilators=InvigilatorAssignment.query.all(),
    )


@bp.route("/exams")
@roles_required("admin")
def exams_overview():
    exams = Exam.query.order_by(Exam.created_at.desc()).all()
    return render_template("admin/exams.html", exams=exams)


@bp.route("/halls", methods=["GET", "POST"])
@roles_required("admin")
def halls():
    if request.method == "POST":
        code = (request.form.get("code") or "").strip().upper()
        name = (request.form.get("name") or "").strip()
        building = (request.form.get("building") or "").strip()
        rows = max(1, min(20, request.form.get("rows", 4, type=int)))
        cols = max(1, min(20, request.form.get("cols", 4, type=int)))
        if not (code and name):
            flash("Hall code and name are required.", "error")
            return redirect(url_for("admin.halls"))
        if ExamHall.query.filter_by(code=code).first():
            flash("Hall code already exists.", "error")
            return redirect(url_for("admin.halls"))

        hall = ExamHall(code=code, name=name, building=building, rows=rows, cols=cols, capacity=rows * cols)
        db.session.add(hall)
        db.session.flush()
        for r in range(rows):
            for c in range(cols):
                db.session.add(
                    HallSeat(hall_id=hall.id, row_index=r, col_index=c, seat_label=f"R{r+1}C{c+1}")
                )
        log_audit("admin.hall_created", f"Created hall {code} ({rows}x{cols})", target_type="hall", target_id=hall.id)
        db.session.commit()
        flash(f"Hall {code} created with {rows * cols} seats.", "success")
        return redirect(url_for("admin.halls"))

    return render_template("admin/halls.html", halls=ExamHall.query.order_by(ExamHall.code).all())


@bp.route("/cameras", methods=["GET", "POST"])
@roles_required("admin")
def cameras():
    if request.method == "POST":
        name = (request.form.get("name") or "").strip()
        hall_id = request.form.get("hall_id", type=int) or None
        source_type = (request.form.get("source_type") or "video_file").strip()
        source_uri = (request.form.get("source_uri") or "").strip()
        fps_target = max(0.5, min(5.0, request.form.get("fps_target", 2.0, type=float)))
        is_sim = request.form.get("is_simulated_fixture") == "on" or source_type == "video_file"
        if not (name and source_uri):
            flash("Camera name and source URI/filename are required.", "error")
            return redirect(url_for("admin.cameras"))
        cam = CameraSource(
            name=name,
            hall_id=hall_id,
            source_type=source_type,
            source_uri=source_uri,
            fps_target=fps_target,
            is_simulated_fixture=is_sim,
            last_status="disconnected",
        )
        db.session.add(cam)
        log_audit("admin.camera_created", f"Added camera source {name} ({source_type})")
        db.session.commit()
        flash("Camera source configured (status: disconnected until tested/started).", "success")
        return redirect(url_for("admin.cameras"))

    return render_template(
        "admin/cameras.html",
        cameras=CameraSource.query.order_by(CameraSource.id.desc()).all(),
        halls=ExamHall.query.order_by(ExamHall.code).all(),
    )


@bp.route("/settings", methods=["GET", "POST"])
@roles_required("admin")
def settings():
    if request.method == "POST":
        action = request.form.get("action")
        if action == "save_retention":
            days = max(1, min(3650, request.form.get("evidence_retention_days", 30, type=int)))
            rec = SystemSetting.query.filter_by(key="evidence_retention_days").first()
            if rec is None:
                rec = SystemSetting(
                    key="evidence_retention_days",
                    value=str(days),
                    description="Days to retain non-held event evidence before purging.",
                )
                db.session.add(rec)
            else:
                rec.value = str(days)
            rec.updated_by_id = current_user.id
            log_audit("admin.retention_updated", f"Updated evidence retention to {days} days")
            db.session.commit()
            flash(f"Evidence retention set to {days} days.", "success")
        elif action == "run_retention":
            dry = request.form.get("dry_run") == "on"
            summary = run_evidence_retention(run_by_user_id=current_user.id, dry_run=dry)
            log_audit(
                "admin.retention_run",
                f"Retention {'dry-run' if dry else 'purge'}: {summary['deleted']} eligible/deleted",
                details=summary,
            )
            db.session.commit()
            flash(
                f"Retention {'dry run' if dry else 'run'} complete: {summary['deleted']} deleted, "
                f"{summary['skipped_hold']} on hold, {summary['skipped_active_incident']} active incident.",
                "info",
            )
        return redirect(url_for("admin.settings"))

    deletions = RetentionDeletionLog.query.order_by(RetentionDeletionLog.deleted_at.desc()).limit(20).all()
    return render_template(
        "admin/settings.html",
        retention_days=get_configured_retention_days(),
        deletions=deletions,
        vision=get_vision_status(),
    )


@bp.route("/audit")
@roles_required("admin")
def audit_logs():
    action_filter = (request.args.get("action") or "").strip()
    page = max(1, request.args.get("page", 1, type=int))
    q = AuditLog.query
    if action_filter:
        q = q.filter(AuditLog.action.ilike(f"%{action_filter}%"))
    pagination = q.order_by(AuditLog.created_at.desc()).paginate(page=page, per_page=30, error_out=False)
    return render_template(
        "admin/audit.html",
        logs=pagination.items,
        pagination=pagination,
        action_filter=action_filter,
    )


@bp.route("/health")
@roles_required("admin")
def security_health():
    return render_template(
        "admin/health.html",
        vision=get_vision_status(),
        env_name=current_app.config["ENV_NAME"],
        cookie_secure=current_app.config["SESSION_COOKIE_SECURE"],
        csrf_enabled=current_app.config["WTF_CSRF_ENABLED"],
        max_streams=current_app.config["HALL_MAX_CONCURRENT_STREAMS"],
        retention_days=get_configured_retention_days(),
    )
