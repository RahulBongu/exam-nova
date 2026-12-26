import { useState } from "react";
import { changePassword } from "../../api";

export function PasswordChangePage({ currentUser, onPasswordChanged, onLogout }) {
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

    if (newPassword.length > 128) {
      setError("Your new password must not exceed 128 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("The new password and confirmation do not match.");
      return;
    }

    if (currentPassword === newPassword) {
      setError("Choose a new password that is different from your current password.");
      return;
    }

    setSaving(true);

    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      await onPasswordChanged();
    } catch (requestError) {
      setError(requestError.message || "Unable to change your password.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="brand-logo">E</div>
        <h1>Set a new password</h1>
        <p className="login-description">
          Your temporary password must be replaced before you can open the
          examination register.
        </p>

        <p className="login-identity">
          Signed in as <strong>{currentUser?.username || "User"}</strong>
          {currentUser?.role ? ` · ${currentUser.role}` : ""}
        </p>

        <form onSubmit={handleSubmit}>
          <div className="login-form-group">
            <label htmlFor="current-password">Temporary password</label>
            <input
              id="current-password"
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </div>

          <div className="login-form-group">
            <label htmlFor="new-password">New password</label>
            <input
              id="new-password"
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
            />
          </div>

          <div className="login-form-group">
            <label htmlFor="confirm-new-password">Confirm new password</label>
            <input
              id="confirm-new-password"
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
            />
          </div>

          {error && (
            <p className="login-error" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            className="login-button"
            disabled={saving}
          >
            {saving ? "Updating..." : "Update password"}
          </button>
        </form>

        <button
          type="button"
          className="login-secondary"
          onClick={onLogout}
          disabled={saving}
        >
          Logout
        </button>

        <p className="login-footer">ExamNova · Examination Office</p>
      </div>
    </div>
  );
}
