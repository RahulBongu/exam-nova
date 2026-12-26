/* Optional local-only browser MediaPipe Tasks Vision integration.
   Never loads external CDN scripts. Honestly reports "unavailable" when local
   JS/WASM/model binaries are not installed via scripts/bootstrap_assets.py. */
(function () {
  "use strict";

  window.EG_VISION_STATE = "unavailable";

  window.egStartLocalVision = async function (videoEl, reportFn) {
    const statusEl = document.getElementById("vision-model-badge");
    try {
      const resp = await fetch("/health/vision");
      if (!resp.ok) throw new Error("health unavailable");
      const info = await resp.json();
      if (!info.browser_mediapipe_ready || !info.face_landmarker_ready) {
        window.EG_VISION_STATE = "unavailable";
        if (statusEl) statusEl.textContent = "CV models not installed locally (browser checks active)";
        return;
      }

      const visionModule = await import("/static/vendor/mediapipe/vision_bundle.mjs");
      const fileset = await visionModule.FilesetResolver.forVisionTasks("/static/vendor/mediapipe/wasm");
      const faceLandmarker = await visionModule.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: "/static/models/face_landmarker.task" },
        runningMode: "VIDEO",
        numFaces: 3,
      });

      let objectDetector = null;
      if (info.object_detector_ready) {
        objectDetector = await visionModule.ObjectDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: "/static/models/efficientdet_lite0.tflite" },
          runningMode: "VIDEO",
          scoreThreshold: 0.5,
          maxResults: 5,
        });
      }

      window.EG_VISION_STATE = objectDetector ? "face_and_object_ready" : "face_ready_object_unavailable";
      if (statusEl) {
        statusEl.textContent = objectDetector
          ? "Local CV active (face + object)"
          : "Local CV active (face only; object model unavailable)";
      }

      let absentSince = null;
      let multiSince = null;
      let phoneStreak = 0;

      setInterval(() => {
        if (!videoEl || videoEl.readyState < 2) return;
        const ts = performance.now();
        try {
          const res = faceLandmarker.detectForVideo(videoEl, ts);
          const count = (res && res.faceLandmarks) ? res.faceLandmarks.length : 0;
          const now = Date.now();
          if (count === 0) {
            if (!absentSince) absentSince = now;
            else if (now - absentSince > 5000) {
              reportFn("face_absent", "No face observed > 5s", "webcam_cv");
              absentSince = now;
            }
            multiSince = null;
          } else if (count > 1) {
            absentSince = null;
            if (!multiSince) multiSince = now;
            else if (now - multiSince > 2000) {
              reportFn("multiple_faces", `${count} faces observed > 2s`, "webcam_cv");
              multiSince = now;
            }
          } else {
            absentSince = null;
            multiSince = null;
          }

          if (objectDetector) {
            const dets = objectDetector.detectForVideo(videoEl, ts);
            const hasPhone = (dets && dets.detections || []).some((d) =>
              (d.categories || []).some((c) => c.categoryName === "cell phone" && c.score >= 0.5)
            );
            phoneStreak = hasPhone ? phoneStreak + 1 : 0;
            if (phoneStreak >= 3) {
              reportFn("phone_detected", "Possible cell phone in 3 consecutive checks", "webcam_cv", 0.5);
              phoneStreak = 0;
            }
          }
        } catch (err) {
          // Non-fatal frame error
        }
      }, 1000);
    } catch (e) {
      window.EG_VISION_STATE = "unavailable";
      if (statusEl) statusEl.textContent = "Local CV unavailable (browser monitoring active)";
    }
  };
})();
