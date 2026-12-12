import { useState } from "react";
import {
  Copy,
  Key,
  PencilSimple,
  Plus,
  Trash,
  Users,
} from "@phosphor-icons/react";
import {
  createStudent,
  deleteStudent,
  resetStudentPassword,
  updateStudent,
} from "../../api";
import {
  Alert,
  Badge,
  ConfirmModal,
  DataTable,
  Modal,
  StatCard,
} from "../../components/ui/UiKit";

export default function StudentsPage({ students, onRefresh, onToast }) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState(null);
  const [registerNumber, setRegisterNumber] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const [credentialsModal, setCredentialsModal] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);

  function openCreateModal() {
    setEditingStudent(null);
    setRegisterNumber("");
    setFullName("");
    setEmail("");
    setFormError("");
    setFormOpen(true);
  }

  function openEditModal(student) {
    setEditingStudent(student);
    setRegisterNumber(student.register_number || "");
    setFullName(student.full_name || "");
    setEmail(student.email || "");
    setFormError("");
    setFormOpen(true);
  }

  async function handleSaveStudent(event) {
    event.preventDefault();
    setFormError("");
    setSaving(true);
    try {
      const payload = {
        register_number: registerNumber.trim(),
        full_name: fullName.trim(),
        email: email.trim() || null,
      };

      if (editingStudent) {
        await updateStudent(editingStudent.student_id, payload);
        onToast?.("Student record updated.", "success");
      } else {
        const res = await createStudent(payload);
        setCredentialsModal({
          title: "Student Account Provisioned",
          fullName: res?.student?.full_name,
          ...res?.login_credentials,
        });
        onToast?.("Student created with temporary login credentials.", "success");
      }

      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(err.message || "Unable to save student.");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmResetPassword() {
    if (!resetTarget) return;
    setActionBusy(true);
    try {
      const res = await resetStudentPassword(resetTarget.student_id);
      setResetTarget(null);
      setCredentialsModal({
        title: "Temporary Password Issued",
        fullName: res?.user?.full_name || resetTarget.full_name,
        ...res?.login_credentials,
      });
      onToast?.("Student password reset successfully.", "success");
    } catch (err) {
      onToast?.(err.message || "Unable to reset password.", "error");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setActionBusy(true);
    try {
      await deleteStudent(deleteTarget.student_id);
      setDeleteTarget(null);
      onToast?.("Student deleted.", "success");
      await onRefresh();
    } catch (err) {
      onToast?.(err.message || "Unable to delete student.", "error");
    } finally {
      setActionBusy(false);
    }
  }

  async function copyPassword(text) {
    try {
      await navigator.clipboard.writeText(text);
      onToast?.("Temporary password copied to clipboard.", "success");
    } catch {
      onToast?.("Clipboard unavailable. Copy the password manually.", "error");
    }
  }

  const withEmailCount = students.filter((s) => Boolean(s.email)).length;

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>Student Directory</h1>
          <p>Onboard students, edit records, and issue temporary login credentials.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-primary" onClick={openCreateModal}>
            <Plus size={16} weight="bold" /> Add Student
          </button>
        </div>
      </div>

      <div className="kpi-grid" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
        <StatCard
          title="Total Students"
          value={students.length}
          icon={<Users size={18} weight="duotone" />}
        />
        <StatCard
          title="Verified Email Contacts"
          value={withEmailCount}
          meta={`${students.length - withEmailCount} missing`}
        />
        <StatCard
          title="Pending Password Updates"
          value={students.filter((s) => Number(s.must_change_password) === 1).length}
        />
      </div>

      <div className="surface-card">
        <DataTable
          rows={students}
          rowKey={(row) => row.student_id}
          searchPlaceholder="Search by register number, name, email, or username..."
          searchKeys={["register_number", "full_name", "email", "username"]}
          emptyTitle="No students registered"
          emptyDescription="Add your first student to generate login credentials and enroll them in exams."
          columns={[
            {
              key: "register_number",
              label: "Register No.",
              render: (row) => <strong className="mono">{row.register_number}</strong>,
            },
            {
              key: "full_name",
              label: "Full Name",
              render: (row) => (
                <div>
                  <strong>{row.full_name}</strong>
                  {row.username && (
                    <div className="mono" style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                      @{row.username}
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: "email",
              label: "Email",
              render: (row) => row.email || <span style={{ color: "var(--ink-muted)" }}>—</span>,
            },
            {
              key: "registered_exams",
              label: "Exams",
              render: (row) => (
                <Badge tone="neutral">{row.registered_exams ?? 0} Enrolled</Badge>
              ),
            },
            {
              key: "actions",
              label: "Actions",
              render: (row) => (
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => openEditModal(row)}
                  >
                    <PencilSimple size={14} /> Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setResetTarget(row)}
                  >
                    <Key size={14} /> Reset PW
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
        title={editingStudent ? "Edit Student Record" : "Add New Student"}
        onClose={() => setFormOpen(false)}
      >
        {formError && <Alert tone="danger">{formError}</Alert>}
        <form onSubmit={handleSaveStudent} style={{ display: "grid", gap: "15px" }}>
          <div className="form-field">
            <label htmlFor="st-reg">Register Number *</label>
            <input
              id="st-reg"
              className="input mono"
              value={registerNumber}
              onChange={(e) => setRegisterNumber(e.target.value)}
              placeholder="e.g. 2026CS001"
              maxLength={30}
              required
            />
          </div>
          <div className="form-field">
            <label htmlFor="st-name">Full Name *</label>
            <input
              id="st-name"
              className="input"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Student full name"
              maxLength={100}
              required
            />
          </div>
          <div className="form-field">
            <label htmlFor="st-email">Email Address</label>
            <input
              id="st-email"
              className="input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="student@institution.edu"
              maxLength={150}
            />
            <span className="field-hint">
              Required if the student will use self-service OTP password recovery.
            </span>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "6px" }}>
            <button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Saving..." : editingStudent ? "Save Changes" : "Create Student"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(credentialsModal)}
        title={credentialsModal?.title || "Login Credentials"}
        onClose={() => setCredentialsModal(null)}
      >
        {credentialsModal && (
          <div style={{ display: "grid", gap: "14px" }}>
            <Alert tone="warning">
              Share these temporary credentials privately. The student must set a personal password on first sign-in.
            </Alert>
            <div
              style={{
                padding: "14px",
                background: "var(--bg-subtle)",
                border: "1px solid var(--border-hairline)",
                borderRadius: "var(--radius-md)",
                display: "grid",
                gap: "8px",
              }}
            >
              <div>
                <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>Student</span>
                <div><strong>{credentialsModal.fullName}</strong></div>
              </div>
              <div>
                <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>Username</span>
                <div className="mono"><strong>{credentialsModal.username}</strong></div>
              </div>
              <div>
                <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>Temporary Password</span>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
                  <code className="mono" style={{ fontSize: "15px", fontWeight: 700 }}>
                    {credentialsModal.temporary_password}
                  </code>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => copyPassword(credentialsModal.temporary_password)}
                  >
                    <Copy size={14} /> Copy
                  </button>
                </div>
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setCredentialsModal(null)}
              >
                Done
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(resetTarget)}
        title="Reset Student Password"
        message={`Generate a new temporary password for ${resetTarget?.full_name} (${resetTarget?.register_number})? Their active sessions will be signed out.`}
        confirmLabel="Issue Temporary Password"
        busy={actionBusy}
        onConfirm={handleConfirmResetPassword}
        onCancel={() => setResetTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Student"
        message={`Delete ${deleteTarget?.full_name} (${deleteTarget?.register_number})? Students with existing exam registrations or attempts cannot be deleted.`}
        confirmLabel="Delete Student"
        danger
        busy={actionBusy}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
