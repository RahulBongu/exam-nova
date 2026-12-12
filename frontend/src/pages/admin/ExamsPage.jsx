import { useState } from "react";
import {
  CalendarBlank,
  PencilSimple,
  Plus,
  Trash,
} from "@phosphor-icons/react";
import { createExam, deleteExam, updateExam } from "../../api";
import {
  Alert,
  Badge,
  ConfirmModal,
  DataTable,
  Modal,
} from "../../components/ui/UiKit";
import { formatDate, formatTime, getExamId, getExamMode, getExamName } from "../../utils/format";

export default function ExamsPage({ exams, onRefresh, onToast, onNavigate }) {
  const [modeFilter, setModeFilter] = useState("ALL");
  const [formOpen, setFormOpen] = useState(false);
  const [editingExam, setEditingExam] = useState(null);

  const [examName, setExamName] = useState("");
  const [subject, setSubject] = useState("");
  const [examDate, setExamDate] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("11:00");
  const [mode, setMode] = useState("ONLINE");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const filteredExams = exams.filter((exam) =>
    modeFilter === "ALL" ? true : getExamMode(exam) === modeFilter
  );

  function openCreate() {
    setEditingExam(null);
    setExamName("");
    setSubject("");
    setExamDate("");
    setStartTime("09:00");
    setEndTime("11:00");
    setMode("ONLINE");
    setFormError("");
    setFormOpen(true);
  }

  function openEdit(exam) {
    setEditingExam(exam);
    setExamName(getExamName(exam));
    setSubject(exam.subject || "");
    setExamDate(String(exam.exam_date || "").slice(0, 10));
    setStartTime(formatTime(exam.start_time));
    setEndTime(formatTime(exam.end_time));
    setMode(getExamMode(exam) || "ONLINE");
    setFormError("");
    setFormOpen(true);
  }

  async function handleSave(event) {
    event.preventDefault();
    setFormError("");
    if (endTime <= startTime) {
      setFormError("End time must be later than start time.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        exam_name: examName.trim(),
        subject: subject.trim(),
        exam_date: examDate,
        start_time: startTime.length === 5 ? `${startTime}:00` : startTime,
        end_time: endTime.length === 5 ? `${endTime}:00` : endTime,
        mode,
      };
      if (editingExam) {
        await updateExam(getExamId(editingExam), payload);
        onToast?.("Examination updated.", "success");
      } else {
        await createExam(payload);
        onToast?.("Examination scheduled.", "success");
      }
      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(err.message || "Unable to save examination.");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteExam(getExamId(deleteTarget));
      setDeleteTarget(null);
      onToast?.("Examination deleted.", "success");
      await onRefresh();
    } catch (err) {
      onToast?.(err.message || "Unable to delete examination.", "error");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>Examinations</h1>
          <p>Schedule offline hall exams and online MCQ assessments.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <Plus size={16} weight="bold" /> Schedule Exam
          </button>
        </div>
      </div>

      <div className="surface-card">
        <DataTable
          rows={filteredExams}
          rowKey={(row) => getExamId(row)}
          searchPlaceholder="Search exams or subjects..."
          searchKeys={["exam_name", "subject", "mode"]}
          emptyTitle="No examinations found"
          emptyDescription="Schedule an online or offline examination to begin managing registrations."
          toolbarRight={
            <div style={{ display: "flex", gap: "6px" }}>
              {["ALL", "ONLINE", "OFFLINE"].map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`btn btn-sm ${modeFilter === m ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setModeFilter(m)}
                >
                  {m}
                </button>
              ))}
            </div>
          }
          columns={[
            {
              key: "exam_id",
              label: "ID",
              render: (row) => <span className="mono">#{getExamId(row)}</span>,
            },
            {
              key: "exam_name",
              label: "Examination",
              render: (row) => (
                <div>
                  <strong>{getExamName(row)}</strong>
                  <div style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                    {row.subject}
                  </div>
                </div>
              ),
            },
            {
              key: "schedule",
              label: "Schedule",
              render: (row) => (
                <div className="mono" style={{ fontSize: "12.5px" }}>
                  <div>{formatDate(row.exam_date)}</div>
                  <div style={{ color: "var(--ink-muted)" }}>
                    {formatTime(row.start_time)} – {formatTime(row.end_time)}
                  </div>
                </div>
              ),
            },
            {
              key: "mode",
              label: "Mode",
              render: (row) => (
                <Badge tone={getExamMode(row) === "ONLINE" ? "accent" : "neutral"}>
                  {getExamMode(row)}
                </Badge>
              ),
            },
            {
              key: "stats",
              label: "Coverage",
              render: (row) => (
                <div className="mono" style={{ fontSize: "12px" }}>
                  <span>{row.registered_count ?? 0} students</span>
                  {getExamMode(row) === "ONLINE" && (
                    <span style={{ display: "block", color: "var(--ink-muted)" }}>
                      {row.question_count ?? 0} questions
                    </span>
                  )}
                </div>
              ),
            },
            {
              key: "actions",
              label: "Actions",
              render: (row) => (
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  {getExamMode(row) === "ONLINE" ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onNavigate?.("Question Bank")}
                    >
                      Questions
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onNavigate?.("Seating Assignments")}
                    >
                      Seating
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => openEdit(row)}
                  >
                    <PencilSimple size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => setDeleteTarget(row)}
                  >
                    <Trash size={14} />
                  </button>
                </div>
              ),
            },
          ]}
        />
      </div>

      <Modal
        open={formOpen}
        title={editingExam ? "Edit Examination" : "Schedule New Examination"}
        onClose={() => setFormOpen(false)}
      >
        {formError && <Alert tone="danger">{formError}</Alert>}
        <form onSubmit={handleSave} style={{ display: "grid", gap: "14px" }}>
          <div className="form-field">
            <label htmlFor="ex-name">Examination Name *</label>
            <input
              id="ex-name"
              className="input"
              value={examName}
              onChange={(e) => setExamName(e.target.value)}
              placeholder="e.g. Midterm Assessment 2026"
              maxLength={150}
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="ex-subj">Subject / Course *</label>
            <input
              id="ex-subj"
              className="input"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. CS-301 Algorithms"
              maxLength={100}
              required
            />
          </div>

          <div className="two-col-grid">
            <div className="form-field">
              <label htmlFor="ex-date">Exam Date *</label>
              <input
                id="ex-date"
                className="input mono"
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="ex-mode">Delivery Mode *</label>
              <select
                id="ex-mode"
                className="select"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
              >
                <option value="ONLINE">ONLINE (MCQ Portal)</option>
                <option value="OFFLINE">OFFLINE (Hall Seating)</option>
              </select>
            </div>
          </div>

          <div className="two-col-grid">
            <div className="form-field">
              <label htmlFor="ex-start">Start Time *</label>
              <input
                id="ex-start"
                className="input mono"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="ex-end">End Time *</label>
              <input
                id="ex-end"
                className="input mono"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                required
              />
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "6px" }}>
            <button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <CalendarBlank size={15} />
              {saving ? "Saving..." : editingExam ? "Save Changes" : "Schedule Exam"}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Examination"
        message={`Delete "${getExamName(deleteTarget)}"? Examinations with student registrations or attempts cannot be deleted.`}
        confirmLabel="Delete Examination"
        danger
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
