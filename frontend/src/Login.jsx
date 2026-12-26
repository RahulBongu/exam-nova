import { useState } from "react";
import { Eye, EyeSlash } from "@phosphor-icons/react";
import { loginUser } from "./auth";
import {
  requestPasswordOtp,
  verifyPasswordOtp,
  resetPassword,
} from "./api";
import "./Login.css";

const STEPS = {
  LOGIN: "login",
  FORGOT_EMAIL: "forgot-email",
  FORGOT_OTP: "forgot-otp",
  FORGOT_RESET: "forgot-reset",
};

const REGISTER_SECTIONS = [
  "Student register",
  "Examinations",
  "Seating plan",
  "Hall tickets",
  "Attendance",
  "Results",
];

function PasswordField({ id, value, onChange, placeholder, autoComplete }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="login-password-wrap">
      <input
        id={id}
        type={visible ? "text" : "password"}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        autoComplete={autoComplete}
        required
      />
      <button
        type="button"
        className="login-reveal"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? "Hide password" : "Show password"}
      >
        {visible ? <EyeSlash size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}

export default function Login({ onLoginSuccess }) {
  const [step, setStep] = useState(STEPS.LOGIN);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);

  function goToStep(nextStep) {
    setStep(nextStep);
    setError("");
    setNotice("");
  }

  async function handleLogin(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    setLoading(true);

    try {
      const user = await loginUser(username, password);
      onLoginSuccess(user);
    } catch (err) {
      setError(err.message || "Unable to log in.");
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestOtp(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    setLoading(true);

    try {
      const result = await requestPasswordOtp(email.trim());
      setNotice(
        result?.message ||
          "A 6-digit verification code has been sent to your email. It is valid for 5 minutes."
      );
      setStep(STEPS.FORGOT_OTP);
    } catch (err) {
      setError(err.message || "Unable to send the verification code.");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(event) {
    event.preventDefault();
    setError("");
    setNotice("");

    if (!/^\d{6}$/.test(otp.trim())) {
      setError("Enter the 6-digit code sent to your email.");
      return;
    }

    setLoading(true);

    try {
      const result = await verifyPasswordOtp(email.trim(), otp.trim());
      setNotice(result?.message || "Code verified. Choose a new password.");
      setStep(STEPS.FORGOT_RESET);
    } catch (err) {
      setError(err.message || "The verification code is invalid or expired.");
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(event) {
    event.preventDefault();
    setError("");
    setNotice("");

    if (newPassword.length < 8) {
      setError("Your new password must be at least 8 characters long.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("The new passwords do not match.");
      return;
    }

    setLoading(true);

    try {
      const result = await resetPassword(
        email.trim(),
        otp.trim(),
        newPassword
      );

      setUsername("");
      setPassword("");
      setOtp("");
      setNewPassword("");
      setConfirmPassword("");
      setStep(STEPS.LOGIN);
      setNotice(
        result?.message ||
          "Your password has been reset. Sign in with your new password."
      );
    } catch (err) {
      setError(err.message || "Unable to reset your password.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-shell">
        <aside className="login-brand-panel">
          <div className="login-brand-mark">
            <span className="brand-logo">E</span>
            <span className="login-brand-name">ExamNova</span>
          </div>

          <div className="login-brand-body">
            <h2 className="login-brand-heading">
              Every examination,<br />in its proper place.
            </h2>
            <p className="login-brand-text">
              One register for offline halls and online papers, from seating
              to published results.
            </p>

            <div className="login-register" aria-hidden="true">
              <div className="login-register-head">
                <span>Section</span>
                <span>No.</span>
              </div>
              {REGISTER_SECTIONS.map((section, index) => (
                <div className="login-register-row" key={section}>
                  <span>{section}</span>
                  <span>{String(index + 1).padStart(2, "0")}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="login-brand-foot">
            <span>Examination Office Register</span>
            <a href="/landing.html">3D showcase →</a>
          </div>
        </aside>

        <main className="login-form-panel">
          {step === STEPS.LOGIN && (
            <>
              <h1>Sign in</h1>
              <p className="login-subtitle">
                Enter your credentials to open the examination register.
              </p>

              {notice && (
                <p className="login-notice" role="status">
                  {notice}
                </p>
              )}

              <form onSubmit={handleLogin}>
                <div className="login-form-group">
                  <label htmlFor="username">Username</label>
                  <input
                    id="username"
                    type="text"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder="Your username"
                    autoComplete="username"
                    required
                  />
                </div>

                <div className="login-form-group">
                  <label htmlFor="password">Password</label>
                  <PasswordField
                    id="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Your password"
                    autoComplete="current-password"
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
                  disabled={loading}
                >
                  {loading ? "Signing in..." : "Sign in"}
                </button>
              </form>

              <p className="login-switch">
                Forgot your password?{" "}
                <button
                  type="button"
                  className="login-link-button"
                  onClick={() => goToStep(STEPS.FORGOT_EMAIL)}
                >
                  Reset it by email
                </button>
              </p>
            </>
          )}

          {step === STEPS.FORGOT_EMAIL && (
            <>
              <h1>Reset password</h1>
              <p className="login-subtitle">
                Enter the email linked to your account. We will send a 6-digit
                verification code.
              </p>

              <form onSubmit={handleRequestOtp}>
                <div className="login-form-group">
                  <label htmlFor="reset-email">Email address</label>
                  <input
                    id="reset-email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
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
                  disabled={loading || !email.trim()}
                >
                  {loading ? "Sending code..." : "Send verification code"}
                </button>
              </form>

              <p className="login-switch">
                <button
                  type="button"
                  className="login-link-button"
                  onClick={() => goToStep(STEPS.LOGIN)}
                >
                  Back to sign in
                </button>
              </p>
            </>
          )}

          {step === STEPS.FORGOT_OTP && (
            <>
              <h1>Check your email</h1>
              <p className="login-subtitle">
                We sent a 6-digit code to <strong>{email.trim()}</strong>. It is
                valid for 5 minutes.
              </p>

              {notice && (
                <p className="login-notice" role="status">
                  {notice}
                </p>
              )}

              <form onSubmit={handleVerifyOtp}>
                <div className="login-form-group">
                  <label htmlFor="reset-otp">Verification code</label>
                  <input
                    id="reset-otp"
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    value={otp}
                    onChange={(event) =>
                      setOtp(event.target.value.replace(/[^\d]/g, ""))
                    }
                    placeholder="123456"
                    autoComplete="one-time-code"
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
                  disabled={loading || otp.length !== 6}
                >
                  {loading ? "Verifying..." : "Verify code"}
                </button>
              </form>

              <p className="login-switch">
                <button
                  type="button"
                  className="login-link-button"
                  onClick={() => goToStep(STEPS.FORGOT_EMAIL)}
                >
                  Use a different email
                </button>
              </p>
            </>
          )}

          {step === STEPS.FORGOT_RESET && (
            <>
              <h1>Choose a new password</h1>
              <p className="login-subtitle">
                Your code is verified. Set a new password for{" "}
                <strong>{email.trim()}</strong>.
              </p>

              {notice && (
                <p className="login-notice" role="status">
                  {notice}
                </p>
              )}

              <form onSubmit={handleResetPassword}>
                <div className="login-form-group">
                  <label htmlFor="new-password">New password</label>
                  <PasswordField
                    id="new-password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                  />
                </div>

                <div className="login-form-group">
                  <label htmlFor="confirm-password">
                    Confirm new password
                  </label>
                  <PasswordField
                    id="confirm-password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder="Repeat your new password"
                    autoComplete="new-password"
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
                  disabled={loading}
                >
                  {loading ? "Resetting password..." : "Set new password"}
                </button>
              </form>

              <p className="login-switch">
                <button
                  type="button"
                  className="login-link-button"
                  onClick={() => goToStep(STEPS.LOGIN)}
                >
                  Back to sign in
                </button>
              </p>
            </>
          )}

          <p className="login-footer">
            ExamNova · Examination Office ·{" "}
            <a href="/landing.html">3D showcase</a>
          </p>
        </main>
      </div>
    </div>
  );
}
