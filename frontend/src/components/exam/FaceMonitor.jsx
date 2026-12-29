import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../icons";
import { classifyFaceFrame } from "./facePose";

// Grace durations (ms) before issuing a warning to prevent blinking/glance false alarms.
const GRACE_MS = {
  LOOKING_AWAY: 1800,
  NO_FACE: 2200,
  MULTIPLE_FACES: 1500,
};

// Cooldown (ms) before logging another warning for the same ongoing state.
const COOLDOWN_MS = 10_000;
const DETECTION_INTERVAL_MS = 150;

export function FaceMonitor({
  active,
  warningCount = 0,
  onWarning,
  onCameraIssue,
  initialStream = null,
}) {
  const videoRef = useRef(null);
  const landmarkerRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const lastVideoTimeRef = useRef(-1);
  const activeIssueRef = useRef({ type: null, since: 0, lastWarned: 0 });
  const mountedRef = useRef(true);

  const [cameraState, setCameraState] = useState("initializing"); // initializing | active | denied | unavailable | stopped | model-error
  const [liveStatus, setLiveStatus] = useState({ status: "OK", message: "Starting camera check..." });
  const [errorText, setErrorText] = useState("");
  const [retryTick, setRetryTick] = useState(0);

  const onWarningRef = useRef(onWarning);
  const onCameraIssueRef = useRef(onCameraIssue);
  useEffect(() => {
    onWarningRef.current = onWarning;
    onCameraIssueRef.current = onCameraIssue;
  }, [onWarning, onCameraIssue]);

  const stopResources = useCallback(() => {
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
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopResources();
      if (landmarkerRef.current?.close) {
        try {
          landmarkerRef.current.close();
        } catch {
          // ignore close errors
        }
        landmarkerRef.current = null;
      }
    };
  }, [stopResources]);

  useEffect(() => {
    if (!active) {
      stopResources();
      return undefined;
    }

    let cancelled = false;

    async function bootMonitor() {
      setCameraState("initializing");
      setErrorText("");
      setLiveStatus({ status: "OK", message: "Starting camera check..." });

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (cancelled) return;
        setCameraState("unavailable");
        setErrorText("Camera access is unavailable in this browser.");
        onCameraIssueRef.current?.("CAMERA_UNAVAILABLE", "MediaDevices API unavailable");
        return;
      }

      let stream = initialStream;
      const streamIsLive =
        stream && stream.getVideoTracks().some((t) => t.readyState === "live");

      if (!streamIsLive) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "user", width: { ideal: 320 }, height: { ideal: 240 } },
            audio: false,
          });
        } catch (err) {
          if (cancelled) return;
          const name = err?.name || "";
          const denied = name === "NotAllowedError" || name === "PermissionDeniedError";
          setCameraState(denied ? "denied" : "unavailable");
          setErrorText(
            denied
              ? "Camera permission denied. Allow camera access to enable face monitoring."
              : "No camera device could be started."
          );
          onCameraIssueRef.current?.(
            denied ? "CAMERA_DENIED" : "CAMERA_UNAVAILABLE",
            name || "Unable to open camera"
          );
          return;
        }
      }

      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.addEventListener("ended", () => {
          if (cancelled || !mountedRef.current) return;
          setCameraState("stopped");
          setErrorText("Camera stream ended unexpectedly.");
          onCameraIssueRef.current?.("CAMERA_STOPPED", "Camera track ended during exam");
        });
      }

      const videoEl = videoRef.current;
      if (videoEl) {
        videoEl.srcObject = stream;
        try {
          await videoEl.play();
        } catch {
          // autoplay fallback ignored if element is ready shortly
        }
      }

      // Lazy-load MediaPipe Vision only during an active exam session.
      try {
        if (!landmarkerRef.current) {
          const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
          const fileset = await FilesetResolver.forVisionTasks("/vendor/mediapipe/wasm");
          const baseOptions = {
            modelAssetPath: "/vendor/mediapipe/face_landmarker.task",
          };
          try {
            landmarkerRef.current = await FaceLandmarker.createFromOptions(fileset, {
              baseOptions: { ...baseOptions, delegate: "GPU" },
              runningMode: "VIDEO",
              numFaces: 2,
              outputFacialTransformationMatrixes: true,
              outputFaceBlendshapes: false,
            });
          } catch {
            // Fallback cleanly to CPU delegate if WebGL GPU initialization fails.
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
        if (cancelled) return;
        setCameraState("model-error");
        setErrorText("Face detection model could not load. Camera remains on for review.");
        onCameraIssueRef.current?.("MONITOR_UNAVAILABLE", "FaceLandmarker failed to initialize");
        return;
      }

      if (cancelled) return;
      setCameraState("active");
      setLiveStatus({ status: "OK", message: "Face centered" });
      lastVideoTimeRef.current = -1;
      activeIssueRef.current = { type: null, since: 0, lastWarned: 0 };

      timerRef.current = window.setInterval(() => {
        const video = videoRef.current;
        const lm = landmarkerRef.current;
        if (!video || !lm || video.readyState < 2 || video.currentTime === lastVideoTimeRef.current) {
          return;
        }
        lastVideoTimeRef.current = video.currentTime;
        const now = performance.now();

        let result;
        try {
          result = lm.detectForVideo(video, now);
        } catch {
          return;
        }

        const classified = classifyFaceFrame(result);
        setLiveStatus({ status: classified.status, message: classified.message });

        const tracker = activeIssueRef.current;
        if (classified.status === "OK") {
          tracker.type = null;
          tracker.since = 0;
          return;
        }

        if (tracker.type !== classified.status) {
          tracker.type = classified.status;
          tracker.since = now;
          return;
        }

        const elapsed = now - tracker.since;
        const grace = GRACE_MS[classified.status] ?? 1800;
        const cooledDown = now - tracker.lastWarned >= COOLDOWN_MS;
        if (elapsed >= grace && cooledDown) {
          tracker.lastWarned = now;
          onWarningRef.current?.(classified.status, classified.message, classified.detail);
        }
      }, DETECTION_INTERVAL_MS);
    }

    bootMonitor();

    return () => {
      cancelled = true;
      stopResources();
    };
  }, [active, initialStream, retryTick, stopResources]);

  const statusTone =
    cameraState !== "active"
      ? "warn"
      : liveStatus.status === "OK"
        ? "ok"
        : "alert";

  return (
    <div className="exam-proctor-card" aria-label="Local camera face check">
      <div className="exam-proctor-head">
        <span>Camera check</span>
        <span className={`exam-proctor-count${warningCount > 0 ? " has-warnings" : ""}`}>
          {warningCount} warning{warningCount === 1 ? "" : "s"}
        </span>
      </div>

      <div className="exam-proctor-video-wrap">
        <video
          ref={videoRef}
          className="exam-proctor-video"
          muted
          playsInline
          autoPlay
          aria-label="Your webcam preview"
        />
        {cameraState !== "active" && cameraState !== "model-error" && (
          <div className="exam-proctor-overlay">
            <Icon name={cameraState === "initializing" ? "clock" : "warning"} size={20} />
            <span>
              {cameraState === "initializing" ? "Starting camera..." : "Camera inactive"}
            </span>
          </div>
        )}
      </div>

      <p className={`exam-proctor-status exam-proctor-status--${statusTone}`} role="status">
        {cameraState === "active"
          ? liveStatus.message
          : errorText || "Camera monitoring is starting."}
      </p>

      {(cameraState === "denied" ||
        cameraState === "unavailable" ||
        cameraState === "stopped" ||
        cameraState === "model-error") && (
        <button
          type="button"
          className="secondary-button small-button"
          style={{ width: "100%", marginTop: 8 }}
          onClick={() => setRetryTick((n) => n + 1)}
        >
          Retry camera
        </button>
      )}

      <p className="exam-proctor-privacy">
        Processed locally in your browser. Video is never recorded or uploaded.
      </p>
    </div>
  );
}
