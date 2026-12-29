import { useState, useEffect } from "react";
import { changePassword, getMyProfile } from "../../api";
import { InlineAlert, SkeletonRows } from "../../components/common";
import { PasswordField } from "../../components/PasswordField";

export function StudentProfilePage() {
  const [profile, setProfile] = useState(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");

  function handleRetry() {
    setLoadingProfile(true);
    setProfileError("");
    getMyProfile()
      .then((data) => setProfile(data))
      .catch((error) =>
        setProfileError(error.message || "Unable to load your profile.")
      )
      .finally(() => setLoadingProfile(false));
  }

  useEffect(() => {
    let cancelled = false;
    getMyProfile()
      .then((data) => {
        if (!cancelled) setProfile(data);
      })
      .catch((error) => {
        if (!cancelled)
          setProfileError(error.message || "Unable to load your profile.");
      })
      .finally(() => {
        if (!cancelled) setLoadingProfile(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handlePasswordSubmit(event) {
    event.preventDefault();
    setPasswordError("");
    setPasswordMessage("");

    if (newPassword.length < 8) {
      setPasswordError("Your new password must be at least 8 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("The new password and confirmation do not match.");
      return;
    }
    if (currentPassword === newPassword) {
      setPasswordError("Choose a password different from your current password.");
      return;
    }

    setSavingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordMessage("Password updated successfully.");
    } catch (error) {
      setPasswordError(error.message || "Unable to update your password.");
    } finally {
      setSavingPassword(false);
    }
  }

  if (loadingProfile) {
    return (
      <div className="ledger-sheet">
        <SkeletonRows rows={4} label="Loading profile" />
      </div>
    );
  }

  if (profileError) {
    return (
      <div className="ledger-sheet">
        <div className="sheet-body">
          <InlineAlert
            tone="error"
            action={
              <button
                type="button"
                className="secondary-button small-button"
                onClick={handleRetry}
              >
                Retry
              </button>
            }
          >
            {profileError}
          </InlineAlert>
        </div>
      </div>
    );
  }

  const student = profile?.student || {};
  const details = [
    ["Full name", student.full_name],
    ["Username", profile?.username],
    ["Student ID", student.student_id],
    ["Register number", student.register_number],
    ["Email address", student.email],
    ["Account role", profile?.role === "STUDENT" ? "Student" : profile?.role],
  ];

  return (
    <section>
      <div className="ledger-sheet" style={{ marginBottom: 16 }}>
        <div className="sheet-header">
          <h3>My profile</h3>
          <span className="sheet-meta">Read-only student record</span>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <caption className="sr-only">Student profile details</caption>
            <tbody>
              {details.map(([label, value]) => (
                <tr key={label}>
                  <th scope="row" className="profile-label">
                    {label}
                  </th>
                  <td>
                    {value === null || value === undefined || value === ""
                      ? "Not provided"
                      : value}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Password and security</h3>
          <span className="sheet-meta">Minimum 8 characters</span>
        </div>
        <div className="sheet-body">
          <form onSubmit={handlePasswordSubmit} style={{ maxWidth: 420 }}>
            <div className="form-group">
              <label htmlFor="profile-current-password">Current password</label>
              <PasswordField
                id="profile-current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Your current password"
                autoComplete="current-password"
              />
            </div>
            <div className="form-group">
              <label htmlFor="profile-new-password">New password</label>
              <PasswordField
                id="profile-new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
              />
            </div>
            <div className="form-group">
              <label htmlFor="profile-confirm-password">Confirm new password</label>
              <PasswordField
                id="profile-confirm-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat new password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
              />
            </div>

            {passwordError && <InlineAlert tone="error">{passwordError}</InlineAlert>}
            {passwordMessage && <InlineAlert tone="success">{passwordMessage}</InlineAlert>}

            <div className="button-row">
              <button type="submit" className="primary-button" disabled={savingPassword}>
                {savingPassword ? "Updating..." : "Update password"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}
