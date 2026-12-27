import { useEffect, useRef, useState } from "react";
import { Html5QrcodeScanner, Html5Qrcode } from "html5-qrcode";
import { verifyQrToken } from "../../api";
import { getStudentName, getExamName, getRecordId, getExamId } from "../../lib/utils";
import { Field, InlineAlert } from "../../components/ui";
import { Icon } from "../../components/icons";

export function QrVerificationPage({ students = [], exams = [] }) {
  const [verificationResult, setVerificationResult] = useState(null);
  const [verificationError, setVerificationError] = useState("");
  const [cameraError, setCameraError] = useState("");
  const [cameraActive, setCameraActive] = useState(false);
  const [manualToken, setManualToken] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [imageScanning, setImageScanning] = useState(false);

  const scannerRef = useRef(null);
  const scanInProgressRef = useRef(false);

  async function verifyToken(token) {
    const cleanToken = token?.trim();
    if (!cleanToken) {
      setVerificationError("QR token is empty.");
      return;
    }
    if (scanInProgressRef.current) return;

    scanInProgressRef.current = true;
    setVerifying(true);
    setVerificationError("");
    setVerificationResult(null);

    try {
      setVerificationResult(await verifyQrToken(cleanToken));
    } catch (error) {
      setVerificationError(error.message || "Invalid or already scanned QR code.");
    } finally {
      setVerifying(false);
      scanInProgressRef.current = false;
    }
  }

  async function startCamera() {
    setCameraError("");
    const scanner = new Html5QrcodeScanner(
      "examnova-qr-reader",
      { fps: 10, qrbox: { width: 240, height: 240 }, rememberLastUsedCamera: true },
      false
    );
    scannerRef.current = scanner;
    setCameraActive(true);
    try {
      await scanner.render(
        async (decodedText) => {
          await verifyToken(decodedText);
        },
        () => {}
      );
    } catch {
      setCameraError(
        "Camera could not start. Check permissions or use image upload or manual token entry."
      );
      setCameraActive(false);
    }
  }

  async function stopCamera() {
    if (!scannerRef.current) return;
    try {
      await scannerRef.current.clear();
    } catch {
      // ignore cleanup error
    }
    scannerRef.current = null;
    setCameraActive(false);
  }

  useEffect(
    () => () => {
      scannerRef.current?.clear?.().catch(() => {});
    },
    []
  );

  async function handleImageFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setVerificationError("");
    setVerificationResult(null);
    if (!file.type.startsWith("image/")) {
      setVerificationError("Choose a valid image file.");
      event.target.value = "";
      return;
    }

    let imageScanner;
    setImageScanning(true);
    try {
      imageScanner = new Html5Qrcode("examnova-image-qr-reader");
      const decodedText = await imageScanner.scanFile(file, true);
      await verifyToken(decodedText);
    } catch (error) {
      setVerificationError(
        error?.message?.includes("No MultiFormat Readers")
          ? "No QR code was detected in that image."
          : "Unable to read a QR code from this image."
      );
    } finally {
      if (imageScanner) {
        try {
          await imageScanner.clear();
        } catch {
          // ignore
        }
      }
      setImageScanning(false);
      event.target.value = "";
    }
  }

  async function handleManualVerification(event) {
    event.preventDefault();
    if (!manualToken.trim()) {
      setVerificationError("Enter a QR token.");
      return;
    }
    await verifyToken(manualToken);
    setManualToken("");
  }

  const result = verificationResult;
  const student = result?.student_id
    ? students.find((item) => Number(getRecordId(item)) === Number(result.student_id))
    : null;
  const exam = result?.exam_id
    ? exams.find((item) => Number(getExamId(item)) === Number(result.exam_id))
    : null;

  return (
    <section className="qr-scanner-shell">
      <div>
        <div className="qr-viewfinder" aria-label="QR camera scanner">
          <div id="examnova-qr-reader" />
          {!cameraActive && (
            <>
              <Icon name="scan" size={40} />
              <p style={{ margin: 0, color: "#c7d3cc", textAlign: "center", maxWidth: "34ch" }}>
                Align the candidate hall ticket QR code inside the frame.
              </p>
            </>
          )}
          <div className="button-row">
            {!cameraActive ? (
              <button type="button" className="primary-button" onClick={startCamera}>
                Start camera
              </button>
            ) : (
              <button type="button" className="danger-button" onClick={stopCamera}>
                Stop camera
              </button>
            )}
          </div>
        </div>
        {cameraError && <InlineAlert tone="error">{cameraError}</InlineAlert>}

        <div className="ledger-sheet" style={{ marginTop: 16 }}>
          <div className="sheet-header">
            <h3>Fallback verification</h3>
          </div>
          <div className="sheet-body">
            <Field id="qr-image-file" label="Upload QR code image">
              <input
                id="qr-image-file"
                type="file"
                accept="image/*"
                onChange={handleImageFile}
                disabled={imageScanning || verifying}
              />
            </Field>
            <div id="examnova-image-qr-reader" className="sr-only" />

            <form onSubmit={handleManualVerification} style={{ marginTop: 12 }}>
              <Field
                id="qr-manual-token"
                label="Manual QR token"
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
                placeholder="Paste QR token"
                autoComplete="off"
              />
              <button
                type="submit"
                className="secondary-button"
                disabled={verifying || imageScanning || !manualToken.trim()}
              >
                {verifying ? "Verifying..." : "Verify token"}
              </button>
            </form>
          </div>
        </div>
      </div>

      <div>
        {result && result.valid ? (
          <div className="qr-result-sheet" role="status" aria-live="polite">
            <div className="qr-result-banner qr-result-banner--success">
              <Icon name="check" size={28} weight="bold" />
              <span>Checked in</span>
            </div>
            <div className="sheet-body">
              <div className="hall-detail-list">
                <div className="hall-detail-row">
                  <span>Student</span>
                  <strong>{getStudentName(student) ?? `Student ${result.student_id}`}</strong>
                </div>
                <div className="hall-detail-row">
                  <span>Register no.</span>
                  <strong>{student?.register_number || `#${result.student_id}`}</strong>
                </div>
                <div className="hall-detail-row">
                  <span>Examination</span>
                  <strong>{exam ? getExamName(exam) : `Exam ${result.exam_id}`}</strong>
                </div>
              </div>
              {result.message && (
                <p className="sheet-meta" style={{ marginTop: 12, marginBottom: 0 }}>
                  {result.message}
                </p>
              )}
            </div>
          </div>
        ) : verificationError || (result && !result.valid) ? (
          <div className="qr-result-sheet" role="alert" aria-live="assertive">
            <div className="qr-result-banner qr-result-banner--error">
              <Icon name="warning" size={28} weight="bold" />
              <span>Verification failed</span>
            </div>
            <div className="sheet-body">
              <p style={{ marginTop: 0 }}>
                {verificationError || result?.message || "Invalid or already scanned QR code."}
              </p>
              <button
                type="button"
                className="secondary-button"
                style={{ width: "100%" }}
                onClick={() => {
                  setVerificationError("");
                  setVerificationResult(null);
                }}
              >
                Clear and scan again
              </button>
            </div>
          </div>
        ) : (
          <div className="qr-result-sheet">
            <div className="sheet-header">
              <h3>Ready to scan</h3>
            </div>
            <div className="sheet-body">
              <p className="sheet-meta" style={{ margin: 0 }}>
                Scan results appear here with a full-width pass or failure confirmation.
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
