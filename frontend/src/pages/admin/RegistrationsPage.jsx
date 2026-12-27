import { useState } from "react";
import { createRegistration, deleteRegistration } from "../../api";
import {
  getStudentName,
  getExamName,
  getRecordId,
  getExamId,
} from "../../lib/utils";
import {
  ConfirmDialog,
  DataTable,
  InlineAlert,
} from "../../components/common";
import { Icon } from "../../components/icons";

export function RegistrationsPage({
  registrations,
  students,
  exams,
  onRegistrationCreated,
}) {
  const [showForm, setShowForm] = useState(false);
  const [studentId, setStudentId] = useState("");
  const [examId, setExamId] = useState("");
  const [examFilter, setExamFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function performDelete() {
    const registrationId = deleteTarget?.registration_id ?? deleteTarget?.id;
    if (!registrationId) return;
    setError("");
    setMessage("");
    setDeleting(true);
    try {
      const result = await deleteRegistration(registrationId);
      await onRegistrationCreated?.();
      setMessage(result?.message || "Registration removed successfully.");
      setDeleteTarget(null);
    } catch (requestError) {
      setError(requestError.message || "Unable to delete the registration.");
    } finally {
      setDeleting(false);
    }
  }

  async function handleCreateRegistration(event) {
    event.preventDefault();
    setError("");
    setMessage("");

    const selectedStudentId = Number(studentId);
    const selectedExamId = Number(examId);
    if (!selectedStudentId || !selectedExamId) {
      setError("Select both a student and an examination.");
      return;
    }
    if (
      registrations.some(
        (item) =>
          Number(item.student_id) === selectedStudentId &&
          Number(item.exam_id) === selectedExamId
      )
    ) {
      setError("This student is already registered for the selected examination.");
      return;
    }

    setSaving(true);
    try {
      const result = await createRegistration({
        exam_id: selectedExamId,
        student_id: selectedStudentId,
      });
      await onRegistrationCreated?.();
      setMessage(result?.message || "Student registered successfully.");
      setStudentId("");
      setExamId("");
      setShowForm(false);
    } catch (requestError) {
      console.error("Create registration error:", requestError);
      setError(
        requestError.message || "Unable to create the examination registration."
      );
    } finally {
      setSaving(false);
    }
  }

  const visibleRegistrations = registrations.filter((item) => {
    const matchesExam =
      examFilter === "all" || Number(item.exam_id) === Number(examFilter);
    const query = search.trim().toLowerCase();
    const student = students.find(
      (entry) => Number(getRecordId(entry)) === Number(item.student_id)
    );
    const matchesText =
      !query ||
      String(getStudentName(student) ?? "").toLowerCase().includes(query) ||
      String(item.student_id ?? "").includes(query) ||
      String(getExamName(exams.find((e) => Number(getExamId(e)) === Number(item.exam_id))) ?? "")
        .toLowerCase()
        .includes(query);
    return matchesExam && matchesText;
  });

  return (
    <section>
      <div className="sheet-toolbar">
        <div>
          <h3>Exam registrations</h3>
          <p>Register students for examinations and manage eligibility.</p>
        </div>
        <button
          type="button"
          className="primary-button"
          onClick={() => {
            setShowForm((previous) => !previous);
            setError("");
            setMessage("");
          }}
        >
          <Icon name={showForm ? "arrowLeft" : "plus"} size={15} />
          {showForm ? "Cancel" : "Add registration"}
        </button>
      </div>

      {message && <InlineAlert tone="success">{message}</InlineAlert>}
      {error && <InlineAlert tone="error">{error}</InlineAlert>}

      {showForm && (
        <div className="ledger-sheet">
          <div className="sheet-header">
            <h3>Register student for examination</h3>
            <span className="sheet-meta">NEW ENTRY</span>
          </div>
          <div className="sheet-body">
            <form onSubmit={handleCreateRegistration}>
              <div className="field-row">
                <div className="form-group">
                  <label htmlFor="registration-student">Student</label>
                  <select
                    id="registration-student"
                    value={studentId}
                    onChange={(event) => setStudentId(event.target.value)}
                    required
                    disabled={saving}
                  >
                    <option value="">Choose a student</option>
                    {students.map((student, index) => {
                      const id = getRecordId(student);
                      return (
                        <option key={id ?? index} value={id ?? ""}>
                          {getStudentName(student) ?? `Student ${id}`} (ID: {id})
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div className="form-group">
                  <label htmlFor="registration-exam">Examination</label>
                  <select
                    id="registration-exam"
                    value={examId}
                    onChange={(event) => setExamId(event.target.value)}
                    required
                    disabled={saving}
                  >
                    <option value="">Choose an examination</option>
                    {exams.map((exam, index) => {
                      const id = getExamId(exam);
                      return (
                        <option key={id ?? index} value={id ?? ""}>
                          {getExamName(exam)} (ID: {id})
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>
              {students.length === 0 && (
                <InlineAlert tone="info">
                  No student records are available. Add a student first.
                </InlineAlert>
              )}
              {exams.length === 0 && (
                <InlineAlert tone="info">
                  No examinations are available. Create an examination first.
                </InlineAlert>
              )}
              <button
                type="submit"
                className="primary-button"
                disabled={
                  saving ||
                  students.length === 0 ||
                  exams.length === 0 ||
                  !studentId ||
                  !examId
                }
              >
                <Icon name="check" size={15} />
                {saving ? "Adding registration..." : "Add registration"}
              </button>
            </form>
          </div>
        </div>
      )}

      <div className="ledger-sheet">
        <div className="sheet-toolbar">
          <div className="toolbar-group">
            <label className="sr-only" htmlFor="registration-search">
              Search registrations
            </label>
            <input
              id="registration-search"
              type="search"
              className="search-input"
              placeholder="Search student or exam"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <label className="sr-only" htmlFor="registration-exam-filter">
              Filter by examination
            </label>
            <select
              id="registration-exam-filter"
              className="filter-select"
              value={examFilter}
              onChange={(event) => setExamFilter(event.target.value)}
            >
              <option value="all">All examinations</option>
              {exams.map((exam) => (
                <option key={getExamId(exam)} value={getExamId(exam)}>
                  {getExamName(exam)}
                </option>
              ))}
            </select>
          </div>
          <span className="sheet-meta">
            {visibleRegistrations.length} / {registrations.length} ENTRIES
          </span>
        </div>
        <DataTable
          caption="Examination registrations"
          rows={visibleRegistrations}
          emptyMessage={
            registrations.length === 0
              ? "No registrations found. Register a student for an examination."
              : "No registrations match the current filters."
          }
          columns={[
            {
              key: "registration_id",
              label: "Reg. ID",
              render: (item) => item.registration_id ?? item.id ?? "—",
            },
            {
              key: "student",
              label: "Student",
              render: (item) => {
                const student = students.find(
                  (entry) => Number(getRecordId(entry)) === Number(item.student_id)
                );
                return (
                  <>
                    <strong>{getStudentName(student) ?? "—"}</strong>
                    <span className="cell-subline">Student #{item.student_id}</span>
                  </>
                );
              },
            },
            {
              key: "exam",
              label: "Examination",
              render: (item) => {
                const exam = exams.find(
                  (entry) => Number(getExamId(entry)) === Number(item.exam_id)
                );
                return (
                  <>
                    <strong>{getExamName(exam) ?? `Exam #${item.exam_id}`}</strong>
                    <span className="cell-subline">Exam #{item.exam_id}</span>
                  </>
                );
              },
            },
            {
              key: "actions",
              label: "Actions",
              render: (item) => (
                <div className="table-actions">
                  <button
                    type="button"
                    className="danger-button small-button"
                    onClick={() => setDeleteTarget(item)}
                    disabled={deleting}
                  >
                    Remove
                  </button>
                </div>
              ),
            },
          ]}
        />
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove registration?"
        message={`Remove registration #${
          deleteTarget?.registration_id ?? deleteTarget?.id
        } for student #${deleteTarget?.student_id} on exam #${
          deleteTarget?.exam_id
        }?`}
        confirmLabel="Remove registration"
        busy={deleting}
        onConfirm={performDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
