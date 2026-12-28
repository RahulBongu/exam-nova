import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  createStudent,
  updateStudent,
  deleteStudent,
  resetStudentPassword,
} from "../../api";
import { getStudentName, getRecordId } from "../../lib/utils";
import {
  ConfirmDialog,
  CredentialSheet,
  DataTable,
  Drawer,
  Field,
  InlineAlert,
  useToast,
} from "../../components/ui";
import { Icon } from "../../components/icons";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "registered", label: "Registered" },
  { key: "unassigned", label: "Unassigned seat" },
  { key: "recent", label: "Recently added" },
];

export function StudentsPage({
  students = [],
  registrations = [],
  assignments = [],
  loading = false,
  error = "",
  onStudentsChanged,
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { pushToast } = useToast();

  const [search, setSearch] = useState(() => searchParams.get("q") || "");
  const [filter, setFilter] = useState("all");

  // Add/Edit drawer (merged from former AddStudentPage)
  const [drawerOpen, setDrawerOpen] = useState(() => searchParams.get("add") === "1");
  const [editingStudent, setEditingStudent] = useState(null);
  const [form, setForm] = useState({ register_number: "", full_name: "", email: "" });
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const [newCredentials, setNewCredentials] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [resettingId, setResettingId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState("");

  const regCounts = useMemo(() => {
    const map = new Map();
    registrations.forEach((r) => {
      const id = Number(r.student_id);
      map.set(id, (map.get(id) || 0) + 1);
    });
    return map;
  }, [registrations]);

  const assignedStudentIds = useMemo(() => {
    const set = new Set();
    assignments.forEach((a) => set.add(Number(a.student_id)));
    return set;
  }, [assignments]);

  const visibleStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = students.filter((student) => {
      const sid = Number(getRecordId(student));
      const matchQuery =
        !q ||
        String(getStudentName(student) ?? "").toLowerCase().includes(q) ||
        String(student.register_number ?? "").toLowerCase().includes(q) ||
        String(student.email ?? "").toLowerCase().includes(q) ||
        String(sid).includes(q);
      if (!matchQuery) return false;
      if (filter === "registered") return (regCounts.get(sid) || 0) > 0;
      if (filter === "unassigned") return !assignedStudentIds.has(sid);
      return true;
    });
    if (filter === "recent") {
      return [...list].sort((a, b) => Number(getRecordId(b)) - Number(getRecordId(a))).slice(0, 15);
    }
    return list;
  }, [students, search, filter, regCounts, assignedStudentIds]);

  function openAddDrawer() {
    setEditingStudent(null);
    setForm({ register_number: "", full_name: "", email: "" });
    setFormError("");
    setDrawerOpen(true);
  }

  function openEditDrawer(student) {
    setEditingStudent(student);
    setForm({
      register_number: student.register_number ?? "",
      full_name: student.full_name ?? getStudentName(student) ?? "",
      email: student.email ?? "",
    });
    setFormError("");
    setDrawerOpen(true);
  }

  function closeDrawer() {
    setDrawerOpen(false);
    setEditingStudent(null);
    setFormError("");
    if (searchParams.get("add")) {
      const next = new URLSearchParams(searchParams);
      next.delete("add");
      setSearchParams(next, { replace: true });
    }
  }

  async function handleSaveStudent(event) {
    event.preventDefault();
    setFormError("");
    const payload = {
      register_number: form.register_number.trim(),
      full_name: form.full_name.trim(),
      email: form.email.trim() || null,
    };
    if (!payload.register_number || !payload.full_name) {
      setFormError("Register number and full name are required.");
      return;
    }

    setSaving(true);
    try {
      if (editingStudent) {
        const sid = getRecordId(editingStudent);
        await updateStudent(sid, payload);
        pushToast("Student updated.", "success");
      } else {
        const result = await createStudent(payload);
        const tempPw =
          result?.temporary_password ??
          result?.login_credentials?.temporary_password ??
          result?.credentials?.temporary_password;
        const username =
          result?.username ??
          result?.login_credentials?.username ??
          result?.credentials?.username;
        if (tempPw) {
          setNewCredentials({
            title: "Student added",
            studentId: result?.student?.student_id ?? null,
            studentName: payload.full_name,
            username,
            temporaryPassword: tempPw,
            expiresInDays: result?.expires_in_days ?? 7,
          });
        }
        pushToast("Student added.", "success");
      }
      closeDrawer();
      await onStudentsChanged?.();
    } catch (err) {
      setFormError(err.message || "Unable to save student.");
    } finally {
      setSaving(false);
    }
  }

  async function performReset(student) {
    const sid = getRecordId(student);
    setResetTarget(null);
    setResettingId(sid);
    setActionError("");
    try {
      const result = await resetStudentPassword(sid);
      const tempPw =
        result?.temporary_password ??
        result?.login_credentials?.temporary_password ??
        result?.credentials?.temporary_password;
      const username =
        result?.username ??
        result?.login_credentials?.username ??
        result?.credentials?.username;
      if (!tempPw) throw new Error("Server did not return a temporary password.");
      setNewCredentials({
        title: "Temporary password generated",
        studentName: getStudentName(student) ?? `Student ${sid}`,
        username,
        temporaryPassword: tempPw,
        expiresInDays: result?.expires_in_days ?? 7,
      });
      pushToast("Password reset.", "success");
    } catch (err) {
      setActionError(err.message || "Unable to reset password.");
    } finally {
      setResettingId(null);
    }
  }

  async function performDelete() {
    const sid = getRecordId(deleteTarget);
    setDeleting(true);
    setActionError("");
    try {
      await deleteStudent(sid);
      setDeleteTarget(null);
      pushToast("Student deleted.", "success");
      await onStudentsChanged?.();
    } catch (err) {
      setActionError(err.message || "Unable to delete student.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section>
      <div className="sheet-toolbar">
        <div className="toolbar-group">
          <label className="sr-only" htmlFor="student-search">
            Search students
          </label>
          <input
            id="student-search"
            type="search"
            className="search-input"
            placeholder="Filter by register no. or name"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="chip-row" role="group" aria-label="Filter students">
            {FILTERS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`chip${filter === item.key ? " active" : ""}`}
                aria-pressed={filter === item.key}
                onClick={() => setFilter(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <button type="button" className="primary-button" onClick={openAddDrawer}>
          <Icon name="plus" size={16} />
          Add student
        </button>
      </div>

      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      {actionError && <InlineAlert tone="error">{actionError}</InlineAlert>}

      {newCredentials && (
        <div className="ledger-sheet" style={{ marginBottom: 16 }} role="status">
          <div className="sheet-header">
            <h3>{newCredentials.title}</h3>
            <button
              type="button"
              className="secondary-button small-button"
              onClick={() => setNewCredentials(null)}
            >
              Dismiss
            </button>
          </div>
          <div className="sheet-body">
            <p style={{ marginTop: 0 }}>
              <strong>{newCredentials.studentName}</strong>
              {newCredentials.username ? ` (username: ${newCredentials.username})` : ""}
            </p>
            <CredentialSheet label="Temporary password" value={newCredentials.temporaryPassword} />
            <p className="field-hint">
              Share this securely. It expires in {newCredentials.expiresInDays} days and must be changed on first sign-in.
            </p>
            {newCredentials.studentId && (
              <div className="button-row" style={{ marginTop: 10 }}>
                <Link
                  to={`/face-id/enroll?student=${encodeURIComponent(newCredentials.studentId)}`}
                  className="primary-button small-button"
                  viewTransition
                >
                  <Icon name="camera" size={14} />
                  Enroll Face ID
                </Link>
              </div>
            )}
          </div>
        </div>
      )}

      <DataTable
        caption="Student register"
        loading={loading}
        rows={visibleStudents}
        emptyMessage={
          students.length === 0
            ? "No students yet. Add your first student to generate login credentials."
            : "No students match your current filter."
        }
        emptyAction={
          students.length === 0 ? (
            <button type="button" className="primary-button small-button" onClick={openAddDrawer}>
              Add student
            </button>
          ) : null
        }
        columns={[
          {
            key: "full_name",
            label: "Student",
            render: (s) => {
              const name = getStudentName(s) || "—";
              const initials = name
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((p) => p[0].toUpperCase())
                .join("") || "S";
              return (
                <div className="table-name-cell">
                  <span className="stu-avatar" aria-hidden="true">{initials}</span>
                  <div>
                    <strong>{name}</strong>
                    {s.email && <span className="cell-subline">{s.email}</span>}
                  </div>
                </div>
              );
            },
          },
          {
            key: "register_number",
            label: "Register no.",
            render: (s) => <span>{s.register_number || "—"}</span>,
          },
          {
            key: "exams",
            label: "Registered exams",
            render: (s) => {
              const count = regCounts.get(Number(getRecordId(s))) || 0;
              return `${count} ${count === 1 ? "exam" : "exams"}`;
            },
          },
          {
            key: "actions",
            label: "Actions",
            render: (s) => (
              <div className="cell-actions">
                <button
                  type="button"
                  className="secondary-button small-button"
                  onClick={() => openEditDrawer(s)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="secondary-button small-button"
                  onClick={() => setResetTarget(s)}
                  disabled={resettingId !== null}
                >
                  Reset password
                </button>
                <button
                  type="button"
                  className="danger-button small-button"
                  onClick={() => setDeleteTarget(s)}
                  disabled={deleting}
                >
                  Delete
                </button>
              </div>
            ),
          },
        ]}
      />

      <Drawer
        open={drawerOpen}
        title={editingStudent ? "Edit student" : "Add student"}
        onClose={closeDrawer}
        footer={
          <>
            <button type="button" className="secondary-button" onClick={closeDrawer} disabled={saving}>
              Cancel
            </button>
            <button type="submit" form="student-drawer-form" className="primary-button" disabled={saving}>
              {saving ? "Saving..." : "Save student"}
            </button>
          </>
        }
      >
        <form id="student-drawer-form" onSubmit={handleSaveStudent}>
          {formError && <InlineAlert tone="error">{formError}</InlineAlert>}
          <Field
            id="drawer-register-number"
            label="Register number"
            value={form.register_number}
            onChange={(e) => setForm((p) => ({ ...p, register_number: e.target.value }))}
            placeholder="22CS041"
            maxLength={30}
            required
          />
          <Field
            id="drawer-full-name"
            label="Full name"
            value={form.full_name}
            onChange={(e) => setForm((p) => ({ ...p, full_name: e.target.value }))}
            placeholder="Aanya Rao"
            maxLength={100}
            required
          />
          <Field
            id="drawer-email"
            label="Email"
            type="email"
            value={form.email}
            onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
            placeholder="aanya.rao@college.edu"
            maxLength={150}
          />
        </form>
      </Drawer>

      <ConfirmDialog
        open={Boolean(resetTarget)}
        title="Reset student password?"
        message={`Generate a new temporary password for ${getStudentName(resetTarget)}? Current sessions will be invalidated.`}
        confirmLabel="Reset password"
        tone="primary"
        onConfirm={() => performReset(resetTarget)}
        onCancel={() => setResetTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete student record?"
        message={`Delete ${getStudentName(deleteTarget)} and their account? This cannot be undone.`}
        confirmLabel="Delete student"
        busy={deleting}
        onConfirm={performDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
