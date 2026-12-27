import { useState } from "react";
import {
  resetStudentPassword,
  updateStudent,
  deleteStudent,
} from "../../api";
import { getStudentName, getRecordId } from "../../lib/utils";
import {
  ConfirmDialog,
  CredentialSheet,
  DataTable,
  InlineAlert,
} from "../../components/common";
import { Icon } from "../../components/icons";

export function StudentsPage({ students, onStudentsChanged }) {
  const [resettingStudentId, setResettingStudentId] = useState(null);
  const [resetCredentials, setResetCredentials] = useState(null);
  const [resetError, setResetError] = useState("");
  const [resetTarget, setResetTarget] = useState(null);

  const [editingStudent, setEditingStudent] = useState(null);
  const [editForm, setEditForm] = useState({
    register_number: "",
    full_name: "",
    email: "",
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [search, setSearch] = useState("");

  async function performPasswordReset(student) {
    const studentId = getRecordId(student);
    if (!studentId) {
      setResetError("Student ID is missing. The password cannot be reset.");
      return;
    }
    const studentName = getStudentName(student) ?? `Student ${studentId}`;
    setResettingStudentId(studentId);
    setResetCredentials(null);
    setResetError("");
    setResetTarget(null);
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
            "The password reset response did not include a temporary password."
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
      await onStudentsChanged?.();
    } catch (error) {
      setActionError(error.message || "Unable to update the student record.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function performDelete() {
    const studentId = getRecordId(deleteTarget);
    if (!studentId) return;
    setActionError("");
    setActionMessage("");
    setDeleting(true);
    try {
      const result = await deleteStudent(studentId);
      if (editingStudent && Number(getRecordId(editingStudent)) === Number(studentId)) {
        setEditingStudent(null);
      }
      setActionMessage(result?.message || "Student deleted successfully.");
      setDeleteTarget(null);
      await onStudentsChanged?.();
    } catch (error) {
      setActionError(error.message || "Unable to delete the student record.");
    } finally {
      setDeleting(false);
    }
  }

  const visibleStudents = students.filter((student) => {
    const query = search.trim().toLowerCase();
    return (
      !query ||
      String(getStudentName(student) ?? "").toLowerCase().includes(query) ||
      String(student.register_number ?? "").toLowerCase().includes(query) ||
      String(getRecordId(student) ?? "").includes(query) ||
      String(student.email ?? "").toLowerCase().includes(query)
    );
  });

  return (
    <section>
      <div className="sheet-toolbar">
        <div>
          <h3>Student register</h3>
          <p>Edit student records and issue temporary login passwords.</p>
        </div>
        <label className="sr-only" htmlFor="student-search">
          Search students
        </label>
        <input
          id="student-search"
          type="search"
          className="search-input"
          placeholder="Search name, register no. or ID"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      {actionMessage && <InlineAlert tone="success">{actionMessage}</InlineAlert>}
      {actionError && <InlineAlert tone="error">{actionError}</InlineAlert>}
      {resetError && <InlineAlert tone="error">{resetError}</InlineAlert>}

      {resetCredentials && (
        <div className="ledger-sheet" role="status">
          <div className="sheet-header">
            <h3>Temporary password generated</h3>
            <span className="sheet-meta">STUDENT #{resetCredentials.studentId}</span>
          </div>
          <div className="sheet-body">
            <p>
              <strong>{resetCredentials.studentName}</strong>
              {resetCredentials.username ? ` · Username: ${resetCredentials.username}` : ""}
            </p>
            <CredentialSheet
              label="Temporary password"
              value={resetCredentials.temporaryPassword}
            />
            <InlineAlert tone="warning">
              {resetCredentials.message} Share this password securely with the
              student. It is valid for {resetCredentials.expiresInDays} days and
              must be changed on first login.
            </InlineAlert>
            <button
              type="button"
              className="secondary-button small-button"
              onClick={() => setResetCredentials(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {editingStudent && (
        <div className="ledger-sheet">
          <div className="sheet-header">
            <h3>Edit student</h3>
            <span className="sheet-meta">ID {getRecordId(editingStudent)}</span>
          </div>
          <div className="sheet-body">
            <form onSubmit={handleUpdateStudent}>
              <div className="field-row">
                <div className="form-group">
                  <label htmlFor="edit-register-number">Register number</label>
                  <input
                    id="edit-register-number"
                    type="text"
                    value={editForm.register_number}
                    onChange={(event) =>
                      setEditForm((prev) => ({
                        ...prev,
                        register_number: event.target.value,
                      }))
                    }
                    maxLength={30}
                    required
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="edit-student-name">Full name</label>
                  <input
                    id="edit-student-name"
                    type="text"
                    value={editForm.full_name}
                    onChange={(event) =>
                      setEditForm((prev) => ({
                        ...prev,
                        full_name: event.target.value,
                      }))
                    }
                    maxLength={100}
                    required
                  />
                </div>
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
                <button
                  type="submit"
                  className="primary-button"
                  disabled={savingEdit}
                >
                  <Icon name="check" size={15} />
                  {savingEdit ? "Saving..." : "Save changes"}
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
        </div>
      )}

      <DataTable
        caption="Student records"
        rows={visibleStudents}
        emptyMessage={
          students.length === 0
            ? "No students found. Add a student to create their account."
            : "No students match the current search."
        }
        columns={[
          {
            key: "student_id",
            label: "ID",
            render: (student) => getRecordId(student) ?? "—",
          },
          {
            key: "register_number",
            label: "Register no.",
            render: (student) =>
              student.register_number ??
              student.student_code ??
              student.roll_number ??
              student.roll_no ??
              "—",
          },
          {
            key: "student_name",
            label: "Student name",
            render: (student) => getStudentName(student) ?? "—",
          },
          { key: "email", label: "Email", render: (student) => student.email ?? "—" },
          {
            key: "actions",
            label: "Actions",
            render: (student) => (
              <div className="table-actions">
                <button
                  type="button"
                  className="secondary-button small-button"
                  onClick={() => startEditing(student)}
                  disabled={savingEdit || deleting}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="secondary-button small-button"
                  onClick={() => {
                    setResetError("");
                    setResetTarget(student);
                  }}
                  disabled={resettingStudentId !== null}
                >
                  <Icon name="key" size={13} />
                  {Number(resettingStudentId) === Number(getRecordId(student))
                    ? "Resetting..."
                    : "Reset password"}
                </button>
                <button
                  type="button"
                  className="danger-button small-button"
                  onClick={() => setDeleteTarget(student)}
                  disabled={deleting}
                >
                  Delete
                </button>
              </div>
            ),
          },
        ]}
      />

      <ConfirmDialog
        open={Boolean(resetTarget)}
        title="Reset student password?"
        message={`Reset the login password for ${getStudentName(
          resetTarget
        )} (ID: ${getRecordId(resetTarget)})? Their current login sessions will be invalidated and a new temporary password will be generated.`}
        confirmLabel="Reset password"
        tone="primary"
        onConfirm={() => performPasswordReset(resetTarget)}
        onCancel={() => setResetTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete student record?"
        message={`Delete ${getStudentName(deleteTarget)} (ID: ${getRecordId(
          deleteTarget
        )}) and their login account? This cannot be undone.`}
        confirmLabel="Delete student"
        busy={deleting}
        onConfirm={performDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
