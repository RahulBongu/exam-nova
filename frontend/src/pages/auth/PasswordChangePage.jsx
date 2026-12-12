import { useState } from "react";
import { Key, SignOut } from "@phosphor-icons/react";
import { changePassword } from "../../api";
import { Alert, Badge } from "../../components/ui/UiKit";

export default function PasswordChangePage({ currentUser, onPasswordChanged, onLogout }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    if (newPassword.length < 8) {
      setError("Your new password must contain at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    if (currentPassword === newPassword) {
      setError("New password must differ from your temporary password.");
      return;
    }

    setSaving(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      await onPasswordChanged();
    } catch (err) {
      setError(err.message || "Unable to update password.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      style={{
        minHeight: "100dvh",
        display: "grid",
        placeItems: "center",
        padding: "24px",
        background: "var(--bg-canvas)",
      }}
    >
      <div className="auth-card" style={{ maxWidth: "460px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
          <Badge tone="warning">Action Required</Badge>
          <span className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
            {currentUser?.username} · {currentUser?.role}
          </span>
        </div>

        <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, letterSpacing: "-0.02em" }}>
          Update Temporary Password
        </h1>
        <p style={{ margin: "8px 0 20px", fontSize: "13.5px", color: "var(--ink-secondary)" }}>
          For account security, replace your temporary password before entering the ExamNova portal.
        </p>

        {error && <Alert tone="danger">{error}</Alert>}

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: "15px" }}>
          <div className="form-field">
            <label htmlFor="pw-current">Current Temporary Password</label>
            <input
              id="pw-current"
              className="input"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="pw-new">New Password</label>
            <input
              id="pw-new"
              className="input"
              type="password"
              minLength={8}
              maxLength={128}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              required
            />
            <span className="field-hint">Minimum 8 characters.</span>
          </div>

          <div className="form-field">
            <label htmlFor="pw-confirm">Confirm New Password</label>
            <input
              id="pw-confirm"
              className="input"
              type="password"
              minLength={8}
              maxLength={128}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              required
            />
          </div>

          <div style={{ display: "grid", gap: "10px", marginTop: "4px" }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Key size={16} />
              {saving ? "Updating Password..." : "Save & Continue"}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onLogout}
              disabled={saving}
            >
              <SignOut size={16} />
              Sign Out
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
