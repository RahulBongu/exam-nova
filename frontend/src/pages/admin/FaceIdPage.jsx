import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  deleteStudentFace,
  enrollStudentFace,
  getFaceProfiles,
  markManualAttendance,
  verifyFaceDescriptor,
} from "../../api";
import { queryKeys } from "../../lib/queryClient";
import { getExamId, getExamName, getRecordId, getStudentName } from "../../lib/utils";
import { classifyFaceFrame } from "../../components/exam/facePose";
import { averageDescriptors, extractFaceDescriptor } from "../../components/face/faceDescriptor";
import {
  ConfirmDialog,
  DataTable,
  InlineAlert,
  StatusBadge,
  useToast,
} from "../../components/ui";
import { Icon } from "../../components/icons";

const ENROLL_SAMPLES = 5;

function formatTimestamp(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? String(iso)
    : d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function FaceIdPage({ mode = "enroll", students = [], exams = [] }) {
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const landmarkerRef = useRef(null);
  const timerRef = useRef(null);
  const lastVideoTimeRef = useRef(-1);
  const latestLandmarksRef = useRef(null);
  const latestPoseRef = useRef({ status: "NO_FACE", message: "No face detected" });

  const [selectedStudentId, setSelectedStudentId] = useState(
    () => searchParams.get("student") || ""
  );
  const [selectedExamId, setSelectedExamId] = useState("");
  const [cameraState, setCameraState] = useState("idle"); // idle | loading | active | error
  const [cameraError, setCameraError] = useState("");
  const [poseStatus, setPoseStatus] = useState({ status: "NO_FACE", message: "Start camera to scan a face." });
  const [busy, setBusy] = useState(false);
  const [captureProgress, setCaptureProgress] = useState(0);
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [verifyResult, setVerifyResult] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [markingAttendance, setMarkingAttendance] = useState(false);

  const profilesQuery = useQuery({
    queryKey: queryKeys.faceProfiles,
    queryFn: getFaceProfiles,
  });
  const profiles = profilesQuery.data?.profiles || [];
  const enrolledByStudent = new Map(profiles.map((p) => [Number(p.student_id), p]));

  const stopCamera = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    latestLandmarksRef.current = null;
    setCameraState("idle");
    setPoseStatus({ status: "NO_FACE", message: "Start camera to scan a face." });
  }, []);

  useEffect(
    () => () => {
      stopCamera();
      if (landmarkerRef.current?.close) {
        try {
          landmarkerRef.current.close();
        } catch {
          // ignore
        }
        landmarkerRef.current = null;
      }
    },
    [stopCamera]
  );

  async function startCamera() {
    setCameraError("");
    setActionError("");
    setVerifyResult(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraState("error");
      setCameraError("Camera access is unavailable in this browser (HTTPS or localhost required).");
      return;
    }

    setCameraState("loading");
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 480 }, height: { ideal: 480 } },
        audio: false,
      });
    } catch (err) {
      setCameraState("error");
      const name = err?.name || "";
      setCameraError(
        name === "NotAllowedError" || name === "PermissionDeniedError"
          ? "Camera permission denied. Allow camera access in browser settings and try again."
          : "No camera device could be started. Check that no other app is using the webcam."
      );
      return;
    }

    streamRef.current = stream;
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      try {
        await videoRef.current.play();
      } catch {
        // ignore autoplay warning
      }
    }

    try {
      if (!landmarkerRef.current) {
        const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
        const fileset = await FilesetResolver.forVisionTasks("/vendor/mediapipe/wasm");
        const baseOptions = { modelAssetPath: "/vendor/mediapipe/face_landmarker.task" };
        try {
          landmarkerRef.current = await FaceLandmarker.createFromOptions(fileset, {
            baseOptions: { ...baseOptions, delegate: "GPU" },
            runningMode: "VIDEO",
            numFaces: 2,
            outputFacialTransformationMatrixes: true,
            outputFaceBlendshapes: false,
          });
        } catch {
          landmarkerRef.current = await FaceLandmarker.createFromOptions(fileset, {
            baseOptions: { ...baseOptions, delegate: "CPU" },
            runningMode: "VIDEO",
            numFaces: 2,
            outputFacialTransformationMatrixes: true,
            outputFaceBlendshapes: false,
          });
        }
      }
    } catch {
      stopCamera();
      setCameraState("error");
      setCameraError("Face detection model could not load from local assets.");
      return;
    }

    setCameraState("active");
    lastVideoTimeRef.current = -1;

    timerRef.current = window.setInterval(() => {
      const video = videoRef.current;
      const lm = landmarkerRef.current;
      if (!video || !lm || video.readyState < 2 || video.currentTime === lastVideoTimeRef.current) {
        return;
      }
      lastVideoTimeRef.current = video.currentTime;
      let result;
      try {
        result = lm.detectForVideo(video, performance.now());
      } catch {
        return;
      }
      const classified = classifyFaceFrame(result);
      latestPoseRef.current = classified;
      setPoseStatus(classified);
      latestLandmarksRef.current =
        classified.status === "OK" && result.faceLandmarks?.[0]
          ? result.faceLandmarks[0]
          : null;
    }, 150);
  }

  async function captureAveragedDescriptor(sampleTarget) {
    const samples = [];
    for (let attempt = 0; attempt < sampleTarget * 6 && samples.length < sampleTarget; attempt += 1) {
      const lm = latestLandmarksRef.current;
      if (lm && latestPoseRef.current.status === "OK") {
        const vec = extractFaceDescriptor(lm);
        if (vec) {
          samples.push(vec);
          setCaptureProgress(samples.length);
        }
      }
      if (samples.length < sampleTarget) {
        await new Promise((resolve) => window.setTimeout(resolve, 180));
      }
    }
    if (samples.length === 0) {
      throw new Error("No centered face captured. Look straight into the camera and try again.");
    }
    const averaged = averageDescriptors(samples);
    if (!averaged) {
      throw new Error("Could not build a stable facial profile. Try again in even lighting.");
    }
    return { descriptor: averaged, sampleCount: samples.length };
  }

  async function handleEnroll() {
    if (!selectedStudentId) {
      setActionError("Select a student before enrolling Face ID.");
      return;
    }
    if (cameraState !== "active") {
      setActionError("Start the camera first so the student's face can be scanned.");
      return;
    }

    setBusy(true);
    setActionError("");
    setActionMessage("");
    setCaptureProgress(0);
    try {
      const { descriptor, sampleCount } = await captureAveragedDescriptor(ENROLL_SAMPLES);
      const res = await enrollStudentFace(Number(selectedStudentId), descriptor, sampleCount);
      await queryClient.invalidateQueries({ queryKey: queryKeys.faceProfiles });
      const msg = res?.message || "Face ID enrolled successfully.";
      setActionMessage(msg);
      pushToast(msg, "success");
    } catch (err) {
      setActionError(err.message || "Unable to enroll Face ID.");
    } finally {
      setBusy(false);
      setCaptureProgress(0);
    }
  }

  async function handleVerify() {
    if (cameraState !== "active") {
      setActionError("Start the camera before verifying a face.");
      return;
    }

    setBusy(true);
    setActionError("");
    setActionMessage("");
    setVerifyResult(null);
    setCaptureProgress(0);
    try {
      const { descriptor } = await captureAveragedDescriptor(3);
      const res = await verifyFaceDescriptor(descriptor);
      setVerifyResult(res);
    } catch (err) {
      setActionError(err.message || "Unable to verify Face ID.");
    } finally {
      setBusy(false);
      setCaptureProgress(0);
    }
  }

  async function handleMarkAttendanceFromMatch() {
    const matchedStudent = verifyResult?.student;
    if (!matchedStudent || !selectedExamId) return;
    setMarkingAttendance(true);
    setActionError("");
    setActionMessage("");
    try {
      await markManualAttendance(Number(selectedExamId), Number(matchedStudent.student_id));
      await queryClient.invalidateQueries({ queryKey: queryKeys.attendance() });
      const msg = `Attendance recorded for ${matchedStudent.full_name}.`;
      setActionMessage(msg);
      pushToast(msg, "success");
    } catch (err) {
      setActionError(err.message || "Unable to record attendance.");
    } finally {
      setMarkingAttendance(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    const sid = Number(deleteTarget.student_id);
    setDeleteTarget(null);
    setActionError("");
    try {
      await deleteStudentFace(sid);
      await queryClient.invalidateQueries({ queryKey: queryKeys.faceProfiles });
      pushToast("Face ID removed.", "success");
    } catch (err) {
      setActionError(err.message || "Unable to remove Face ID.");
    }
  }

  const ringClass =
    cameraState !== "active"
      ? "face-guide-ring"
      : poseStatus.status === "OK"
        ? "face-guide-ring face-guide-ring--ok"
        : "face-guide-ring face-guide-ring--warn";

  const selectedStudent = students.find(
    (s) => Number(getRecordId(s)) === Number(selectedStudentId)
  );

  return (
    <section>
      <div className="qr-scanner-shell">
        <div>
          <div className="ledger-sheet" style={{ marginBottom: 14 }}>
            <div className="sheet-header">
              <h3>{mode === "enroll" ? "Select student" : "Optional attendance check-in"}</h3>
              <span className="sheet-meta">Local landmark profile</span>
            </div>
            <div className="sheet-body">
              {mode === "enroll" ? (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="face-student-select">Student</label>
                  <select
                    id="face-student-select"
                    className="filter-select"
                    value={selectedStudentId}
                    onChange={(event) => {
                      setSelectedStudentId(event.target.value);
                      setActionMessage("");
                      setActionError("");
                    }}
                  >
                    <option value="">Choose a student</option>
                    {students.map((s) => {
                      const sid = getRecordId(s);
                      const hasFace = enrolledByStudent.has(Number(sid));
                      return (
                        <option key={sid} value={sid}>
                          {getStudentName(s)} ({s.register_number || `#${sid}`}){hasFace ? " — Enrolled" : ""}
                        </option>
                      );
                    })}
                  </select>
                </div>
              ) : (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="face-exam-select">Examination (for optional check-in)</label>
                  <select
                    id="face-exam-select"
                    className="filter-select"
                    value={selectedExamId}
                    onChange={(event) => setSelectedExamId(event.target.value)}
                  >
                    <option value="">Verify identity only</option>
                    {exams.map((item) => (
                      <option key={getExamId(item)} value={getExamId(item)}>
                        {getExamName(item)} (ID: {getExamId(item)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {mode === "enroll" && selectedStudent && enrolledByStudent.has(Number(selectedStudentId)) && (
                <p className="cell-subline" style={{ marginTop: 8, marginBottom: 0 }}>
                  Already enrolled. Capturing again will replace the previous Face ID vector.
                </p>
              )}
            </div>
          </div>

          <div className="qr-viewfinder" aria-label="Face ID camera scanner">
            <div className="face-camera-frame">
              <video ref={videoRef} muted playsInline autoPlay aria-label="Face scan preview" />
              <span className={ringClass} aria-hidden="true" />
              {cameraState !== "active" && (
                <div className="qr-camera-placeholder">
                  <Icon name="camera" size={40} />
                  <p style={{ margin: 0 }}>
                    {cameraState === "loading"
                      ? "Starting camera..."
                      : "Square live preview. Center the student's face inside the oval guide."}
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
                  <Icon name="camera" size={16} />
                  {cameraState === "loading" ? "Starting camera..." : "Start camera"}
                </button>
              ) : (
                <>
                  {mode === "enroll" ? (
                    <button
                      type="button"
                      className="primary-button"
                      onClick={handleEnroll}
                      disabled={busy || !selectedStudentId}
                    >
                      <Icon name="check" size={16} />
                      {busy
                        ? `Scanning (${captureProgress}/${ENROLL_SAMPLES})...`
                        : "Capture & save Face ID"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="primary-button"
                      onClick={handleVerify}
                      disabled={busy}
                    >
                      <Icon name="search" size={16} />
                      {busy ? "Scanning face..." : "Scan & verify"}
                    </button>
                  )}
                  <button type="button" className="danger-button" onClick={stopCamera} disabled={busy}>
                    Stop camera
                  </button>
                </>
              )}
            </div>
          </div>

          {cameraError && <InlineAlert tone="error">{cameraError}</InlineAlert>}
          {actionError && <InlineAlert tone="error">{actionError}</InlineAlert>}
          {actionMessage && <InlineAlert tone="success">{actionMessage}</InlineAlert>}

          <InlineAlert tone="info">
            Face ID stores only a compact 48-number geometric landmark vector computed locally in
            your browser—no face photographs are uploaded or saved. For reliable matching, scan in
            even lighting facing straight ahead.
          </InlineAlert>
        </div>

        <div>
          {mode === "verify" ? (
            verifyResult ? (
              <div className="qr-result-sheet" role="status" aria-live="polite">
                <div
                  className={`qr-result-banner ${
                    verifyResult.matched ? "qr-result-banner--success" : "qr-result-banner--error"
                  }`}
                >
                  <Icon name={verifyResult.matched ? "check" : "warning"} size={28} weight="bold" />
                  <span>{verifyResult.matched ? "Match found" : "No match"}</span>
                </div>
                <div className="sheet-body">
                  {verifyResult.matched && verifyResult.student ? (
                    <>
                      <div className="hall-detail-list">
                        <div className="hall-detail-row">
                          <span>Student</span>
                          <strong>{verifyResult.student.full_name}</strong>
                        </div>
                        <div className="hall-detail-row">
                          <span>Register no.</span>
                          <strong>{verifyResult.student.register_number}</strong>
                        </div>
                        <div className="hall-detail-row">
                          <span>Similarity</span>
                          <strong>{Math.round(verifyResult.student.score * 1000) / 10}%</strong>
                        </div>
                      </div>
                      {selectedExamId && (
                        <button
                          type="button"
                          className="primary-button"
                          style={{ width: "100%", marginTop: 14 }}
                          onClick={handleMarkAttendanceFromMatch}
                          disabled={markingAttendance}
                        >
                          {markingAttendance ? "Recording..." : "Mark present for selected exam"}
                        </button>
                      )}
                    </>
                  ) : (
                    <p style={{ margin: 0 }}>{verifyResult.message}</p>
                  )}
                </div>
              </div>
            ) : (
              <div className="qr-result-sheet">
                <div className="sheet-header">
                  <h3>Live status</h3>
                </div>
                <div className="sheet-body">
                  <StatusBadge tone={cameraState === "active" && poseStatus.status === "OK" ? "success" : "neutral"}>
                    {cameraState !== "active"
                      ? "Camera idle"
                      : poseStatus.status === "OK"
                        ? "Face centered"
                        : "Adjust position"}
                  </StatusBadge>
                  {cameraState === "active" && (
                    <p style={{ margin: "10px 0 0", fontSize: 13.5, lineHeight: 1.45 }}>
                      {poseStatus.message}
                    </p>
                  )}
                  <p className="sheet-meta" style={{ marginTop: 10, marginBottom: 0 }}>
                    {profiles.length} student Face ID profile{profiles.length === 1 ? "" : "s"} enrolled.
                  </p>
                </div>
              </div>
            )
          ) : (
            <div className="qr-result-sheet">
              <div className="sheet-header">
                <h3>Camera alignment</h3>
              </div>
              <div className="sheet-body">
                <StatusBadge tone={cameraState === "active" && poseStatus.status === "OK" ? "success" : "neutral"}>
                  {cameraState !== "active"
                    ? "Camera idle"
                    : poseStatus.status === "OK"
                      ? "Face centered"
                      : "Adjust position"}
                </StatusBadge>
                {cameraState === "active" && (
                  <p style={{ margin: "10px 0 0", fontSize: 13.5, lineHeight: 1.45 }}>
                    {poseStatus.message}
                  </p>
                )}
                <p className="sheet-meta" style={{ marginTop: 10, marginBottom: 0 }}>
                  {profiles.length} student{profiles.length === 1 ? "" : "s"} enrolled out of {students.length}.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {mode === "enroll" && (
        <div style={{ marginTop: 18 }}>
          <DataTable
            caption="Enrolled student Face ID profiles"
            loading={profilesQuery.isLoading}
            rows={profiles}
            emptyMessage="No student Face ID profiles enrolled yet. Select a student above and scan their face."
            columns={[
              {
                key: "full_name",
                label: "Student",
                render: (row) => (
                  <>
                    <strong>{row.full_name}</strong>
                    <span className="cell-subline">{row.register_number}</span>
                  </>
                ),
              },
              {
                key: "sample_count",
                label: "Samples",
                render: (row) => `${row.sample_count} frame${row.sample_count === 1 ? "" : "s"}`,
              },
              {
                key: "updated_at",
                label: "Last updated",
                render: (row) => formatTimestamp(row.updated_at || row.enrolled_at),
              },
              {
                key: "actions",
                label: "Action",
                render: (row) => (
                  <div className="cell-actions">
                    <button
                      type="button"
                      className="secondary-button small-button"
                      onClick={() => setSelectedStudentId(String(row.student_id))}
                    >
                      Re-enroll
                    </button>
                    <button
                      type="button"
                      className="danger-button small-button"
                      onClick={() => setDeleteTarget(row)}
                    >
                      Remove
                    </button>
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Face ID profile?"
        message={`Remove the stored Face ID landmark profile for ${deleteTarget?.full_name || "this student"}? You can enroll them again anytime.`}
        confirmLabel="Remove Face ID"
        tone="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </section>
  );
}
