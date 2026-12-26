import { useState, useEffect, useRef } from "react";
import { Html5QrcodeScanner, Html5Qrcode } from "html5-qrcode";
import { verifyQrToken } from "../../api";
import { getStudentName, getExamName, getRecordId, getExamId } from "../../lib/utils";

export function QrVerificationPage({ students, exams }) {
  const [verificationResult, setVerificationResult] = useState(null);
  const [verificationError, setVerificationError] = useState("");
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
      const result = await verifyQrToken(cleanToken);
      setVerificationResult(result);
    } catch (error) {
      console.error("QR verification error:", error);
      setVerificationError(error.message || "Unable to verify QR code.");
    } finally {
      setVerifying(false);
      scanInProgressRef.current = false;
    }
  }

  useEffect(() => {
    const scanner = new Html5QrcodeScanner(
      "examnova-qr-reader",
      {
        fps: 10,
        qrbox: { width: 250, height: 250 },
        rememberLastUsedCamera: true,
      },
      false
    );

    scannerRef.current = scanner;

    scanner.render(
      async (decodedText) => {
        await verifyToken(decodedText);
      },
      () => {}
    );

    return () => {
      scanner.clear().catch((error) => {
        console.warn("Scanner cleanup:", error);
      });

      scannerRef.current = null;
    };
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
    ? students.find(
        (item) =>
          Number(getRecordId(item)) === Number(result.student_id)
      )
    : null;

  const exam = result?.exam_id
    ? exams.find(
        (item) => Number(getExamId(item)) === Number(result.exam_id)
      )
    : null;

  return (
    <section>
      <div className="table-container">
        <h2>Student QR Verification</h2>
        <p>
          Verify a student's examination QR code using your camera, an image
          file, or manual token entry.
        </p>

        <div style={{ marginTop: "24px" }}>
          <h3>Camera Based Scan</h3>
          <div
            id="examnova-qr-reader"
            style={{
              width: "100%",
              maxWidth: "500px",
              margin: "16px auto",
            }}
          />
          <p
            style={{
              textAlign: "center",
              color: "var(--muted)",
              fontSize: "13px",
            }}
          >
            Allow camera access when your browser asks for permission.
            Camera access generally requires localhost or a secure HTTPS page.
          </p>
        </div>

        <div style={{ marginTop: "28px" }}>
          <h3>Scan an Image File</h3>
          <p>
            Choose a PNG, JPG, or other supported image that contains the
            student's QR code.
          </p>

          <input
            type="file"
            accept="image/*"
            onChange={handleImageFile}
            disabled={imageScanning || verifying}
            style={{ marginTop: "10px", maxWidth: "100%" }}
          />

          {imageScanning && (
            <p role="status" style={{ marginTop: "10px" }}>
              Reading QR code from image...
            </p>
          )}

          <div id="examnova-image-qr-reader" style={{ display: "none" }} />
        </div>

        <div style={{ marginTop: "28px" }}>
          <h3>Manual QR Verification</h3>
          <p>
            If camera or image scanning is unavailable, enter the QR token
            below.
          </p>

          <form
            onSubmit={handleManualVerification}
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "10px",
              marginTop: "12px",
            }}
          >
            <input
              type="password"
              value={manualToken}
              onChange={(event) => setManualToken(event.target.value)}
              placeholder="Enter QR token"
              autoComplete="off"
              style={{
                width: "100%",
                maxWidth: "400px",
                padding: "10px",
                border: "1px solid var(--rule-strong)",
                borderRadius: "6px",
              }}
            />

            <button
              type="submit"
              className="primary-button"
              disabled={verifying || imageScanning || !manualToken.trim()}
            >
              {verifying ? "Verifying..." : "Verify Token"}
            </button>
          </form>
        </div>

        {verifying && (
          <p role="status" style={{ marginTop: "18px" }}>
            Verifying QR code...
          </p>
        )}

        {verificationError && (
          <p role="alert" style={{ color: "var(--danger-text)", marginTop: "18px" }}>
            {verificationError}
          </p>
        )}

        {result && (
          <div
            style={{
              marginTop: "24px",
              padding: "18px",
              borderRadius: "8px",
              border: `1px solid ${result.valid ? "var(--accent)" : "var(--danger-text)"}`,
              background: result.valid ? "var(--accent-soft)" : "var(--danger-bg)",
            }}
          >
            <h3 style={{ color: result.valid ? "var(--accent)" : "var(--danger-text)" }}>
              {result.valid ? "QR Code Valid" : "QR Code Invalid"}
            </h3>

            <p>{result.message}</p>

            {result.valid && (
              <>
                <p>
                  <strong>Student:</strong>{" "}
                  {getStudentName(student) ?? `Student ${result.student_id}`}
                </p>
                <p>
                  <strong>Student ID:</strong> {result.student_id}
                </p>
                <p>
                  <strong>Examination:</strong>{" "}
                  {exam ? getExamName(exam) : `Exam ${result.exam_id}`}
                </p>
                <p>
                  <strong>Exam ID:</strong> {result.exam_id}
                </p>

                {result.attendance_id && (
                  <p>
                    <strong>Attendance ID:</strong> {result.attendance_id}
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
