import { useState, useRef, useEffect } from "react";
import { Html5QrcodeScanner, Html5Qrcode } from "html5-qrcode";
import { verifyQrToken } from "../../api";
import { getStudentName, getExamName, getRecordId, getExamId } from "../../lib/utils";
import { InlineAlert, StatusBadge } from "../../components/common";
import { Icon } from "../../components/icons";

export function QrVerificationPage({ students, exams }) {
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
      console.error("QR verification error:", error);
      setVerificationError(error.message || "Unable to verify QR code.");
    } finally {
      setVerifying(false);
      scanInProgressRef.current = false;
    }
  }

  async function startCamera() {
    setCameraError("");
    const scanner = new Html5QrcodeScanner(
      "examnova-qr-reader",
      { fps: 10, qrbox: { width: 250, height: 250 }, rememberLastUsedCamera: true },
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
    } catch (error) {
      console.error("Camera start error:", error);
      setCameraError(
        "Unable to start the camera. Check browser permission, HTTPS/localhost access, or use image/manual verification instead."
      );
      setCameraActive(false);
    }
  }

  async function stopCamera() {
    if (!scannerRef.current) return;
    try {
      await scannerRef.current.clear();
    } catch (error) {
      console.warn("Scanner cleanup:", error);
    }
    scannerRef.current = null;
    setCameraActive(false);
  }

  useEffect(() => () => {
    scannerRef.current?.clear?.().catch(() => {});
  }, []);

  async function handleImageFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setVerificationError("");
    setVerificationResult(null);
    if (!file.type.startsWith("image/")) {
      setVerificationError("Please choose a valid image file.");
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
      console.error("QR image scan error:", error);
      setVerificationError(
        error?.message?.includes("No MultiFormat Readers")
          ? "No QR code was detected in that image."
          : "Unable to read a QR code from this image. Please try a clear QR image."
      );
    } finally {
      if (imageScanner) {
        try {
          await imageScanner.clear();
        } catch (cleanupError) {
          console.warn("Image scanner cleanup:", cleanupError);
        }
      }
      setImageScanning(false);
      event.target.value = "";
    }
  }

  async function handleManualVerification(event) {
    event.preventDefault();
    if (!manualToken.trim()) {
      setVerificationError("Please enter a QR token.");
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
    <section>
      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Camera scan</h3>
          <span className="sheet-meta">{cameraActive ? "SCANNING" : "READY"}</span>
        </div>
        <div className="sheet-body">
          {cameraError && <InlineAlert tone="error">{cameraError}</InlineAlert>}
          <div className="button-row">
            {!cameraActive ? (
              <button type="button" className="primary-button" onClick={startCamera}>
                <Icon name="scan" size={16} />
                Start camera
              </button>
            ) : (
              <button type="button" className="danger-button" onClick={stopCamera}>
                Stop camera
              </button>
            )}
          </div>
          <div className="scanner-frame">
            <div id="examnova-qr-reader" />
          </div>
          <p className="progress-caption">
            Camera access requires localhost or HTTPS. You can also scan an image
            file or enter the token manually below.
          </p>
        </div>
      </div>

      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Scan an image file</h3>
          <span className="sheet-meta">PNG / JPG</span>
        </div>
        <div className="sheet-body">
          <div className="form-group">
            <label htmlFor="qr-image-file">Image containing QR code</label>
            <input
              id="qr-image-file"
              type="file"
              accept="image/*"
              onChange={handleImageFile}
              disabled={imageScanning || verifying}
            />
          </div>
          {imageScanning && (
            <InlineAlert tone="info">Reading QR code from image...</InlineAlert>
          )}
          <div id="examnova-image-qr-reader" className="sr-only" />
        </div>
      </div>

      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Manual token verification</h3>
          <span className="sheet-meta">FALLBACK</span>
        </div>
        <div className="sheet-body">
          <form onSubmit={handleManualVerification}>
            <div className="form-group">
              <label htmlFor="qr-manual-token">QR token</label>
              <input
                id="qr-manual-token"
                type="text"
                value={manualToken}
                onChange={(event) => setManualToken(event.target.value)}
                placeholder="Paste the QR token"
                autoComplete="off"
              />
            </div>
            <button
              type="submit"
              className="primary-button"
              disabled={verifying || imageScanning || !manualToken.trim()}
            >
              <Icon name="check" size={15} />
              {verifying ? "Verifying..." : "Verify token"}
            </button>
          </form>
        </div>
      </div>

      {verificationError && <InlineAlert tone="error">{verificationError}</InlineAlert>}

      {result && (
        <div
          className={`inline-alert ${
            result.valid ? "inline-alert--success" : "inline-alert--error"
          }`}
          role="status"
        >
          <span className="alert-icon">
            <Icon name={result.valid ? "check" : "seal"} size={17} weight="bold" />
          </span>
          <div className="inline-alert-body">
            <div className="button-row qr-result-badge">
              <StatusBadge tone={result.valid ? "success" : "danger"}>
                {result.valid ? "Valid" : "Invalid"}
              </StatusBadge>
            </div>
            {result.message && <p>{result.message}</p>}
            {result.valid && (
              <p className="cell-subline">
                <strong>{getStudentName(student) ?? `Student ${result.student_id}`}</strong>{" "}
                · Student #{result.student_id} ·{" "}
                {exam ? getExamName(exam) : `Exam ${result.exam_id}`} · Exam #
                {result.exam_id}
                {result.attendance_id ? ` · Attendance #${result.attendance_id}` : ""}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
