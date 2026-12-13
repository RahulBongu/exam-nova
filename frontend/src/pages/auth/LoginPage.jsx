import { useState } from "react";
import {
  ArrowLeft,
  ChartBar,
  CheckCircle,
  GraduationCap,
  Key,
  QrCode,
  ShieldCheck,
  SignIn,
  UserPlus,
} from "@phosphor-icons/react";
import { loginUser, registerUser } from "../../auth";
import {
  confirmPasswordReset,
  requestPasswordResetOtp,
  verifyPasswordResetOtp,
} from "../../api";
import { Alert } from "../../components/ui/UiKit";

export default function LoginPage({ onLoginSuccess }) {
  const [mode, setMode] = useState("login"); // login | signup | request-otp | verify-otp | reset-password

  // Sign In fields
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  // Sign Up (Student Registration) fields
  const [regFullName, setRegFullName] = useState("");
  const [regNumber, setRegNumber] = useState("");
  const [regUsername, setRegUsername] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirmPassword, setRegConfirmPassword] = useState("");

  // Password reset OTP fields
  const [resetEmail, setResetEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  function switchMode(nextMode) {
    setMode(nextMode);
    setError("");
    setInfo("");
  }

  async function handleLogin(event) {
    event.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const user = await loginUser(username.trim(), password);
      onLoginSuccess(user);
    } catch (err) {
      setError(err.message || "Unable to sign in.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSignUp(event) {
    event.preventDefault();
    setError("");
    setInfo("");

    if (regPassword.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const user = await registerUser({
        full_name: regFullName.trim(),
        register_number: regNumber.trim(),
        username: regUsername.trim(),
        email: regEmail.trim() || null,
        password: regPassword,
      });
      onLoginSuccess(user);
    } catch (err) {
      setError(err.message || "Unable to create account.");
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestOtp(event) {
    event.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const res = await requestPasswordResetOtp(resetEmail.trim());
      setInfo(res.message || "OTP sent to your registered email address.");
      setMode("verify-otp");
    } catch (err) {
      setError(err.message || "Unable to send OTP.");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(event) {
    event.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const res = await verifyPasswordResetOtp(resetEmail.trim(), otp.trim());
      setInfo(res.message || "OTP verified. Enter your new password.");
      setMode("reset-password");
    } catch (err) {
      setError(err.message || "Invalid or expired OTP.");
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(event) {
    event.preventDefault();
    setError("");
    setInfo("");

    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const res = await confirmPasswordReset(
        resetEmail.trim(),
        otp.trim(),
        newPassword
      );
      setInfo(res.message || "Password reset successfully. You can now sign in.");
      setOtp("");
      setNewPassword("");
      setConfirmNewPassword("");
      setMode("login");
    } catch (err) {
      setError(err.message || "Unable to reset password.");
    } finally {
      setLoading(false);
    }
  }

  const isAuthTab = mode === "login" || mode === "signup";

  return (
    <div className="auth-shell">
      <aside className="auth-brand-pane">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <div className="rail-logo">
              <GraduationCap size={22} weight="bold" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: "20px", fontWeight: 700, color: "#fff" }}>
                ExamNova
              </h2>
              <p style={{ margin: 0, fontSize: "12px", color: "#94a3b8" }}>
                Institutional Examination Suite
              </p>
            </div>
          </div>

          <h1
            style={{
              marginTop: "48px",
              marginBottom: "14px",
              fontSize: "34px",
              lineHeight: 1.15,
              letterSpacing: "-0.03em",
              color: "#ffffff",
            }}
          >
            Unified Offline & Online Examination Operations
          </h1>
          <p
            style={{
              margin: 0,
              maxWidth: "460px",
              color: "#cbd5e1",
              fontSize: "14.5px",
              lineHeight: 1.65,
            }}
          >
            Coordinate room seating, QR candidate check-ins, timed MCQ assessments,
            result publication, and cohort analytics from a single verified portal.
          </p>
        </div>

        <div className="auth-brand-highlights">
          <div className="auth-highlight-row">
            <QrCode size={20} weight="duotone" color="#60a5fa" style={{ flexShrink: 0, marginTop: "2px" }} />
            <div>
              <strong style={{ display: "block", fontSize: "13.5px", color: "#fff" }}>
                QR Attendance & Room Allocation
              </strong>
              <span style={{ fontSize: "12.5px", color: "#94a3b8" }}>
                Automated capacity-aware seating paired with cryptographic QR gate check-in.
              </span>
            </div>
          </div>

          <div className="auth-highlight-row">
            <ShieldCheck size={20} weight="duotone" color="#60a5fa" style={{ flexShrink: 0, marginTop: "2px" }} />
            <div>
              <strong style={{ display: "block", fontSize: "13.5px", color: "#fff" }}>
                Timed Online Exam Delivery
              </strong>
              <span style={{ fontSize: "12.5px", color: "#94a3b8" }}>
                Server-synced timers, instant answer persistence, and automatic expiry submission.
              </span>
            </div>
          </div>

          <div className="auth-highlight-row">
            <ChartBar size={20} weight="duotone" color="#60a5fa" style={{ flexShrink: 0, marginTop: "2px" }} />
            <div>
              <strong style={{ display: "block", fontSize: "13.5px", color: "#fff" }}>
                Performance & Pass Analytics
              </strong>
              <span style={{ fontSize: "12.5px", color: "#94a3b8" }}>
                Exam-wise breakdowns, pass-threshold controls, and CSV/PDF registrar exports.
              </span>
            </div>
          </div>
        </div>

        <p style={{ margin: 0, fontSize: "12px", color: "#64748b" }}>
          ExamNova Examination Management System
        </p>
      </aside>

      <main className="auth-form-pane">
        <div className="auth-card" style={{ maxWidth: mode === "signup" ? "470px" : "430px" }}>
          {isAuthTab && (
            <div
              role="tablist"
              aria-label="Authentication mode"
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "6px",
                padding: "4px",
                background: "var(--bg-muted)",
                borderRadius: "var(--radius-md)",
                marginBottom: "22px",
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "login"}
                className={`btn btn-sm ${mode === "login" ? "btn-primary" : "btn-ghost"}`}
                onClick={() => switchMode("login")}
              >
                <SignIn size={15} /> Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "signup"}
                className={`btn btn-sm ${mode === "signup" ? "btn-primary" : "btn-ghost"}`}
                onClick={() => switchMode("signup")}
              >
                <UserPlus size={15} /> Sign Up
              </button>
            </div>
          )}

          {mode === "login" && (
            <>
              <div style={{ marginBottom: "20px" }}>
                <h2 style={{ margin: 0, fontSize: "22px", fontWeight: 700, letterSpacing: "-0.02em" }}>
                  Sign in to ExamNova
                </h2>
                <p style={{ margin: "6px 0 0", color: "var(--ink-secondary)", fontSize: "13.5px" }}>
                  Use your administrator or student account credentials.
                </p>
              </div>

              {info && <Alert tone="success">{info}</Alert>}
              {error && <Alert tone="danger">{error}</Alert>}

              <form onSubmit={handleLogin} style={{ display: "grid", gap: "16px" }}>
                <div className="form-field">
                  <label htmlFor="login-username">Username</label>
                  <input
                    id="login-username"
                    className="input"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Enter username"
                    autoComplete="username"
                    required
                  />
                </div>

                <div className="form-field">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <label htmlFor="login-password">Password</label>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: "2px 6px", color: "var(--accent-primary)" }}
                      onClick={() => switchMode("request-otp")}
                    >
                      Forgot password?
                    </button>
                  </div>
                  <input
                    id="login-password"
                    className="input"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    autoComplete="current-password"
                    required
                  />
                </div>

                <button type="submit" className="btn btn-primary" disabled={loading}>
                  {loading ? "Signing in..." : "Sign In"}
                </button>
              </form>

              <p style={{ margin: "18px 0 0", fontSize: "13px", color: "var(--ink-muted)", textAlign: "center" }}>
                New student?{" "}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: "2px 6px", color: "var(--accent-primary)" }}
                  onClick={() => switchMode("signup")}
                >
                  Create a student account
                </button>
              </p>
            </>
          )}

          {mode === "signup" && (
            <>
              <div style={{ marginBottom: "18px" }}>
                <h2 style={{ margin: 0, fontSize: "22px", fontWeight: 700, letterSpacing: "-0.02em" }}>
                  Create Student Account
                </h2>
                <p style={{ margin: "6px 0 0", color: "var(--ink-secondary)", fontSize: "13.5px" }}>
                  Register to access your examinations, seating allocations, and results.
                </p>
              </div>

              {error && <Alert tone="danger">{error}</Alert>}

              <form onSubmit={handleSignUp} style={{ display: "grid", gap: "13px" }}>
                <div className="two-col-grid" style={{ gap: "12px" }}>
                  <div className="form-field">
                    <label htmlFor="reg-fullname">Full Name *</label>
                    <input
                      id="reg-fullname"
                      className="input"
                      type="text"
                      value={regFullName}
                      onChange={(e) => setRegFullName(e.target.value)}
                      placeholder="Aarav Sharma"
                      maxLength={100}
                      required
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="reg-number">Register No. *</label>
                    <input
                      id="reg-number"
                      className="input mono"
                      type="text"
                      value={regNumber}
                      onChange={(e) => setRegNumber(e.target.value)}
                      placeholder="2026CS001"
                      maxLength={30}
                      required
                    />
                  </div>
                </div>

                <div className="two-col-grid" style={{ gap: "12px" }}>
                  <div className="form-field">
                    <label htmlFor="reg-username">Username *</label>
                    <input
                      id="reg-username"
                      className="input"
                      type="text"
                      minLength={3}
                      maxLength={100}
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value)}
                      placeholder="aarav_sharma"
                      autoComplete="username"
                      required
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="reg-email">Email</label>
                    <input
                      id="reg-email"
                      className="input"
                      type="email"
                      maxLength={150}
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="name@institution.edu"
                    />
                  </div>
                </div>

                <div className="two-col-grid" style={{ gap: "12px" }}>
                  <div className="form-field">
                    <label htmlFor="reg-password">Password *</label>
                    <input
                      id="reg-password"
                      className="input"
                      type="password"
                      minLength={8}
                      maxLength={128}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Min 8 characters"
                      autoComplete="new-password"
                      required
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="reg-confirm">Confirm Password *</label>
                    <input
                      id="reg-confirm"
                      className="input"
                      type="password"
                      minLength={8}
                      maxLength={128}
                      value={regConfirmPassword}
                      onChange={(e) => setRegConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      autoComplete="new-password"
                      required
                    />
                  </div>
                </div>

                <button type="submit" className="btn btn-primary" disabled={loading} style={{ marginTop: "4px" }}>
                  <UserPlus size={16} />
                  {loading ? "Creating Account..." : "Create Account & Sign In"}
                </button>
              </form>

              <p style={{ margin: "16px 0 0", fontSize: "13px", color: "var(--ink-muted)", textAlign: "center" }}>
                Already have an account?{" "}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: "2px 6px", color: "var(--accent-primary)" }}
                  onClick={() => switchMode("login")}
                >
                  Sign in here
                </button>
              </p>
            </>
          )}

          {mode === "request-otp" && (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ marginBottom: "14px", paddingLeft: 0 }}
                onClick={() => switchMode("login")}
              >
                <ArrowLeft size={16} /> Back to Sign In
              </button>
              <h2 style={{ margin: 0, fontSize: "20px", fontWeight: 700 }}>
                Reset your password
              </h2>
              <p style={{ margin: "6px 0 18px", color: "var(--ink-secondary)", fontSize: "13.5px" }}>
                Enter your registered email address to receive a 6-digit verification OTP.
              </p>

              {error && <Alert tone="danger">{error}</Alert>}

              <form onSubmit={handleRequestOtp} style={{ display: "grid", gap: "16px" }}>
                <div className="form-field">
                  <label htmlFor="reset-email">Registered Email</label>
                  <input
                    id="reset-email"
                    className="input"
                    type="email"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="name@institution.edu"
                    required
                  />
                </div>
                <button type="submit" className="btn btn-primary" disabled={loading}>
                  {loading ? "Sending OTP..." : "Send Verification OTP"}
                </button>
              </form>
            </>
          )}

          {mode === "verify-otp" && (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ marginBottom: "14px", paddingLeft: 0 }}
                onClick={() => switchMode("request-otp")}
              >
                <ArrowLeft size={16} /> Change email
              </button>
              <h2 style={{ margin: 0, fontSize: "20px", fontWeight: 700 }}>
                Verify OTP code
              </h2>
              <p style={{ margin: "6px 0 18px", color: "var(--ink-secondary)", fontSize: "13.5px" }}>
                Enter the 6-digit code sent to <strong className="mono">{resetEmail}</strong>.
              </p>

              {info && <Alert tone="info">{info}</Alert>}
              {error && <Alert tone="danger">{error}</Alert>}

              <form onSubmit={handleVerifyOtp} style={{ display: "grid", gap: "16px" }}>
                <div className="form-field">
                  <label htmlFor="otp-code">6-Digit OTP</label>
                  <input
                    id="otp-code"
                    className="input mono"
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                    placeholder="000000"
                    required
                  />
                </div>
                <button type="submit" className="btn btn-primary" disabled={loading || otp.length !== 6}>
                  {loading ? "Verifying..." : "Verify OTP"}
                </button>
              </form>
            </>
          )}

          {mode === "reset-password" && (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px", color: "var(--success-text)" }}>
                <CheckCircle size={18} weight="fill" />
                <span style={{ fontSize: "13px", fontWeight: 600 }}>OTP Verified</span>
              </div>
              <h2 style={{ margin: 0, fontSize: "20px", fontWeight: 700 }}>
                Set new password
              </h2>
              <p style={{ margin: "6px 0 18px", color: "var(--ink-secondary)", fontSize: "13.5px" }}>
                Choose a strong password (minimum 8 characters).
              </p>

              {error && <Alert tone="danger">{error}</Alert>}

              <form onSubmit={handleResetPassword} style={{ display: "grid", gap: "16px" }}>
                <div className="form-field">
                  <label htmlFor="reset-new-pw">New Password</label>
                  <input
                    id="reset-new-pw"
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
                  <label htmlFor="reset-confirm-pw">Confirm New Password</label>
                  <input
                    id="reset-confirm-pw"
                    className="input"
                    type="password"
                    minLength={8}
                    maxLength={128}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    required
                  />
                </div>
                <button type="submit" className="btn btn-primary" disabled={loading}>
                  <Key size={16} />
                  {loading ? "Saving..." : "Update Password"}
                </button>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
