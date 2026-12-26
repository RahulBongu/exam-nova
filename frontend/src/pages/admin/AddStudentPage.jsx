import { useState } from "react";
import { createStudent } from "../../api";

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

      if (onStudentCreated) {
        await onStudentCreated();
      }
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
      <div className="page-heading">
        <div>
          <h2>Add Student</h2>
          <p>
            Create a student profile and a linked ExamNova student login.
            Student accounts can only be created by an administrator.
          </p>
        </div>
      </div>

      <div className="card">
        <h3>Student Details</h3>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="new-student-register-number">
              Register Number *
            </label>
            <input
              id="new-student-register-number"
              type="text"
              value={registerNumber}
              onChange={(event) => setRegisterNumber(event.target.value)}
              placeholder="Enter student register number"
              required
              maxLength={30}
              autoComplete="off"
            />
          </div>

          <div className="form-group">
            <label htmlFor="new-student-full-name">Full Name *</label>
            <input
              id="new-student-full-name"
              type="text"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Enter student's full name"
              required
              maxLength={100}
              autoComplete="name"
            />
          </div>

          <div className="form-group">
            <label htmlFor="new-student-email">Email (Optional)</label>
            <input
              id="new-student-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Enter student's email address"
              maxLength={150}
              autoComplete="email"
            />
          </div>

          {error && (
            <p className="error-message" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            className="primary-button"
            disabled={saving}
          >
            {saving ? "Creating Student..." : "Create Student Account"}
          </button>
        </form>
      </div>

      {createdStudent && (
        <div className="card" style={{ marginTop: "20px" }}>
          <h3>Student Created Successfully</h3>
          <p role="status">
            {createdStudent.message || "The student profile and login account were created."}
          </p>

          {student && (
            <div style={{ marginTop: "12px" }}>
              <p><strong>Student ID:</strong> {student.student_id}</p>
              <p><strong>Register Number:</strong> {student.register_number}</p>
              <p><strong>Full Name:</strong> {student.full_name}</p>
              <p><strong>Email:</strong> {student.email || "Not provided"}</p>
            </div>
          )}

          {credentials && (
            <div
              style={{
                marginTop: "16px",
                padding: "14px",
                border: "1px solid var(--rule-strong)",
                borderRadius: "8px",
              }}
            >
              <h4>Student Login Credentials</h4>
              <p>
                <strong>Username:</strong> {credentials.username}
              </p>
              <p>
                <strong>Temporary Password:</strong>{" "}
                {credentials.temporary_password}
              </p>
              <p style={{ color: "var(--warning-text)", marginTop: "10px" }}>
                Share these credentials securely with the student. This
                temporary password is shown here only after account creation.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
