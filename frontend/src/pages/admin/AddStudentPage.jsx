import { useState } from "react";
import { createStudent } from "../../api";
import { CredentialSheet, InlineAlert } from "../../components/common";
import { Icon } from "../../components/icons";

export function AddStudentPage({ onStudentCreated }) {
  const [registerNumber, setRegisterNumber] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [createdStudent, setCreatedStudent] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setCreatedStudent(null);

    const cleanRegisterNumber = registerNumber.trim();
    const cleanFullName = fullName.trim();
    const cleanEmail = email.trim();

    if (!cleanRegisterNumber || !cleanFullName) {
      setError("Register number and full name are required.");
      return;
    }

    setSaving(true);
    try {
      const result = await createStudent({
        register_number: cleanRegisterNumber,
        full_name: cleanFullName,
        email: cleanEmail || null,
      });
      setCreatedStudent(result);
      setRegisterNumber("");
      setFullName("");
      setEmail("");
      await onStudentCreated?.();
    } catch (requestError) {
      console.error("Create student error:", requestError);
      setError(requestError.message || "Unable to create the student account.");
    } finally {
      setSaving(false);
    }
  }

  const student = createdStudent?.student;
  const credentials = createdStudent?.login_credentials;

  return (
    <section>
      <div className="sheet-toolbar">
        <div>
          <h3>Add student</h3>
          <p>
            Create a student profile and linked login. Student accounts can only
            be created by an administrator.
          </p>
        </div>
      </div>

      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Student details</h3>
          <span className="sheet-meta">NEW RECORD</span>
        </div>
        <div className="sheet-body">
          <form onSubmit={handleSubmit}>
            <div className="field-row">
              <div className="form-group">
                <label htmlFor="new-student-register-number">Register number</label>
                <input
                  id="new-student-register-number"
                  type="text"
                  value={registerNumber}
                  onChange={(event) => setRegisterNumber(event.target.value)}
                  placeholder="e.g. 2024CS014"
                  required
                  maxLength={30}
                  autoComplete="off"
                />
              </div>
              <div className="form-group">
                <label htmlFor="new-student-full-name">Full name</label>
                <input
                  id="new-student-full-name"
                  type="text"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  placeholder="Student's full name"
                  required
                  maxLength={100}
                  autoComplete="name"
                />
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="new-student-email">Email (optional)</label>
              <input
                id="new-student-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="student@college.edu"
                maxLength={150}
                autoComplete="email"
              />
            </div>
            {error && <InlineAlert tone="error">{error}</InlineAlert>}
            <button type="submit" className="primary-button" disabled={saving}>
              <Icon name="plus" size={15} />
              {saving ? "Creating account..." : "Create student account"}
            </button>
          </form>
        </div>
      </div>

      {createdStudent && (
        <div className="ledger-sheet" role="status">
          <div className="sheet-header">
            <h3>Student created</h3>
            <StatusCreatedBadge />
          </div>
          <div className="sheet-body">
            <InlineAlert tone="success">
              {createdStudent.message ||
                "The student profile and login account were created."}
            </InlineAlert>
            {student && (
              <p className="cell-subline">
                <strong>ID {student.student_id}</strong> ·{" "}
                {student.register_number} · {student.full_name} ·{" "}
                {student.email || "No email provided"}
              </p>
            )}
            {credentials && (
              <>
                <p>
                  <strong>Username:</strong> {credentials.username}
                </p>
                <CredentialSheet
                  label="Temporary password"
                  value={credentials.temporary_password}
                />
                <InlineAlert tone="warning">
                  Share these credentials securely with the student. This
                  temporary password is shown here only after account creation
                  and must be changed on first login.
                </InlineAlert>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function StatusCreatedBadge() {
  return (
    <span className="status-badge status-badge--success">
      <Icon name="check" size={12} weight="bold" />
      Created
    </span>
  );
}
