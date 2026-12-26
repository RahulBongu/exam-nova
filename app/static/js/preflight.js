/* Student pre-exam verification: camera preview, mic transient check, fullscreen, display check */
(function () {
  "use strict";

  const videoEl = document.getElementById("pf-video");
  const camStatus = document.getElementById("pf-cam-status");
  const micStatus = document.getElementById("pf-mic-status");
  const fsStatus = document.getElementById("pf-fs-status");
  const dispStatus = document.getElementById("pf-display-status");
  const camInput = document.getElementById("pf-cam-input");
  const micInput = document.getElementById("pf-mic-input");
  const fsInput = document.getElementById("pf-fs-input");
  const checkBtn = document.getElementById("pf-run-checks");
  const fsBtn = document.getElementById("pf-test-fs");
  const exempt = document.getElementById("pf-root")?.dataset.exempt === "true";

  async function runDeviceChecks() {
    if (exempt) {
      if (camInput) camInput.value = "exempt";
      if (camStatus) camStatus.textContent = "Exempt (approved accommodation)";
      return;
    }
    // Check extra display (honest unsupported notice if API missing)
    if (dispStatus) {
      if (window.screen && "isExtended" in window.screen) {
        dispStatus.textContent = window.screen.isExtended
          ? "Extended display reported (will be logged for review)"
          : "Single display reported";
      } else {
        dispStatus.textContent = "Extra-display detection unsupported in this browser";
      }
    }

    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 }, audio: false });
        if (videoEl) {
          videoEl.srcObject = stream;
          await videoEl.play().catch(() => {});
        }
        if (camStatus) camStatus.textContent = "Camera ready";
        if (camInput) camInput.value = "ok";
      } catch (err) {
        if (camStatus) camStatus.textContent = "Unavailable / permission denied (" + (err.name || "error") + ")";
        if (camInput) camInput.value = "unavailable";
      }

      if (micStatus) {
        try {
          const astream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          astream.getTracks().forEach((t) => t.stop());
          micStatus.textContent = "Microphone accessible (transient level only; zero audio saved)";
          if (micInput) micInput.value = "ok";
        } catch (err) {
          micStatus.textContent = "Microphone unavailable or denied";
          if (micInput) micInput.value = "denied";
        }
      }
    } else {
      if (camStatus) camStatus.textContent = "Camera API unavailable (requires localhost or HTTPS)";
      if (camInput) camInput.value = "unavailable";
    }
  }

  if (checkBtn) checkBtn.addEventListener("click", runDeviceChecks);
  if (fsBtn) {
    fsBtn.addEventListener("click", async () => {
      try {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
          if (fsStatus) fsStatus.textContent = "Fullscreen supported";
          if (fsInput) fsInput.value = "true";
        } else if (fsStatus) {
          fsStatus.textContent = "Fullscreen API not supported";
        }
      } catch (e) {
        if (fsStatus) fsStatus.textContent = "Fullscreen blocked or declined";
      }
    });
  }
})();
