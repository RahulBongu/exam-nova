import { useState } from "react";
import { Plus, Trash, UsersThree } from "@phosphor-icons/react";
import {
  bulkCreateRegistrations,
  createRegistration,
  deleteRegistration,
} from "../../api";
import {
  Alert,
  Badge,
  ConfirmModal,
  DataTable,
  Modal,
} from "../../components/ui/UiKit";
import { formatDateTime, getExamId, getExamName } from "../../utils/format";

export default function RegistrationsPage({
  registrations,
  students,
  exams,
  onRefresh,
  onToast,
}) {
  const [filterExamId, setFilterExamId] = useState("");
  const [singleOpen, setSingleOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);

  const [examId, setExamId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [selectedStudentIds, setSelectedStudentIds] = useState([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const visibleRegistrations = filterExamId
    ? registrations.filter((r) => Number(r.exam_id) === Number(filterExamId))
    : registrations;

  async function handleCreateSingle(event) {
    event.preventDefault();
    setFormError("");
    if (!examId || !studentId) {
      setFormError("Please select both an examination and a student.");
      return;
    }

    setSaving(true);
    try {
      await createRegistration({
        exam_id: Number(examId),
        student_id: Number(studentId),
      });
      setSingleOpen(false);
      onToast?.("Student registered for examination.", "success");
      await onRefresh();
    } catch (err) {
      setFormError(err.message || "Unable to register student.");
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateBulk(event) {
    event.preventDefault();
    setFormError("");
    if (!examId || selectedStudentIds.length === 0) {
      setFormError("Select an examination and at least one student.");
      return;
    }

    setSaving(true);
    try {
      const res = await bulkCreateRegistrations(examId, selectedStudentIds);
      setBulkOpen(false);
      setSelectedStudentIds([]);
      onToast?.(res?.message || "Bulk registration completed.", "success");
      await onRefresh();
    } catch (err) {
      setFormError(err.message || "Unable to bulk register students.");
    } finally {
      setSaving(false);
    }
  }

  function toggleStudentSelection(id) {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function selectUnregisteredForExam() {
    if (!examId) return;
    const registeredSet = new Set(
      registrations
        .filter((r) => Number(r.exam_id) === Number(examId))
        .map((r) => Number(r.student_id))
    );
    const available = students
      .map((s) => Number(s.student_id))
      .filter((id) => !registeredSet.has(id));
    setSelectedStudentIds(available);
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteRegistration(deleteTarget.registration_id);
      setDeleteTarget(null);
      onToast?.("Registration removed.", "success");
      await onRefresh();
    } catch (err) {
      onToast?.(err.message || "Unable to remove registration.", "error");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>Exam Registrations</h1>
          <p>Enroll individual students or entire cohorts into scheduled examinations.</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setFormError("");
              setSelectedStudentIds([]);
              setExamId(filterExamId || String(getExamId(exams[0]) || ""));
              setBulkOpen(true);
            }}
          >
            <UsersThree size={16} /> Bulk Enroll
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setFormError("");
              setExamId(filterExamId || String(getExamId(exams[0]) || ""));
              setStudentId("");
              setSingleOpen(true);
            }}
          >
            <Plus size={16} weight="bold" /> Register Student
          </button>
        </div>
      </div>

      <div className="surface-card">
        <DataTable
          rows={visibleRegistrations}
          rowKey={(row) => row.registration_id}
          searchPlaceholder="Search student, register number, or exam..."
          searchKeys={["full_name", "register_number", "exam_name", "subject"]}
          emptyTitle="No exam registrations found"
          emptyDescription="Register students for an exam using Register Student or Bulk Enroll."
          toolbarRight={
            <select
              className="select"
              style={{ width: "auto", minWidth: "220px" }}
              value={filterExamId}
              onChange={(e) => setFilterExamId(e.target.value)}
            >
              <option value="">All Examinations ({registrations.length})</option>
              {exams.map((ex) => (
                <option key={getExamId(ex)} value={getExamId(ex)}>
                  {getExamName(ex)}
                </option>
              ))}
            </select>
          }
          columns={[
            {
              key: "registration_id",
              label: "Reg ID",
              render: (row) => <span className="mono">#{row.registration_id}</span>,
            },
            {
              key: "student",
              label: "Student",
              render: (row) => (
                <div>
                  <strong>{row.full_name}</strong>
                  <div className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                    {row.register_number}
                  </div>
                </div>
              ),
            },
            {
              key: "exam",
              label: "Examination",
              render: (row) => (
                <div>
                  <span>{row.exam_name}</span>
                  {row.mode && (
                    <div style={{ marginTop: "3px" }}>
                      <Badge tone={row.mode === "ONLINE" ? "accent" : "neutral"}>
                        {row.mode}
                      </Badge>
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: "registered_at",
              label: "Enrolled At",
              render: (row) => (
                <span className="mono" style={{ fontSize: "12px" }}>
                  {formatDateTime(row.registered_at)}
                </span>
              ),
            },
            {
              key: "actions",
              label: "Action",
              render: (row) => (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => setDeleteTarget(row)}
                  title="Remove registration"
                >
                  <Trash size={14} />
                </button>
              ),
            },
          ]}
        />
      </div>

      <Modal
        open={singleOpen}
        title="Register Student for Examination"
        onClose={() => setSingleOpen(false)}
      >
        {formError && <Alert tone="danger">{formError}</Alert>}
        <form onSubmit={handleCreateSingle} style={{ display: "grid", gap: "14px" }}>
          <div className="form-field">
            <label htmlFor="reg-exam">Examination *</label>
            <select
              id="reg-exam"
              className="select"
              value={examId}
              onChange={(e) => setExamId(e.target.value)}
              required
            >
              <option value="">Choose an examination</option>
              {exams.map((ex) => (
                <option key={getExamId(ex)} value={getExamId(ex)}>
                  {getExamName(ex)} ({ex.mode})
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="reg-student">Student *</label>
            <select
              id="reg-student"
              className="select"
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              required
            >
              <option value="">Choose a student</option>
              {students.map((st) => (
                <option key={st.student_id} value={st.student_id}>
                  {st.register_number} — {st.full_name}
                </option>
              ))}
            </select>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "6px" }}>
            <button type="button" className="btn btn-secondary" onClick={() => setSingleOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Registering..." : "Register"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={bulkOpen}
        title="Bulk Enroll Students"
        onClose={() => setBulkOpen(false)}
        maxWidth={600}
      >
        {formError && <Alert tone="danger">{formError}</Alert>}
        <form onSubmit={handleCreateBulk} style={{ display: "grid", gap: "14px" }}>
          <div className="form-field">
            <label htmlFor="bulk-exam">Target Examination *</label>
            <select
              id="bulk-exam"
              className="select"
              value={examId}
              onChange={(e) => setExamId(e.target.value)}
              required
            >
              <option value="">Choose an examination</option>
              {exams.map((ex) => (
                <option key={getExamId(ex)} value={getExamId(ex)}>
                  {getExamName(ex)} ({ex.mode})
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong style={{ fontSize: "13px" }}>
              Select Students ({selectedStudentIds.length} selected)
            </strong>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={selectUnregisteredForExam}
              >
                Select All Unregistered
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedStudentIds([])}
              >
                Clear
              </button>
            </div>
          </div>

          <div
            style={{
              maxHeight: "260px",
              overflowY: "auto",
              border: "1px solid var(--border-hairline)",
              borderRadius: "var(--radius-md)",
              padding: "8px",
              display: "grid",
              gap: "6px",
            }}
          >
            {students.map((st) => {
              const checked = selectedStudentIds.includes(Number(st.student_id));
              return (
                <label
                  key={st.student_id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    padding: "8px 10px",
                    borderRadius: "6px",
                    background: checked ? "var(--accent-tint)" : "transparent",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleStudentSelection(Number(st.student_id))}
                  />
                  <span className="mono" style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
                    {st.register_number}
                  </span>
                  <span style={{ fontWeight: 500 }}>{st.full_name}</span>
                </label>
              );
            })}
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
            <button type="button" className="btn btn-secondary" onClick={() => setBulkOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Enrolling..." : `Enroll ${selectedStudentIds.length} Student(s)`}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Remove Registration"
        message={`Remove ${deleteTarget?.full_name} from "${deleteTarget?.exam_name}"? Registrations with recorded attendance or exam attempts cannot be removed.`}
        confirmLabel="Remove Registration"
        danger
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
