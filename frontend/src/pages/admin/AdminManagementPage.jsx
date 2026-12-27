import { useState, useEffect } from "react";
import { getAdmins, createAdmin, resetAdminPassword } from "../../api";
import { getList } from "../../lib/utils";
import {
  ConfirmDialog,
  CredentialSheet,
  DataTable,
  InlineAlert,
  SkeletonRows,
  StatusBadge,
} from "../../components/common";
import { Icon } from "../../components/icons";

export function AdminManagementPage() {
  const [admins, setAdmins] = useState([]);
  const [loadingAdmins, setLoadingAdmins] = useState(true);
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [resettingAdminId, setResettingAdminId] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [issuedCredentials, setIssuedCredentials] = useState(null);

  function applyAdmins(response) {
    setAdmins(getList(response, ["admins", "data", "results", "users"]));
  }

  function loadAdmins() {
    setLoadingAdmins(true);
    setError("");
    getAdmins()
      .then(applyAdmins)
      .catch((requestError) => {
        console.error("Load administrators error:", requestError);
        setError(requestError.message || "Unable to load administrators.");
      })
      .finally(() => setLoadingAdmins(false));
  }

  useEffect(() => {
    let cancelled = false;
    getAdmins()
      .then((response) => {
        if (!cancelled) applyAdmins(response);
      })
      .catch((requestError) => {
        if (cancelled) return;
        console.error("Load administrators error:", requestError);
        setError(requestError.message || "Unable to load administrators.");
      })
      .finally(() => {
        if (!cancelled) setLoadingAdmins(false);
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
      setIssuedCredentials(
        result?.login_credentials ?? result?.credentials ?? null
      );
      setMessage(result?.message || "Administrator created successfully.");
      setFullName("");
      setEmail("");
      loadAdmins();
    } catch (requestError) {
      console.error("Create administrator error:", requestError);
      setError(requestError.message || "Unable to create administrator.");
    } finally {
      setSavingAdmin(false);
    }
  }

  async function performReset() {
    const adminId = resetTarget?.admin_id ?? resetTarget?.user_id ?? resetTarget?.id;
    if (!Number.isInteger(Number(adminId)) || Number(adminId) <= 0) {
      setError("This administrator record does not contain a valid ID.");
      setResetTarget(null);
      return;
    }
    setError("");
    setMessage("");
    setIssuedCredentials(null);
    setResettingAdminId(Number(adminId));
    try {
      const result = await resetAdminPassword(Number(adminId));
      setIssuedCredentials(
        result?.login_credentials ?? result?.credentials ?? null
      );
      setMessage(
        result?.message || "Administrator password reset successfully."
      );
      setResetTarget(null);
    } catch (requestError) {
      console.error("Reset administrator password error:", requestError);
      setError(
        requestError.message || "Unable to reset administrator password."
      );
    } finally {
      setResettingAdminId(null);
    }
  }

  return (
    <section>
      <div className="sheet-toolbar">
        <div>
          <h3>Admin management</h3>
          <p>
            Privilege-sensitive operations. Only Super admin accounts can access
            this register.
          </p>
        </div>
        <button
          type="button"
          className="secondary-button small-button"
          onClick={loadAdmins}
          disabled={loadingAdmins}
        >
          <Icon name="arrowRight" size={14} />
          Refresh
        </button>
      </div>

      {message && <InlineAlert tone="success">{message}</InlineAlert>}
      {error && (
        <InlineAlert
          tone="error"
          action={
            <button
              type="button"
              className="secondary-button small-button"
              onClick={loadAdmins}
            >
              Retry
            </button>
          }
        >
          {error}
        </InlineAlert>
      )}

      {issuedCredentials && (
        <div className="ledger-sheet" role="status">
          <div className="sheet-header">
            <h3>Temporary login credentials</h3>
            <span className="sheet-meta">Shown once</span>
          </div>
          <div className="sheet-body">
            <p>
              <strong>Username:</strong>{" "}
              {issuedCredentials.username || "—"}
            </p>
            {issuedCredentials.temporary_password ? (
              <CredentialSheet
                label="Temporary password"
                value={issuedCredentials.temporary_password}
              />
            ) : (
              <InlineAlert tone="warning">
                The server did not return a temporary password.
              </InlineAlert>
            )}
            <InlineAlert tone="warning">
              Keep these credentials private and share them securely. Do not
              expose them in screenshots. The administrator must change the
              password on first login.
            </InlineAlert>
          </div>
        </div>
      )}

      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Create administrator</h3>
          <span className="sheet-meta">New account</span>
        </div>
        <div className="sheet-body">
          <form onSubmit={handleCreateAdmin}>
            <div className="field-row">
              <div className="form-group">
                <label htmlFor="admin-full-name">Full name</label>
                <input
                  id="admin-full-name"
                  type="text"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  placeholder="Administrator full name"
                  autoComplete="name"
                  maxLength={100}
                  required
                />
              </div>
              <div className="form-group">
                <label htmlFor="admin-email">Email</label>
                <input
                  id="admin-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="admin@college.edu"
                  autoComplete="email"
                  maxLength={150}
                  required
                />
              </div>
            </div>
            <button
              type="submit"
              className="primary-button"
              disabled={savingAdmin}
            >
              <Icon name="plus" size={15} />
              {savingAdmin ? "Creating..." : "Create administrator"}
            </button>
          </form>
        </div>
      </div>

      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Administrators</h3>
          <span className="sheet-meta">{admins.length} accounts</span>
        </div>
        {loadingAdmins ? (
          <SkeletonRows rows={3} label="Loading administrators" />
        ) : (
          <DataTable
            caption="Administrator accounts"
            rows={admins}
            emptyMessage="No administrator records were returned."
            columns={[
              {
                key: "admin_id",
                label: "ID",
                render: (admin) =>
                  admin.admin_id ?? admin.user_id ?? admin.id ?? "—",
              },
              {
                key: "full_name",
                label: "Full name",
                render: (admin) => admin.full_name ?? admin.name ?? "—",
              },
              { key: "username", label: "Username" },
              { key: "email", label: "Email" },
              {
                key: "role",
                label: "Role",
                render: (admin) => {
                  const raw = String(admin.role ?? "ADMIN").toUpperCase();
                  const label = raw === "SUPER_ADMIN" ? "Super admin" : raw === "ADMIN" ? "Admin" : raw;
                  return <StatusBadge tone="success">{label}</StatusBadge>;
                },
              },
              {
                key: "actions",
                label: "Action",
                render: (admin) => {
                  const adminId =
                    admin.admin_id ?? admin.user_id ?? admin.id;
                  return (
                    <div className="table-actions">
                      <button
                        type="button"
                        className="secondary-button small-button"
                        onClick={() => setResetTarget(admin)}
                        disabled={resettingAdminId !== null}
                      >
                        <Icon name="key" size={13} />
                        {resettingAdminId === Number(adminId)
                          ? "Resetting..."
                          : "Reset password"}
                      </button>
                    </div>
                  );
                },
              },
            ]}
          />
        )}
      </div>

      <ConfirmDialog
        open={Boolean(resetTarget)}
        title="Reset administrator password?"
        message={`Reset the password for administrator ID ${
          resetTarget?.admin_id ?? resetTarget?.user_id ?? resetTarget?.id
        }? A new temporary password will be generated and their current sessions invalidated.`}
        confirmLabel="Reset password"
        tone="primary"
        onConfirm={performReset}
        onCancel={() => setResetTarget(null)}
      />
    </section>
  );
}
