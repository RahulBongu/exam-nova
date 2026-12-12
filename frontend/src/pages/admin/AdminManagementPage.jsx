import { useEffect, useState } from "react";
import { Copy, Key, Plus, ShieldCheck } from "@phosphor-icons/react";
import { createAdmin, getAdmins, resetAdminPassword } from "../../api";
import {
  Alert,
  Badge,
  ConfirmModal,
  DataTable,
  Modal,
  SkeletonRows,
} from "../../components/ui/UiKit";
import { formatDate, getList } from "../../utils/format";

export default function AdminManagementPage({ onToast }) {
  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [createOpen, setCreateOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const [resetTarget, setResetTarget] = useState(null);
  const [resetting, setResetting] = useState(false);
  const [credentialsModal, setCredentialsModal] = useState(null);

  async function loadAdmins() {
    setLoading(true);
    setError("");
    try {
      const res = await getAdmins();
      setAdmins(getList(res, ["admins", "data", "users"]));
    } catch (err) {
      setError(err.message || "Unable to load administrator accounts.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    getAdmins()
      .then((res) => {
        if (!cancelled) setAdmins(getList(res, ["admins", "data", "users"]));
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Unable to load administrator accounts.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreateAdmin(event) {
    event.preventDefault();
    setFormError("");
    setSaving(true);
    try {
      const res = await createAdmin({
        full_name: fullName.trim(),
        email: email.trim() || null,
      });
      setCreateOpen(false);
      setFullName("");
      setEmail("");
      setCredentialsModal({
        title: "Administrator Account Created",
        fullName: res?.admin?.full_name,
        ...res?.login_credentials,
      });
      onToast?.("Administrator created.", "success");
      await loadAdmins();
    } catch (err) {
      setFormError(err.message || "Unable to create administrator.");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmReset() {
    if (!resetTarget) return;
    setResetting(true);
    try {
      const res = await resetAdminPassword(resetTarget.user_id);
      setResetTarget(null);
      setCredentialsModal({
        title: "Temporary Password Issued",
        fullName: res?.user?.full_name || resetTarget.full_name,
        ...res?.login_credentials,
      });
      onToast?.("Administrator password reset.", "success");
    } catch (err) {
      onToast?.(err.message || "Unable to reset password.", "error");
    } finally {
      setResetting(false);
    }
  }

  async function copyPassword(text) {
    try {
      await navigator.clipboard.writeText(text);
      onToast?.("Temporary password copied.", "success");
    } catch {
      onToast?.("Unable to access clipboard.", "error");
    }
  }

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>Admin Access Control</h1>
          <p>Provision examination administrators and manage temporary credential resets.</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setFormError("");
              setCreateOpen(true);
            }}
          >
            <Plus size={16} weight="bold" /> Add Administrator
          </button>
        </div>
      </div>

      {error && <Alert tone="danger">{error}</Alert>}

      <div className="surface-card">
        {loading ? (
          <SkeletonRows count={4} />
        ) : (
          <DataTable
            rows={admins}
            rowKey={(row) => row.user_id}
            searchPlaceholder="Search administrators..."
            searchKeys={["full_name", "username", "email", "role"]}
            columns={[
              {
                key: "user_id",
                label: "ID",
                render: (row) => <span className="mono">#{row.user_id}</span>,
              },
              {
                key: "full_name",
                label: "Administrator",
                render: (row) => (
                  <div>
                    <strong>{row.full_name || row.username}</strong>
                    <div className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                      @{row.username}
                    </div>
                  </div>
                ),
              },
              {
                key: "email",
                label: "Email",
                render: (row) => row.email || "—",
              },
              {
                key: "role",
                label: "Role",
                render: (row) => (
                  <Badge tone={row.role === "SUPER_ADMIN" ? "accent" : "neutral"}>
                    <ShieldCheck size={12} weight="bold" /> {row.role}
                  </Badge>
                ),
              },
              {
                key: "created_at",
                label: "Created",
                render: (row) => <span className="mono">{formatDate(row.created_at)}</span>,
              },
              {
                key: "actions",
                label: "Action",
                render: (row) =>
                  row.role === "SUPER_ADMIN" ? (
                    <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>Protected</span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setResetTarget(row)}
                    >
                      <Key size={14} /> Reset PW
                    </button>
                  ),
              },
            ]}
          />
        )}
      </div>

      <Modal
        open={createOpen}
        title="Provision Administrator Account"
        onClose={() => setCreateOpen(false)}
      >
        {formError && <Alert tone="danger">{formError}</Alert>}
        <form onSubmit={handleCreateAdmin} style={{ display: "grid", gap: "14px" }}>
          <div className="form-field">
            <label htmlFor="adm-name">Full Name *</label>
            <input
              id="adm-name"
              className="input"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Dr. Priya Nair"
              required
            />
          </div>
          <div className="form-field">
            <label htmlFor="adm-email">Email Address</label>
            <input
              id="adm-email"
              className="input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="priya.nair@institution.edu"
            />
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "6px" }}>
            <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Creating..." : "Create Administrator"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(credentialsModal)}
        title={credentialsModal?.title || "Administrator Credentials"}
        onClose={() => setCredentialsModal(null)}
      >
        {credentialsModal && (
          <div style={{ display: "grid", gap: "14px" }}>
            <Alert tone="warning">
              Share these temporary credentials securely. They expire in {credentialsModal.expires_in_days || 7} days.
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
                <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>Username</span>
                <div className="mono"><strong>{credentialsModal.username}</strong></div>
              </div>
              <div>
                <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>Temporary Password</span>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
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
              <button type="button" className="btn btn-primary" onClick={() => setCredentialsModal(null)}>
                Done
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(resetTarget)}
        title="Reset Administrator Password"
        message={`Issue a new temporary password for ${resetTarget?.full_name || resetTarget?.username}? Their active sessions will be invalidated.`}
        confirmLabel="Reset Password"
        busy={resetting}
        onConfirm={handleConfirmReset}
        onCancel={() => setResetTarget(null)}
      />
    </section>
  );
}
