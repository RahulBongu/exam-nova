import { useState } from "react";
import { createExam, updateExam, deleteExam } from "../../api";
import { formatTime, formatDate, getExamName, getExamId } from "../../lib/utils";
import { DataTable } from "../../components/common";

function toDateInputValue(value) {
  if (!value) return "";
  return String(value).slice(0, 10);
}

function toTimeInputValue(value) {
  if (!value) return "";
  return String(value).slice(0, 5);
}

export function ExamsPage({ exams, onExamCreated }) {
  const [showForm, setShowForm] = useState(false);
  const [editingExamId, setEditingExamId] = useState(null);
  const [examName, setExamName] = useState("");
  const [subject, setSubject] = useState("");
  const [examDate, setExamDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [mode, setMode] = useState("ONLINE");
  const [saving, setSaving] = useState(false);
  const [deletingExamId, setDeletingExamId] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  function resetForm() {
    setExamName("");
    setSubject("");
    setExamDate("");
    setStartTime("");
    setEndTime("");
    setMode("ONLINE");
    setEditingExamId(null);
    setShowForm(false);
  }

  function openCreate() {
    setError("");
    setMessage("");
    resetForm();
    setShowForm(true);
  }

  function openEdit(exam) {
    setError("");
    setMessage("");
    setEditingExamId(getExamId(exam));
    setExamName(exam.exam_name ?? getExamName(exam) ?? "");
    setSubject(exam.subject ?? "");
    setExamDate(toDateInputValue(exam.exam_date ?? exam.date));
    setStartTime(toTimeInputValue(exam.start_time));
    setEndTime(toTimeInputValue(exam.end_time));
    setMode(String(exam.mode ?? exam.exam_mode ?? "ONLINE").toUpperCase());
    setShowForm(true);
  }

  async function notifyChanged() {
    if (onExamCreated) {
      await onExamCreated();
    }
  }

  async function handleSubmitExam(event) {
    event.preventDefault();
    setError("");
    setMessage("");

    if (endTime <= startTime) {
      setError("End time must be later than start time.");
      return;
    }

    const examData = {
      exam_name: examName.trim(),
      subject: subject.trim(),
      exam_date: examDate,
      start_time: `${startTime}:00`,
      end_time: `${endTime}:00`,
      mode,
    };

    try {
      setSaving(true);

      const result = editingExamId
        ? await updateExam(editingExamId, examData)
        : await createExam(examData);

      await notifyChanged();

      setMessage(
        result?.message ||
          (editingExamId
            ? "Examination updated successfully."
            : "Examination created successfully.")
      );
      resetForm();
    } catch (requestError) {
      console.error("Save examination error:", requestError);
      setError(
        requestError.message || "Unable to save the examination."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteExam(exam) {
    const examId = getExamId(exam);
    if (!examId) return;

    const name = getExamName(exam) ?? `Exam ${examId}`;
    const confirmed = window.confirm(
      `Delete the examination "${name}" (Exam ID: ${examId})? This cannot be undone.`
    );

    if (!confirmed) return;

    setError("");
    setMessage("");
    setDeletingExamId(examId);

    try {
      const result = await deleteExam(examId);

      if (Number(editingExamId) === Number(examId)) {
        resetForm();
      }

      await notifyChanged();
      setMessage(result?.message || "Examination deleted successfully.");
    } catch (requestError) {
      setError(requestError.message || "Unable to delete the examination.");
    } finally {
      setDeletingExamId(null);
    }
  }

  return (
    <section>
      <div className="page-heading-row">
        <div>
          <h2>Examinations</h2>
          <p>View and manage examination schedules.</p>
        </div>

        <button
          type="button"
          className="primary-button"
          onClick={() => (showForm ? resetForm() : openCreate())}
        >
          {showForm ? "Cancel" : "+ Create Exam"}
        </button>
      </div>

      {message && (
        <p role="status" className="success-message">
          {message}
        </p>
      )}

      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}

      {showForm && (
        <div className="table-container" style={{ marginBottom: "24px" }}>
          <h3>{editingExamId ? "Edit Examination" : "Create New Examination"}</h3>

          <form onSubmit={handleSubmitExam}>
            <div className="form-group">
              <label htmlFor="exam-name">Examination Name *</label>
              <input
                id="exam-name"
                type="text"
                value={examName}
                onChange={(event) => setExamName(event.target.value)}
                placeholder="Enter examination name"
                maxLength={150}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="exam-subject">Subject *</label>
              <input
                id="exam-subject"
                type="text"
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                placeholder="Enter subject"
                maxLength={100}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="exam-date">Examination Date *</label>
              <input
                id="exam-date"
                type="date"
                value={examDate}
                onChange={(event) => setExamDate(event.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="exam-start-time">Start Time *</label>
              <input
                id="exam-start-time"
                type="time"
                value={startTime}
                onChange={(event) => setStartTime(event.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="exam-end-time">End Time *</label>
              <input
                id="exam-end-time"
                type="time"
                value={endTime}
                onChange={(event) => setEndTime(event.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="exam-mode">Examination Mode *</label>
              <select
                id="exam-mode"
                value={mode}
                onChange={(event) => setMode(event.target.value)}
                required
              >
                <option value="ONLINE">ONLINE</option>
                <option value="OFFLINE">OFFLINE</option>
              </select>
            </div>

            <button
              type="submit"
              className="primary-button"
              disabled={saving}
            >
              {saving
                ? editingExamId
                  ? "Saving Examination..."
                  : "Creating Examination..."
                : editingExamId
                  ? "Save Changes"
                  : "Create Examination"}
            </button>
          </form>
        </div>
      )}

      <DataTable
        rows={exams}
        emptyMessage="No examinations found."
        columns={[
          {
            key: "exam_id",
            label: "Exam ID",
            render: (exam) => getExamId(exam) ?? "—",
          },
          {
            key: "exam_name",
            label: "Exam Name",
            render: (exam) => getExamName(exam),
          },
          {
            key: "subject",
            label: "Subject",
            render: (exam) => exam.subject ?? "—",
          },
          {
            key: "exam_date",
            label: "Exam Date",
            render: (exam) => formatDate(exam.exam_date ?? exam.date),
          },
          {
            key: "start_time",
            label: "Start Time",
            render: (exam) => formatTime(exam.start_time),
          },
          {
            key: "end_time",
            label: "End Time",
            render: (exam) => formatTime(exam.end_time),
          },
          {
            key: "mode",
            label: "Mode",
            render: (exam) => {
              const value = String(exam.mode ?? exam.exam_mode ?? "—").toUpperCase();
              return (
                <span className={value === "ONLINE" ? "badge badge-online" : "badge badge-offline"}>
                  {value}
                </span>
              );
            },
          },
          {
            key: "actions",
            label: "Actions",
            render: (exam) => {
              const examId = getExamId(exam);
              const isDeleting = Number(deletingExamId) === Number(examId);

              return (
                <div className="button-row">
                  <button
                    type="button"
                    className="secondary-button small-button"
                    onClick={() => openEdit(exam)}
                    disabled={deletingExamId !== null}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="danger-button small-button"
                    onClick={() => handleDeleteExam(exam)}
                    disabled={deletingExamId !== null}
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
