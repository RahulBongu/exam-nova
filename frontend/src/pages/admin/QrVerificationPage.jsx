import { useCallback, useEffect, useRef, useState } from "react";
import { Html5Qrcode, Html5QrcodeScanner } from "html5-qrcode";
import { Camera, CheckCircle, Key, UploadSimple } from "@phosphor-icons/react";
import { verifyQrToken } from "../../api";
import { Alert, Badge } from "../../components/ui/UiKit";
import { formatDateTime } from "../../utils/format";

export default function QrVerificationPage({ onAttendanceVerified }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [manualToken, setManualToken] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [imageScanning, setImageScanning] = useState(false);

  const scanLockRef = useRef(false);
  const onVerifiedRef = useRef(onAttendanceVerified);

  useEffect(() => {
    onVerifiedRef.current = onAttendanceVerified;
  }, [onAttendanceVerified]);

  const verifyToken = useCallback(async (token) => {
    const clean = token?.trim();
    if (!clean || scanLockRef.current) return;

    scanLockRef.current = true;
    setVerifying(true);
    setError("");
    setResult(null);

    try {
      const res = await verifyQrToken(clean);
      setResult(res);
      await onVerifiedRef.current?.();
    } catch (err) {
      setError(err.message || "Invalid or expired QR token.");
    } finally {
      setVerifying(false);
      scanLockRef.current = false;
    }
  }, []);

  useEffect(() => {
    const scanner = new Html5QrcodeScanner(
      "examnova-qr-reader",
      {
        fps: 10,
        qrbox: { width: 240, height: 240 },
        rememberLastUsedCamera: true,
      },
      false
    );

    scanner.render(
      async (decodedText) => {
        await verifyToken(decodedText);
      },
      () => {}
    );

    return () => {
      scanner.clear().catch(() => {});
    };
  }, [verifyToken]);

  async function handleImageUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    setError("");
    setResult(null);
    setImageScanning(true);

    let reader;
    try {
      reader = new Html5Qrcode("examnova-image-qr-reader");
      const decoded = await reader.scanFile(file, true);
      await verifyToken(decoded);
    } catch {
      setError("Could not detect a valid QR code in that image file.");
    } finally {
      if (reader) {
        try {
          await reader.clear();
        } catch {
          // Ignore cleanup failure when scanner is already disposed
        }
      }
      setImageScanning(false);
      event.target.value = "";
    }
  }

  async function handleManualSubmit(event) {
    event.preventDefault();
    if (!manualToken.trim()) return;
    await verifyToken(manualToken);
    setManualToken("");
  }

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>QR Gate Verification</h1>
          <p>Scan candidate QR passes via webcam, image upload, or token entry to record check-in.</p>
        </div>
      </div>

      <div className="split-grid">
        <div className="surface-card">
          <div className="surface-header">
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Camera size={18} color="var(--accent-primary)" />
              <h2>Camera Scanner</h2>
            </div>
          </div>

          <div id="examnova-qr-reader" style={{ width: "100%", maxWidth: "460px", margin: "0 auto" }} />

          <div
            style={{
              marginTop: "20px",
              paddingTop: "18px",
              borderTop: "1px solid var(--border-hairline)",
              display: "grid",
              gap: "16px",
            }}
          >
            <div className="form-field">
              <label htmlFor="qr-file-input">
                <UploadSimple size={15} style={{ verticalAlign: "text-bottom", marginRight: "6px" }} />
                Scan QR Image File
              </label>
              <input
                id="qr-file-input"
                type="file"
                accept="image/*"
                className="input"
                onChange={handleImageUpload}
                disabled={imageScanning || verifying}
              />
              <div id="examnova-image-qr-reader" style={{ display: "none" }} />
            </div>

            <form onSubmit={handleManualSubmit} style={{ display: "flex", gap: "10px", alignItems: "end", flexWrap: "wrap" }}>
              <div className="form-field" style={{ flex: 1, minWidth: "220px" }}>
                <label htmlFor="qr-manual-token">
                  <Key size={15} style={{ verticalAlign: "text-bottom", marginRight: "6px" }} />
                  Manual Token Verification
                </label>
                <input
                  id="qr-manual-token"
                  type="password"
                  className="input mono"
                  value={manualToken}
                  onChange={(e) => setManualToken(e.target.value)}
                  placeholder="Paste QR token..."
                  autoComplete="off"
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={verifying || !manualToken.trim()}
              >
                {verifying ? "Verifying..." : "Verify Token"}
              </button>
            </form>
          </div>
        </div>

        <div className="surface-card">
          <div className="surface-header">
            <div>
              <h2>Verification Result</h2>
              <p>Candidate identity, seat assignment, and check-in confirmation.</p>
            </div>
          </div>

          {error && <Alert tone="danger">{error}</Alert>}

          {!result && !error && (
            <p style={{ color: "var(--ink-muted)", fontSize: "13.5px" }}>
              Waiting for QR scan or manual token verification.
            </p>
          )}

          {result && (
            <div
              style={{
                padding: "18px",
                borderRadius: "var(--radius-md)",
                border: "1px solid var(--success-border)",
                background: "var(--success-bg)",
                display: "grid",
                gap: "12px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "var(--success-text)" }}>
                <CheckCircle size={22} weight="fill" />
                <strong>{result.message}</strong>
              </div>

              <div
                style={{
                  background: "#ffffff",
                  borderRadius: "var(--radius-md)",
                  padding: "14px",
                  border: "1px solid var(--border-hairline)",
                  display: "grid",
                  gap: "8px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ fontSize: "16px" }}>{result.student_name}</strong>
                  <Badge tone="success">{result.attendance_status}</Badge>
                </div>
                <div className="mono" style={{ fontSize: "12.5px", color: "var(--ink-secondary)" }}>
                  Reg No: {result.register_number} · Student #{result.student_id}
                </div>
                <div style={{ fontSize: "13px" }}>
                  <strong>Exam:</strong> {result.exam_name} ({result.subject})
                </div>
                {result.room_name && (
                  <div style={{ fontSize: "13px" }}>
                    <strong>Seat Allocation:</strong>{" "}
                    <span className="mono">
                      {result.room_name} · Seat {result.seat_number}
                    </span>
                  </div>
                )}
                <div className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                  Checked in: {formatDateTime(result.checked_in_at)} ({result.verification_method})
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
