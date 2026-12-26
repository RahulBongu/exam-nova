from __future__ import annotations

from flask import abort, render_template
from flask_login import current_user

from app.academics import bp
from app.models.academics import AcademicClass, StudentEnrollment, TeacherAssignment
from app.models.exams import ExamAssignment, Result
from app.models.users import User
from app.services.security import can_teacher_access_student, roles_required, teacher_class_ids


@bp.route("/classes")
@roles_required("admin", "teacher")
def classes():
    if current_user.is_admin:
        cls_list = AcademicClass.query.order_by(AcademicClass.code).all()
        assignments = TeacherAssignment.query.all()
    else:
        cids = teacher_class_ids(current_user)
        cls_list = AcademicClass.query.filter(AcademicClass.id.in_(cids)).order_by(AcademicClass.code).all() if cids else []
        assignments = TeacherAssignment.query.filter_by(teacher_user_id=current_user.id).all()
    return render_template("teacher/classes.html", classes=cls_list, assignments=assignments)


@bp.route("/students")
@roles_required("admin", "teacher")
def roster():
    if current_user.is_admin:
        students = User.query.filter_by(role="student").order_by(User.full_name).all()
    else:
        cids = teacher_class_ids(current_user)
        if not cids:
            students = []
        else:
            s_ids = [
                e.student_user_id
                for e in StudentEnrollment.query.filter(StudentEnrollment.class_id.in_(cids)).all()
            ]
            students = User.query.filter(User.id.in_(s_ids)).order_by(User.full_name).all() if s_ids else []
    return render_template("teacher/roster.html", students=students)


@bp.route("/students/<int:student_id>")
@roles_required("admin", "teacher")
def student_detail(student_id: int):
    student = User.query.filter_by(id=student_id, role="student").first_or_404()
    if not current_user.is_admin and not can_teacher_access_student(current_user, student_id):
        abort(404)
    assignments = ExamAssignment.query.filter_by(student_user_id=student_id).all()
    results = Result.query.filter_by(student_user_id=student_id).all()
    return render_template("teacher/student_detail.html", student=student, assignments=assignments, results=results)
