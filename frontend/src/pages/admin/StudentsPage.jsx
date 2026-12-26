import { useState } from "react";
import {
  resetStudentPassword,
  updateStudent,
  deleteStudent,
} from "../../api";
import { getStudentName, getRecordId } from "../../lib/utils";
import { DataTable } from "../../components/common";

export function StudentsPage({ students, onStudentsChanged }) {
  const [resettingStudentId, setResettingStudentId] = useState(null);
  const [resetCredentials, setResetCredentials] = useState(null);
  const [resetError, setResetError] = useState("");

  const [editingStudent, setEditingStudent] = useState(null);
  const [editForm, setEditForm] = useState({
    register_number: "",
    full_name: "",
    email: "",
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingStudentId, setDeletingStudentId] = useState(null);
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");

  async function handleResetStudentPassword(student) {
    const studentId = getRecordId(student);

    if (!studentId) {
      setResetError("Student ID is missing. The password cannot be reset.");
      return;
    }

    const studentName = getStudentName(student) ?? `Student ${studentId}`;
    const confirmed = window.confirm(
      `Reset the login password for ${studentName} (Student ID: ${studentId})? The student's current login sessions will be invalidated.`
    );

    if (!confirmed) return;

    setResettingStudentId(studentId);
    setResetCredentials(null);
    setResetError("");

    try {
      const result = await resetStudentPassword(studentId);

      const username =
        result?.username ??
        result?.login_credentials?.username ??
        result?.credentials?.username ??
        null;

      const temporaryPassword =
        result?.temporary_password ??
        result?.login_credentials?.temporary_password ??
        result?.credentials?.temporary_password ??
        null;

      if (!temporaryPassword) {
        throw new Error(
          result?.message ||
            "The password reset response did not include a temporary password. Check the backend response."
        );
      }

      setResetCredentials({
        studentId,
        studentName,
        username,
        temporaryPassword,
        message: result?.message ?? "Student password reset successfully.",
        expiresInDays: result?.expires_in_days ?? result?.validity_days ?? 7,
      });
    } catch (error) {
      console.error("Student password reset error:", error);
      setResetError(error.message || "Unable to reset the student's password.");
    } finally {
      setResettingStudentId(null);
    }
  }

  function startEditing(student) {
    setActionError("");
    setActionMessage("");
    setEditingStudent(student);
    setEditForm({
      register_number: student.register_number ?? "",
      full_name: student.full_name ?? getStudentName(student) ?? "",
      email: student.email ?? "",
    });
  }

  async function handleUpdateStudent(event) {
    event.preventDefault();

    const studentId = getRecordId(editingStudent);
    if (!studentId) return;

    setActionError("");
    setActionMessage("");
    setSavingEdit(true);

    try {
      const result = await updateStudent(studentId, {
        register_number: editForm.register_number.trim(),
        full_name: editForm.full_name.trim(),
        email: editForm.email.trim() || null,
      });

      setEditingStudent(null);
      setActionMessage(result?.message || "Student updated successfully.");

      if (onStudentsChanged) {
        await onStudentsChanged();
      }
    } catch (error) {
      setActionError(error.message || "Unable to update the student record.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteStudent(student) {
    const studentId = getRecordId(student);
    if (!studentId) return;

    const studentName = getStudentName(student) ?? `Student ${studentId}`;
    const confirmed = window.confirm(
      `Delete ${studentName} (Student ID: ${studentId}) and their login account? This cannot be undone.`
    );

    if (!confirmed) return;

    setActionError("");
    setActionMessage("");
    setDeletingStudentId(studentId);

    try {
      const result = await deleteStudent(studentId);

      if (editingStudent && Number(getRecordId(editingStudent)) === Number(studentId)) {
        setEditingStudent(null);
      }

      setActionMessage(result?.message || "Student deleted successfully.");

      if (onStudentsChanged) {
        await onStudentsChanged();
      }
    } catch (error) {
      setActionError(error.message || "Unable to delete the student record.");
    } finally {
      setDeletingStudentId(null);
    }
  }

  return (
    <section>
      <h2>Students</h2>
      <p>View registered students in ExamNova.</p>

      {actionMessage && (
        <p role="status" className="success-message" style={{ marginTop: "12px" }}>
          {actionMessage}
        </p>
      )}

      {actionError && (
        <p role="alert" className="error-message" style={{ marginTop: "12px" }}>
          {actionError}
        </p>
      )}

      {resetError && (
        <p role="alert" className="error-message" style={{ marginTop: "12px" }}>
          {resetError}
        </p>
      )}

      {resetCredentials && (
        <div
          className="card"
          role="status"
          style={{
            marginTop: "16px",
            marginBottom: "20px",
            border: "1px solid var(--rule-strong)",
          }}
        >
          <h3>Temporary Password Generated</h3>
          <p>{resetCredentials.message}</p>
          <p>
            <strong>Student:</strong> {resetCredentials.studentName}
          </p>
          <p>
            <strong>Student ID:</strong> {resetCredentials.studentId}
          </p>
          {resetCredentials.username && (
            <p>
              <strong>Username:</strong> {resetCredentials.username}
            </p>
          )}
          <p>
            <strong>Temporary Password:</strong>{" "}
            <code>{resetCredentials.temporaryPassword}</code>
          </p>
          <p style={{ color: "var(--warning-text)", marginTop: "10px" }}>
            Share this temporary password securely with the student. It is
            valid for {resetCredentials.expiresInDays} days, and the student
            must change it after logging in.
          </p>
          <button
            type="button"
            className="primary-button"
            onClick={() => setResetCredentials(null)}
          >
            Close
          </button>
        </div>
      )}

      {editingStudent && (
        <div className="table-container" style={{ marginTop: "20px", marginBottom: "24px" }}>
          <h3>Edit Student</h3>

          <form onSubmit={handleUpdateStudent}>
            <div className="form-group">
              <label htmlFor="edit-register-number">Register Number *</label>
              <input
                id="edit-register-number"
                type="text"
                value={editForm.register_number}
                onChange={(event) =>
                  setEditForm((prev) => ({ ...prev, register_number: event.target.value }))
                }
                maxLength={30}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="edit-student-name">Full Name *</label>
              <input
                id="edit-student-name"
                type="text"
                value={editForm.full_name}
                onChange={(event) =>
                  setEditForm((prev) => ({ ...prev, full_name: event.target.value }))
                }
                maxLength={100}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="edit-student-email">Email</label>
              <input
                id="edit-student-email"
                type="email"
                value={editForm.email}
                onChange={(event) =>
                  setEditForm((prev) => ({ ...prev, email: event.target.value }))
                }
                maxLength={150}
              />
            </div>

            <div className="button-row">
              <button type="submit" className="primary-button" disabled={savingEdit}>
                {savingEdit ? "Saving..." : "Save Changes"}
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setEditingStudent(null)}
                disabled={savingEdit}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      <DataTable
        rows={students}
        emptyMessage="No students found."
        columns={[
          {
            key: "student_id",
            label: "Student ID",
            render: (student) => getRecordId(student) ?? "—",
          },
          {
            key: "register_number",
            label: "Register Number",
            render: (student) =>
              student.register_number ??
              student.student_code ??
              student.roll_number ??
              student.roll_no ??
              "—",
          },
          {
            key: "student_name",
            label: "Student Name",
            render: (student) => getStudentName(student) ?? "—",
          },
          {
            key: "email",
            label: "Email",
            render: (student) => student.email ?? "—",
          },
          {
            key: "actions",
            label: "Actions",
            render: (student) => {
              const studentId = getRecordId(student);
              const isResetting =
                Number(resettingStudentId) === Number(studentId);
              const isDeleting =
                Number(deletingStudentId) === Number(studentId);

              return (
                <div className="button-row">
                  <button
                    type="button"
                    className="secondary-button small-button"
                    onClick={() => startEditing(student)}
                    disabled={savingEdit || deletingStudentId !== null}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="primary-button small-button"
                    onClick={() => handleResetStudentPassword(student)}
                    disabled={resettingStudentId !== null}
                  >
                    {isResetting ? "Resetting..." : "Reset Password"}
                  </button>
                  <button
                    type="button"
                    className="danger-button small-button"
                    onClick={() => handleDeleteStudent(student)}
                    disabled={deletingStudentId !== null}
                  >
                    {isDeleting ? "Deleting..." : "Delete"}
                  </button>
                </div>
              );
            },
          },
        ]}
      />
    </section>
  );
}
