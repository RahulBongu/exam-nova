import { useState } from "react";
import { createExam, updateExam, deleteExam } from "../../api";
import { formatTime, formatDate, getExamName, getExamId } from "../../lib/utils";
import {
  ConfirmDialog,
  DataTable,
  InlineAlert,
  StatusBadge,
} from "../../components/common";
import { Icon } from "../../components/icons";

function toDateInputValue(value) {
  return value ? String(value).slice(0, 10) : "";
}

function toTimeInputValue(value) {
  if (value === null || value === undefined || value === "") return "";
  return formatTime(value) === "—" ? "" : formatTime(value);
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
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState("all");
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

  async function handleSubmitExam(event) {
    event.preventDefault();
    setError("");
    setMessage("");

    if (startTime && endTime && endTime <= startTime) {
      setError("End time must be later than start time.");
      return;
    }

    const examData = {
      exam_name: examName.trim(),
      subject: subject.trim(),
      exam_date: examDate,
      start_time: startTime ? `${startTime}:00` : "",
      end_time: endTime ? `${endTime}:00` : "",
      mode,
    };

    try {
      setSaving(true);
      const result = editingExamId
        ? await updateExam(editingExamId, examData)
        : await createExam(examData);
      await onExamCreated?.();
      setMessage(
        result?.message ||
          (editingExamId
            ? "Examination updated successfully."
            : "Examination created successfully.")
      );
      resetForm();
    } catch (requestError) {
      console.error("Save examination error:", requestError);
      setError(requestError.message || "Unable to save the examination.");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    const examId = getExamId(deleteTarget);
    if (!examId) return;
    setDeleting(true);
    setError("");
    setMessage("");
    try {
      const result = await deleteExam(examId);
      if (Number(editingExamId) === Number(examId)) resetForm();
      await onExamCreated?.();
      setMessage(result?.message || "Examination deleted successfully.");
      setDeleteTarget(null);
    } catch (requestError) {
      setError(requestError.message || "Unable to delete the examination.");
    } finally {
      setDeleting(false);
    }
  }

  const visibleExams = exams.filter((exam) => {
    const examMode = String(exam.mode ?? exam.exam_mode ?? "").toUpperCase();
    const query = search.trim().toLowerCase();
    const matchesMode = modeFilter === "all" || examMode === modeFilter;
    const matchesText =
      !query ||
      String(getExamName(exam) ?? "").toLowerCase().includes(query) ||
      String(exam.subject ?? "").toLowerCase().includes(query) ||
      String(getExamId(exam) ?? "").includes(query);
    return matchesMode && matchesText;
  });

  return (
    <section>
      <div className="sheet-toolbar">
        <div>
          <h3>Examinations ledger</h3>
          <p>Schedule, edit and remove offline and online examinations.</p>
        </div>
        <button
          type="button"
          className="primary-button"
          onClick={showForm ? resetForm : openCreate}
        >
          <Icon name={showForm ? "arrowLeft" : "plus"} size={15} />
          {showForm ? "Cancel" : "Create exam"}
        </button>
      </div>

      {message && <InlineAlert tone="success">{message}</InlineAlert>}
      {error && <InlineAlert tone="error">{error}</InlineAlert>}

      {showForm && (
        <div className="ledger-sheet">
          <div className="sheet-header">
            <h3>{editingExamId ? "Edit examination" : "Create examination"}</h3>
            <span className="sheet-meta">
              {editingExamId ? `ID ${editingExamId}` : "NEW RECORD"}
            </span>
          </div>
          <div className="sheet-body">
            <form onSubmit={handleSubmitExam}>
              <div className="field-row">
                <div className="form-group">
                  <label htmlFor="exam-name">Examination name</label>
                  <input
                    id="exam-name"
                    type="text"
                    value={examName}
                    onChange={(event) => setExamName(event.target.value)}
                    placeholder="e.g. End Semester Examination"
                    maxLength={150}
                    required
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="exam-subject">Subject</label>
                  <input
                    id="exam-subject"
                    type="text"
                    value={subject}
                    onChange={(event) => setSubject(event.target.value)}
                    placeholder="e.g. Data Structures"
                    maxLength={100}
                    required
                  />
                </div>
              </div>
              <div className="field-row">
                <div className="form-group">
                  <label htmlFor="exam-date">Examination date</label>
                  <input
                    id="exam-date"
                    type="date"
                    value={examDate}
                    onChange={(event) => setExamDate(event.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="exam-mode">Mode</label>
                  <select
                    id="exam-mode"
                    value={mode}
                    onChange={(event) => setMode(event.target.value)}
                    required
                  >
                    <option value="ONLINE">Online (timed MCQ)</option>
                    <option value="OFFLINE">Offline (exam hall)</option>
                  </select>
                </div>
              </div>
              <div className="field-row">
                <div className="form-group">
                  <label htmlFor="exam-start-time">Start time</label>
                  <input
                    id="exam-start-time"
                    type="time"
                    value={startTime}
                    onChange={(event) => setStartTime(event.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="exam-end-time">End time</label>
                  <input
                    id="exam-end-time"
                    type="time"
                    value={endTime}
                    onChange={(event) => setEndTime(event.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="button-row">
                <button type="submit" className="primary-button" disabled={saving}>
                  <Icon name="check" size={15} />
                  {saving
                    ? "Saving..."
                    : editingExamId
                      ? "Save changes"
                      : "Create examination"}
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={resetForm}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="ledger-sheet">
        <div className="sheet-toolbar">
          <div className="toolbar-group">
            <label className="sr-only" htmlFor="exam-search">
              Search examinations
            </label>
            <input
              id="exam-search"
              type="search"
              className="search-input"
              placeholder="Search name, subject or ID"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <label className="sr-only" htmlFor="exam-mode-filter">
              Filter by mode
            </label>
            <select
              id="exam-mode-filter"
              className="filter-select"
              value={modeFilter}
              onChange={(event) => setModeFilter(event.target.value)}
            >
              <option value="all">All modes</option>
              <option value="ONLINE">Online</option>
              <option value="OFFLINE">Offline</option>
            </select>
          </div>
          <span className="sheet-meta">
            {visibleExams.length} / {exams.length} entries
          </span>
        </div>
        <DataTable
          caption="Examination schedules"
          rows={visibleExams}
          emptyMessage={
            exams.length === 0
              ? "No examinations found. Create one to begin scheduling."
              : "No examinations match the current search or filter."
          }
          columns={[
            {
              key: "exam_id",
              label: "ID",
              render: (exam) => getExamId(exam) ?? "—",
            },
            {
              key: "exam_name",
              label: "Examination",
              render: (exam) => (
                <>
                  <strong>{getExamName(exam)}</strong>
                  <span className="cell-subline">{exam.subject ?? "—"}</span>
                </>
              ),
            },
            {
              key: "exam_date",
              label: "Date & time",
              render: (exam) => (
                <>
                  {formatDate(exam.exam_date ?? exam.date)}
                  <span className="cell-subline">
                    {formatTime(exam.start_time)} – {formatTime(exam.end_time)}
                  </span>
                </>
              ),
            },
            {
              key: "mode",
              label: "Mode",
              render: (exam) => {
                const value = String(exam.mode ?? exam.exam_mode ?? "—").toUpperCase();
                const label = value === "ONLINE" ? "Online" : value === "OFFLINE" ? "Offline" : value;
                return (
                  <StatusBadge
                    tone={value === "ONLINE" ? "info" : "warning"}
                    icon={value === "ONLINE" ? "online" : "rooms"}
                  >
                    {label}
                  </StatusBadge>
                );
              },
            },
            {
              key: "actions",
              label: "Actions",
              render: (exam) => (
                <div className="table-actions">
                  <button
                    type="button"
                    className="secondary-button small-button"
                    onClick={() => openEdit(exam)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="danger-button small-button"
                    onClick={() => setDeleteTarget(exam)}
                  >
                    Delete
                  </button>
                </div>
              ),
            },
          ]}
        />
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete examination record?"
        message={`Delete "${getExamName(deleteTarget)}" (ID: ${getExamId(
          deleteTarget
        )})? Registered students, seating and attendance linked to this examination may be affected. This cannot be undone.`}
        confirmLabel="Delete examination"
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
