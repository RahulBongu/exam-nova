import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { loginUser } from "./auth";
import { ExamNovaLogo } from "./components/ExamNovaLogo";
import { Icon } from "./components/icons";
import { PasswordField } from "./components/PasswordField";
import {
  healthCheck,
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

// 6 x 8 Living Hall motif echoing real exam seating on the daylight frosted surface.
const MOTIF_LIVE = new Set([3, 9, 20, 26, 30, 39, 45]);
const MOTIF_OCCUPIED = new Set([0, 2, 5, 6, 11, 13, 16, 18, 19, 22, 24, 28, 33, 35, 37, 41, 43, 46]);

const PORTAL_COPY = {
  admin: {
    badge: "Examination office",
    heading: "Administrator sign-in",
    subtitle: "Manage halls, student registers, QR check-ins, and result publication.",
    usernamePlaceholder: "Administrator username",
    switchLabel: "Student sign-in",
    switchTo: "/student/login",
    switchPrefix: "Signing in as a student?",
    footerLabel: "Administrator portal",
  },
  student: {
    badge: "Student portal",
    heading: "Student sign-in",
    subtitle: "Open your registered exams, published results, attendance, and exam history.",
    usernamePlaceholder: "Student username",
    switchLabel: "Administrator sign-in",
    switchTo: "/admin/login",
    switchPrefix: "Examination staff?",
    footerLabel: "Student portal",
  },
};

export default function Login({ portal = null, onLoginSuccess }) {
  const isChooser = portal !== "admin" && portal !== "student";
  const portalMeta = isChooser ? null : PORTAL_COPY[portal];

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

  const stepHeadingRef = useRef(null);
  const prevStepRef = useRef(step);

  // Warm the backend immediately when sign-in opens.
  useEffect(() => {
    healthCheck();
  }, []);

  // Move focus only on explicit step changes, never on initial mount.
  useEffect(() => {
    if (prevStepRef.current === step) return;
    prevStepRef.current = step;
    stepHeadingRef.current?.focus({ preventScroll: true });
  }, [step]);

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
      const user = await loginUser(username, password, portal);
      onLoginSuccess(user);
    } catch (err) {
      setError(err.message || "Unable to sign in.");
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
        result?.message || "A 6-digit verification code has been sent. Valid for 5 minutes."
      );
      setStep(STEPS.FORGOT_OTP);
    } catch (err) {
      setError(err.message || "Unable to send verification code.");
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
      const result = await resetPassword(email.trim(), otp.trim(), newPassword);
      setUsername("");
      setPassword("");
      setOtp("");
      setNewPassword("");
      setConfirmPassword("");
      setStep(STEPS.LOGIN);
      setNotice(result?.message || "Password reset. Sign in with your new password.");
    } catch (err) {
      setError(err.message || "Unable to reset your password.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <aside className="login-hall-panel">
        <Link to="/login" className="login-brand" aria-label="ExamNova sign-in options">
          <ExamNovaLogo size={38} />
          <span className="login-brand-name">ExamNova</span>
        </Link>

        <div className="login-hero-block">
          <h2 className="login-headline">Every seat accounted for.</h2>
          <div className="login-seat-motif" aria-hidden="true">
            {Array.from({ length: 48 }).map((_, index) => {
              const cls = MOTIF_LIVE.has(index)
                ? "motif-seat motif-seat--live"
                : MOTIF_OCCUPIED.has(index)
                  ? "motif-seat motif-seat--occupied"
                  : "motif-seat";
              return <span key={index} className={cls} />;
            })}
          </div>
        </div>

        <div className="login-hall-foot">
          <span>{portalMeta ? portalMeta.footerLabel : "Examination office"}</span>
          <a href="/landing.html">Explore showcase</a>
        </div>
      </aside>

      <main className={`login-form-panel${isChooser ? " login-form-panel--chooser" : ""}`}>
        <div className="login-form-inner">
          {isChooser ? (
            <>
              <h1>Sign in</h1>
              <p className="login-subtitle">
                Choose the portal matching your college account.
              </p>

              <div className="login-portal-list">
                <Link to="/admin/login" className="login-portal-card login-portal-card--primary">
                  <span className="login-portal-icon" aria-hidden="true">
                    <Icon name="admin" size={20} />
                  </span>
                  <span className="login-portal-text">
                    <strong>Administrator sign-in</strong>
                    <small>Halls, QR attendance, exams, and results</small>
                  </span>
                  <Icon name="arrowRight" size={18} />
                </Link>

                <Link to="/student/login" className="login-portal-card login-portal-card--student">
                  <span className="login-portal-icon" aria-hidden="true">
                    <Icon name="students" size={20} />
                  </span>
                  <span className="login-portal-text">
                    <strong>Student sign-in</strong>
                    <small>My exams, marks, attendance, and history</small>
                  </span>
                  <Icon name="arrowRight" size={18} />
                </Link>
              </div>

              <p className="login-switch">
                Accounts are provisioned by your college examination office.
              </p>
            </>
          ) : step === STEPS.LOGIN ? (
            <>
              <span className="login-portal-tag">{portalMeta.badge}</span>
              <h1 ref={stepHeadingRef} tabIndex={-1}>{portalMeta.heading}</h1>
              <p className="login-subtitle">{portalMeta.subtitle}</p>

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
                    placeholder={portalMeta.usernamePlaceholder}
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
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
                  className={`login-button${portal === "student" ? " login-button--student" : ""}`}
                  disabled={loading}
                >
                  {loading ? "Signing in..." : `Sign in as ${portal === "student" ? "student" : "administrator"}`}
                </button>
              </form>

              <p className="login-switch">
                <button
                  type="button"
                  className="login-link-button"
                  onClick={() => goToStep(STEPS.FORGOT_EMAIL)}
                >
                  Reset password by email
                </button>
              </p>

              <p className="login-switch login-switch--divider">
                {portalMeta.switchPrefix}{" "}
                <Link to={portalMeta.switchTo} className="login-link-button">
                  {portalMeta.switchLabel}
                </Link>
              </p>
            </>
          ) : step === STEPS.FORGOT_EMAIL ? (
            <>
              <h1 ref={stepHeadingRef} tabIndex={-1}>Reset password</h1>
              <p className="login-subtitle">
                Enter your registered email to receive a 6-digit verification code.
              </p>

              <form onSubmit={handleRequestOtp}>
                <div className="login-form-group">
                  <label htmlFor="reset-email">Email address</label>
                  <input
                    id="reset-email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@college.edu"
                    autoComplete="email"
                    required
                  />
                </div>

                {error && <p className="login-error" role="alert">{error}</p>}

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
          ) : step === STEPS.FORGOT_OTP ? (
            <>
              <h1 ref={stepHeadingRef} tabIndex={-1}>Check your email</h1>
              <p className="login-subtitle">
                Enter the 6-digit code sent to <strong>{email.trim()}</strong>.
              </p>
              {notice && <p className="login-notice" role="status">{notice}</p>}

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
                    onChange={(event) => setOtp(event.target.value.replace(/[^\d]/g, ""))}
                    placeholder="123456"
                    autoComplete="one-time-code"
                    required
                  />
                </div>

                {error && <p className="login-error" role="alert">{error}</p>}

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
          ) : (
            <>
              <h1 ref={stepHeadingRef} tabIndex={-1}>New password</h1>
              <p className="login-subtitle">
                Choose a new password for <strong>{email.trim()}</strong>.
              </p>
              {notice && <p className="login-notice" role="status">{notice}</p>}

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
                  <label htmlFor="confirm-password">Confirm new password</label>
                  <PasswordField
                    id="confirm-password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder="Repeat password"
                    autoComplete="new-password"
                  />
                </div>

                {error && <p className="login-error" role="alert">{error}</p>}

                <button type="submit" className="login-button" disabled={loading}>
                  {loading ? "Saving..." : "Set new password"}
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
            ExamNova <a href="/landing.html">Showcase</a>
          </p>
        </div>

        {isChooser && (
          <div className="login-signature-etch" aria-hidden="true">
            <svg viewBox="0 -8 360 89" fill="none" stroke="#0f1315">
              <text
                x="6"
                y="50"
                fill="#0f1315"
                stroke="none"
                fontFamily="'Great Vibes R', cursive"
                fontSize="68"
              >
                R
              </text>
              <path
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2.6"
                d="M79 38 C72 34, 64 41, 66 48 C68 54, 78 51, 82 42 C82 47, 83 51, 88 49 C93 47, 98 30, 102 15 C99 28, 96 42, 96 49 C100 41, 106 34, 110 38 C113 42, 111 49, 116 49 C121 49, 125 41, 127 36 C126 44, 128 50, 134 49 C139 48, 143 41, 145 36 C144 44, 147 50, 152 48 C158 45, 165 25, 168 12 C164 29, 160 46, 165 50 C170 53, 178 46, 183 39 M196 53 C202 35, 206 16, 211 9 C225 5, 237 11, 233 21 C229 29, 215 30, 207 30 C223 29, 238 35, 234 45 C230 53, 211 55, 198 52 M251 39 C247 35, 239 38, 238 45 C237 51, 244 53, 249 48 C252 45, 253 41, 251 39 C255 41, 260 41, 264 38 C263 42, 262 46, 262 49 C264 43, 269 37, 272 38 C274 39, 273 46, 273 49 C278 49, 282 44, 286 40 C289 36, 295 36, 299 39 C295 36, 287 37, 285 44 C283 50, 291 52, 297 46 C298 44, 299 41, 299 39 C298 48, 296 57, 292 63 C289 67, 283 67, 283 61 C283 55, 292 50, 301 48 C304 46, 306 41, 307 38 C306 44, 306 50, 311 50 C315 50, 319 43, 321 38 C320 44, 321 50, 326 49 C328 48, 331 46, 333 43"
              />
              <path
                fill="none"
                strokeLinecap="round"
                strokeWidth="1.85"
                opacity="0.70"
                d="M8 74 L331 62"
              />
              <circle cx="341" cy="61" r="2.5" fill="#0f1315" stroke="none" />
              <circle cx="351" cy="60" r="1.9" fill="#0f1315" stroke="none" />
            </svg>
            <span>31/12/26</span>
          </div>
        )}
      </main>
    </div>
  );
}
