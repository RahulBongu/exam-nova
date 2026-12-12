import { useEffect, useState } from "react";
import { Key, User } from "@phosphor-icons/react";
import { changePassword, getMyProfile } from "../../api";
import { Alert, Badge, SkeletonRows } from "../../components/ui/UiKit";

export default function StudentProfilePage({ onToast }) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPw, setSavingPw] = useState(false);
  const [pwError, setPwError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await getMyProfile();
        if (!cancelled) setProfile(res);
      } catch (err) {
        if (!cancelled) setError(err.message || "Unable to load profile.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleChangePassword(event) {
    event.preventDefault();
    setPwError("");
    if (newPassword.length < 8) {
      setPwError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError("Passwords do not match.");
      return;
    }

    setSavingPw(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      onToast?.("Password updated successfully.", "success");
    } catch (err) {
      setPwError(err.message || "Unable to update password.");
    } finally {
      setSavingPw(false);
    }
  }

  const student = profile?.student || {};

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>My Profile</h1>
          <p>Review your student registration details and manage your account security.</p>
        </div>
      </div>

      <div className="split-grid">
        <div className="surface-card">
          <div className="surface-header">
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <User size={20} weight="duotone" color="var(--accent-primary)" />
              <div>
                <h2>Academic Identity</h2>
                <p>Institutional details linked to your ExamNova portal.</p>
              </div>
            </div>
            <Badge tone="accent">{profile?.role || "STUDENT"}</Badge>
          </div>

          {error && <Alert tone="danger">{error}</Alert>}

          {loading ? (
            <SkeletonRows count={5} />
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <tbody>
                  <tr>
                    <th style={{ width: "200px" }}>Full Name</th>
                    <td><strong>{student.full_name || "—"}</strong></td>
                  </tr>
                  <tr>
                    <th>Register Number</th>
                    <td className="mono">{student.register_number || "—"}</td>
                  </tr>
                  <tr>
                    <th>Username</th>
                    <td className="mono">{profile?.username || "—"}</td>
                  </tr>
                  <tr>
                    <th>Student ID</th>
                    <td className="mono">{student.student_id ?? "—"}</td>
                  </tr>
                  <tr>
                    <th>Email Address</th>
                    <td>{student.email || "Not provided"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="surface-card">
          <div className="surface-header">
            <div>
              <h2>Change Password</h2>
              <p>Keep your examination account secure.</p>
            </div>
          </div>

          {pwError && <Alert tone="danger">{pwError}</Alert>}

          <form onSubmit={handleChangePassword} style={{ display: "grid", gap: "14px" }}>
            <div className="form-field">
              <label htmlFor="sp-curr">Current Password</label>
              <input
                id="sp-curr"
                className="input"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="sp-new">New Password</label>
              <input
                id="sp-new"
                className="input"
                type="password"
                minLength={8}
                maxLength={128}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="sp-conf">Confirm New Password</label>
              <input
                id="sp-conf"
                className="input"
                type="password"
                minLength={8}
                maxLength={128}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={savingPw}>
              <Key size={16} />
              {savingPw ? "Updating..." : "Update Password"}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
