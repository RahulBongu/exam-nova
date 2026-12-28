import { useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import { verifyQrToken } from "../../api";
import { getStudentName, getExamName, getRecordId, getExamId } from "../../lib/utils";
import { InlineAlert, StatusBadge } from "../../components/common";
import { Icon } from "../../components/icons";

export function QrVerificationPage({
  students = [],
  exams = [],
  onAttendanceUpdated,
}) {
  const [selectedExamId, setSelectedExamId] = useState("");
  const [verificationResult, setVerificationResult] = useState(null);
  const [verificationError, setVerificationError] = useState("");
  const [cameraError, setCameraError] = useState("");
  const [cameraState, setCameraState] = useState("idle"); // idle | loading | active | denied
  const [manualToken, setManualToken] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [imageScanning, setImageScanning] = useState(false);

  const scannerRef = useRef(null);
  const scanInProgressRef = useRef(false);
  const lastDecodedRef = useRef({ text: "", at: 0 });
  const selectedExamRef = useRef(selectedExamId);
  const onAttendanceUpdatedRef = useRef(onAttendanceUpdated);

  useEffect(() => {
    selectedExamRef.current = selectedExamId;
    onAttendanceUpdatedRef.current = onAttendanceUpdated;
  }, [selectedExamId, onAttendanceUpdated]);

  const insecureCameraOrigin =
    typeof window !== "undefined" &&
    !window.isSecureContext &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1";

  async function verifyToken(token, fromCamera = false) {
    const cleanToken = token?.trim();
    if (!cleanToken) {
      setVerificationError("QR token is empty.");
      return;
    }
    if (fromCamera) {
      const now = Date.now();
      if (
        lastDecodedRef.current.text === cleanToken &&
        now - lastDecodedRef.current.at < 3000
      ) {
        return;
      }
      lastDecodedRef.current = { text: cleanToken, at: now };
    }
    if (scanInProgressRef.current) return;

    scanInProgressRef.current = true;
    setVerifying(true);
    setVerificationError("");
    setVerificationResult(null);

    try {
      const response = await verifyQrToken(cleanToken, selectedExamRef.current || null);
      setVerificationResult(response);
      if (response?.valid) {
        onAttendanceUpdatedRef.current?.();
      }
    } catch (error) {
      setVerificationError(error.message || "Invalid or already scanned QR code.");
    } finally {
      setVerifying(false);
      scanInProgressRef.current = false;
    }
  }

  async function stopCamera() {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (scanner) {
      try {
        if (scanner.isScanning) {
          await scanner.stop();
        }
      } catch {
        // ignore stop error
      }
      try {
        await scanner.clear();
      } catch {
        // ignore clear error
      }
    }
    setCameraState("idle");
  }

  async function startCamera() {
    setCameraError("");
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraState("denied");
      setCameraError(
        insecureCameraOrigin
          ? "Camera access requires HTTPS or localhost. Use image upload or manual token entry on this origin."
          : "Camera is unavailable in this browser. Use image upload or manual token entry."
      );
      return;
    }

    await stopCamera();
    setCameraState("loading");

    // Pick a real camera device ID cleanly (prefers rear camera on phones, falls back to first laptop webcam).
    let cameraConfig;
    try {
      const cameras = await Html5Qrcode.getCameras();
      if (!cameras || cameras.length === 0) {
        setCameraState("denied");
        setCameraError(
          "No camera device was detected. Connect a camera or use image upload / manual token entry."
        );
        return;
      }
      const rear = cameras.find((cam) => /back|rear|environment/i.test(cam.label || ""));
      cameraConfig = rear ? rear.id : cameras[0].id;
    } catch (err) {
      const name = err?.name || "";
      setCameraState("denied");
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setCameraError(
          "Camera permission was denied. Allow camera access in your browser site settings, then click Start camera again."
        );
      } else {
        setCameraError(
          "Could not access a camera. Check browser permissions or confirm no other app is using the webcam."
        );
      }
      return;
    }

    const scanner = new Html5Qrcode("examnova-qr-reader", { verbose: false });
    scannerRef.current = scanner;

    try {
      await scanner.start(
        cameraConfig,
        {
          fps: 10,
          qrbox: { width: 210, height: 210 },
          aspectRatio: 1.0,
        },
        (decodedText) => {
          verifyToken(decodedText, true);
        },
        () => {}
      );
      setCameraState("active");
    } catch (err) {
      scannerRef.current = null;
      try {
        await scanner.clear();
      } catch {
        // ignore
      }
      setCameraState("denied");
      setCameraError(
        err?.message?.includes("Permission") || err?.name === "NotAllowedError"
          ? "Camera permission was denied. Allow camera access in your browser site settings."
          : "Camera could not start. Make sure no other tab or app is using it, or use image upload / manual token entry."
      );
    }
  }

  useEffect(
    () => () => {
      const scanner = scannerRef.current;
      scannerRef.current = null;
      if (scanner) {
        (scanner.isScanning ? scanner.stop().catch(() => {}) : Promise.resolve())
          .finally(() => {
            scanner.clear?.();
          });
      }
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

  const isDuplicate = Boolean(result?.valid && !result?.attendance_recorded);
  const bannerLabel = !result?.valid
    ? "Verification failed"
    : isDuplicate
      ? result.attendance_status === "ABSENT"
        ? "Marked absent"
        : "Already checked in"
      : "Checked in";

  return (
    <section className="qr-scanner-shell">
      <div>
        <div className="ledger-sheet" style={{ marginBottom: 14 }}>
          <div className="sheet-header">
            <h3>Examination filter</h3>
            <span className="sheet-meta">Optional session check</span>
          </div>
          <div className="sheet-body">
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label htmlFor="qr-scan-exam-select">Expected examination</label>
              <select
                id="qr-scan-exam-select"
                className="filter-select"
                value={selectedExamId}
                onChange={(event) => {
                  setSelectedExamId(event.target.value);
                  setVerificationError("");
                  setVerificationResult(null);
                }}
              >
                <option value="">Any active examination</option>
                {exams.map((item) => (
                  <option key={getExamId(item)} value={getExamId(item)}>
                    {getExamName(item)} (ID: {getExamId(item)})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="qr-viewfinder" aria-label="QR camera scanner">
          <div className="qr-camera-frame">
            <div id="examnova-qr-reader" />
            {cameraState !== "active" && (
              <div className="qr-camera-placeholder">
                <Icon name="scan" size={40} />
                <p style={{ margin: 0 }}>
                  {cameraState === "loading"
                    ? "Starting camera..."
                    : "Square live viewfinder. Click Start camera to scan a hall ticket QR code."}
                </p>
              </div>
            )}
          </div>
          <div className="button-row">
            {cameraState !== "active" ? (
              <button
                type="button"
                className="primary-button"
                onClick={startCamera}
                disabled={cameraState === "loading"}
              >
                {cameraState === "loading" ? "Starting camera..." : "Start camera"}
              </button>
            ) : (
              <button type="button" className="danger-button" onClick={stopCamera}>
                Stop camera
              </button>
            )}
          </div>
        </div>

        {insecureCameraOrigin && (
          <InlineAlert tone="warning">
            Live camera scanning requires localhost or HTTPS in most browsers. Use image upload
            or manual token entry below if camera access is blocked.
          </InlineAlert>
        )}
        {cameraError && <InlineAlert tone="error">{cameraError}</InlineAlert>}

        <div className="ledger-sheet" style={{ marginTop: 16 }}>
          <div className="sheet-header">
            <h3>Fallback verification</h3>
          </div>
          <div className="sheet-body">
            <div className="form-group">
              <label htmlFor="qr-image-file">Upload QR code image</label>
              <input
                id="qr-image-file"
                type="file"
                accept="image/*"
                onChange={handleImageFile}
                disabled={imageScanning || verifying}
              />
            </div>
            <div id="examnova-image-qr-reader" className="sr-only" />

            <form onSubmit={handleManualVerification} style={{ marginTop: 12 }}>
              <div className="form-group">
                <label htmlFor="qr-manual-token">Manual QR token</label>
                <input
                  id="qr-manual-token"
                  type="text"
                  value={manualToken}
                  onChange={(e) => setManualToken(e.target.value)}
                  placeholder="Paste QR token"
                  autoComplete="off"
                />
              </div>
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
            <div
              className={`qr-result-banner ${
                result.attendance_status === "ABSENT"
                  ? "qr-result-banner--error"
                  : "qr-result-banner--success"
              }`}
            >
              <Icon
                name={result.attendance_status === "ABSENT" ? "warning" : "check"}
                size={28}
                weight="bold"
              />
              <span>{bannerLabel}</span>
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
                <div className="hall-detail-row">
                  <span>Attendance status</span>
                  <StatusBadge
                    tone={result.attendance_status === "PRESENT" ? "success" : "warning"}
                  >
                    {result.attendance_status === "PRESENT" ? "Present" : "Absent"}
                  </StatusBadge>
                </div>
                <div className="hall-detail-row">
                  <span>Method</span>
                  <strong>{result.verification_method === "MANUAL" ? "Manual" : "QR"}</strong>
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
                {selectedExamId
                  ? `Checking QR codes strictly for examination #${selectedExamId}.`
                  : "Scan results appear here with a live pass or failure confirmation from the server."}
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
