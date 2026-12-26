import { useState } from "react";
import { createRegistration, deleteRegistration } from "../../api";
import { getStudentName, getExamName, getRecordId, getExamId } from "../../lib/utils";
import { DataTable } from "../../components/common";

export function RegistrationsPage({
  registrations,
  students,
  exams,
  onRegistrationCreated,
}) {
  const [showForm, setShowForm] = useState(false);
  const [studentId, setStudentId] = useState("");
  const [examId, setExamId] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingRegistrationId, setDeletingRegistrationId] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function handleDeleteRegistration(item) {
    const registrationId = item.registration_id ?? item.id;
    if (!registrationId) return;

    const student = students.find(
      (entry) => Number(getRecordId(entry)) === Number(item.student_id)
    );
    const studentName = getStudentName(student) ?? `Student ${item.student_id}`;

    const confirmed = window.confirm(
      `Remove the registration for ${studentName} (Registration ID: ${registrationId})?`
    );

    if (!confirmed) return;

    setError("");
    setMessage("");
    setDeletingRegistrationId(registrationId);

    try {
      const result = await deleteRegistration(registrationId);

      if (onRegistrationCreated) {
        await onRegistrationCreated();
      }

      setMessage(result?.message || "Registration deleted successfully.");
    } catch (requestError) {
      setError(requestError.message || "Unable to delete the registration.");
    } finally {
      setDeletingRegistrationId(null);
    }
  }

  async function handleCreateRegistration(event) {
    event.preventDefault();
    setError("");
    setMessage("");

    const selectedStudentId = Number(studentId);
    const selectedExamId = Number(examId);

    if (!selectedStudentId || !selectedExamId) {
      setError("Please select both a student and an examination.");
      return;
    }

    const alreadyRegistered = registrations.some(
      (item) =>
        Number(item.student_id) === selectedStudentId &&
        Number(item.exam_id) === selectedExamId
    );

    if (alreadyRegistered) {
      setError("This student is already registered for the selected examination.");
      return;
    }

    setSaving(true);

    try {
      const result = await createRegistration({
        exam_id: selectedExamId,
        student_id: selectedStudentId,
      });

      if (onRegistrationCreated) {
        await onRegistrationCreated();
      }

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

  return (
    <section>
      <div
        className="page-heading"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "16px",
          flexWrap: "wrap",
          marginBottom: "16px",
        }}
      >
        <div>
          <h2>Exam Registrations</h2>
          <p>Register students for examinations and view existing registrations.</p>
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
          {showForm ? "Cancel" : "+ Add Registration"}
        </button>
      </div>

      {message && (
        <p role="status" style={{ color: "var(--accent)", margin: "12px 0" }}>
          {message}
        </p>
      )}

      {error && (
        <p role="alert" style={{ color: "var(--danger-text)", margin: "12px 0" }}>
          {error}
        </p>
      )}

      {showForm && (
        <div className="table-container" style={{ marginBottom: "24px" }}>
          <h3>Register Student for Examination</h3>

          <form onSubmit={handleCreateRegistration}>
            <div className="form-group">
              <label htmlFor="registration-student">Select Student *</label>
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
              <label htmlFor="registration-exam">Select Examination *</label>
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

            {students.length === 0 && (
              <p>No student records are available. Add a student first.</p>
            )}
            {exams.length === 0 && (
              <p>No examinations are available. Create an examination first.</p>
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
              {saving ? "Adding Registration..." : "Add Registration"}
            </button>
          </form>
        </div>
      )}

      <DataTable
        rows={registrations}
        emptyMessage="No registrations found."
        columns={[
          {
            key: "registration_id",
            label: "Registration ID",
            render: (item) => item.registration_id ?? item.id ?? "—",
          },
          {
            key: "student_id",
            label: "Student ID",
            render: (item) => item.student_id ?? "—",
          },
          {
            key: "student_name",
            label: "Student Name",
            render: (item) => {
              const student = students.find(
                (entry) =>
                  Number(getRecordId(entry)) === Number(item.student_id)
              );
              return getStudentName(student) ?? "—";
            },
          },
          {
            key: "exam_id",
            label: "Exam ID",
            render: (item) => item.exam_id ?? "—",
          },
          {
            key: "actions",
            label: "Actions",
            render: (item) => {
              const registrationId = item.registration_id ?? item.id;
              const isDeleting =
                Number(deletingRegistrationId) === Number(registrationId);

              return (
                <button
                  type="button"
                  className="danger-button small-button"
                  onClick={() => handleDeleteRegistration(item)}
                  disabled={deletingRegistrationId !== null}
                >
                  {isDeleting ? "Deleting..." : "Delete"}
                </button>
              );
            },
          },
        ]}
      />
    </section>
  );
}
