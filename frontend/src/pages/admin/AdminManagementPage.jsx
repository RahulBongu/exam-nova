import { useState, useEffect } from "react";
import { getAdmins, createAdmin, resetAdminPassword } from "../../api";
import { getList } from "../../lib/utils";

export function AdminManagementPage() {
  const [admins, setAdmins] = useState([]);
  const [loadingAdmins, setLoadingAdmins] = useState(true);
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [resettingAdminId, setResettingAdminId] = useState(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [issuedCredentials, setIssuedCredentials] = useState(null);
  const [copyStatus, setCopyStatus] = useState("");

  async function fetchAdminList() {
    const response = await getAdmins();
    return getList(response, ["admins", "data", "results", "users"]);
  }

  async function loadAdmins() {
    setLoadingAdmins(true);
    setError("");

    try {
      setAdmins(await fetchAdminList());
    } catch (requestError) {
      console.error("Load administrators error:", requestError);
      setError(requestError.message || "Unable to load administrators.");
    } finally {
      setLoadingAdmins(false);
    }
  }

  useEffect(() => {
    let cancelled = false;

    fetchAdminList()
      .then((list) => {
        if (!cancelled) {
          setAdmins(list);
        }
      })
      .catch((requestError) => {
        if (cancelled) return;
        console.error("Load administrators error:", requestError);
        setError(requestError.message || "Unable to load administrators.");
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingAdmins(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreateAdmin(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    setIssuedCredentials(null);
    setCopyStatus("");

    const cleanName = fullName.trim();
    const cleanEmail = email.trim();

    if (!cleanName || !cleanEmail) {
      setError("Full name and email are required.");
      return;
    }

    setSavingAdmin(true);
    try {
      const result = await createAdmin({
        full_name: cleanName,
        email: cleanEmail,
      });

      const credentials = result?.login_credentials ?? result?.credentials ?? null;
      setIssuedCredentials(credentials);
      setCopyStatus("");
      setMessage(result?.message || "Administrator created successfully.");
      setFullName("");
      setEmail("");
      await loadAdmins();
    } catch (requestError) {
      console.error("Create administrator error:", requestError);
      setError(requestError.message || "Unable to create administrator.");
    } finally {
      setSavingAdmin(false);
    }
  }

  async function handleCopyTemporaryPassword() {
    const temporaryPassword = issuedCredentials?.temporary_password;
    if (!temporaryPassword) return;

    try {
      await navigator.clipboard.writeText(temporaryPassword);
      setCopyStatus("Temporary password copied.");
    } catch (copyError) {
      console.error("Copy temporary password error:", copyError);
      setCopyStatus("Copy failed. Please select and copy the password manually.");
    }
  }

  async function handleResetPassword(admin) {
    const adminId = admin?.admin_id ?? admin?.user_id ?? admin?.id;
    if (!Number.isInteger(Number(adminId)) || Number(adminId) <= 0) {
      setError("This administrator record does not contain a valid ID.");
      return;
    }

    const confirmed = window.confirm(
      `Reset the password for administrator ID ${adminId}? A new temporary password will be generated.`
    );
    if (!confirmed) return;

    setError("");
    setMessage("");
    setIssuedCredentials(null);
    setCopyStatus("");
    setResettingAdminId(Number(adminId));

    try {
      const result = await resetAdminPassword(Number(adminId));
      const credentials = result?.login_credentials ?? result?.credentials ?? null;
      setIssuedCredentials(credentials);
      setCopyStatus("");
      setMessage(result?.message || "Administrator password reset successfully.");
    } catch (requestError) {
      console.error("Reset administrator password error:", requestError);
      setError(requestError.message || "Unable to reset administrator password.");
    } finally {
      setResettingAdminId(null);
    }
  }

  return (
    <section>
      <div className="table-container">
        <h2>Admin Management</h2>
        <p>View administrators, create administrator accounts, and reset passwords.</p>
      </div>

      <div className="card" style={{ marginTop: "20px" }}>
        <h3>Create Administrator</h3>
        <form onSubmit={handleCreateAdmin}>
          <div className="form-group">
            <label htmlFor="admin-full-name">Full Name *</label>
            <input
              id="admin-full-name"
              type="text"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Enter administrator full name"
              autoComplete="name"
              maxLength={100}
              required
            />
          </div>
          <div className="form-group">
            <label htmlFor="admin-email">Email *</label>
            <input
              id="admin-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Enter administrator email address"
              autoComplete="email"
              maxLength={150}
              required
            />
          </div>
          <button type="submit" className="primary-button" disabled={savingAdmin}>
            {savingAdmin ? "Creating Administrator..." : "Create Administrator"}
          </button>
        </form>
      </div>

      {message && (
        <div className="card" role="status" style={{ marginTop: "20px" }}>
          <p>{message}</p>
          {issuedCredentials && (
            <div style={{ marginTop: "12px" }}>
              <h4>Temporary Login Credentials</h4>
              <p><strong>Username:</strong> {issuedCredentials.username || "—"}</p>
              <p><strong>Temporary Password:</strong> {issuedCredentials.temporary_password || "Not returned by the server"}</p>
              {issuedCredentials.temporary_password && (
                <button
                  type="button"
                  className="primary-button"
                  onClick={handleCopyTemporaryPassword}
                  style={{ marginTop: "10px" }}
                >
                  Copy Temporary Password
                </button>
              )}
              {copyStatus && (
                <p role="status" style={{ marginTop: "8px" }}>
                  {copyStatus}
                </p>
              )}
              <p style={{ color: "var(--warning-text)", marginTop: "10px" }}>
                Keep these credentials private and share them securely with the administrator. Do not expose them in screenshots.
              </p>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="card" role="alert" style={{ marginTop: "20px", color: "var(--danger-text)" }}>
          {error}
        </div>
      )}

      <div className="table-container" style={{ marginTop: "20px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <div>
            <h3>Administrators</h3>
            <p>Administrator accounts registered in ExamNova.</p>
          </div>
          <button type="button" className="primary-button" onClick={loadAdmins} disabled={loadingAdmins}>
            {loadingAdmins ? "Refreshing..." : "Refresh List"}
          </button>
        </div>

        {loadingAdmins ? (
          <p>Loading administrators...</p>
        ) : admins.length === 0 ? (
          <p>No administrator records were returned.</p>
        ) : (
          <div style={{ overflowX: "auto", marginTop: "14px" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Admin ID</th>
                  <th>Full Name</th>
                  <th>Username</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {admins.map((admin, index) => {
                  const adminId = admin.admin_id ?? admin.user_id ?? admin.id;
                  return (
                    <tr key={adminId ?? index}>
                      <td>{adminId ?? "—"}</td>
                      <td>{admin.full_name ?? admin.name ?? "—"}</td>
                      <td>{admin.username ?? "—"}</td>
                      <td>{admin.email ?? "—"}</td>
                      <td>{admin.role ?? "ADMIN"}</td>
                      <td>
                        <button
                          type="button"
                          className="primary-button"
                          onClick={() => handleResetPassword(admin)}
                          disabled={resettingAdminId !== null}
                        >
                          {resettingAdminId === Number(adminId) ? "Resetting..." : "Reset Password"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
