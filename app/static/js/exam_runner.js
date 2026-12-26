/* Student timed exam runner: autosave, idempotency, palette, server timer, browser events,
   webcam transient snapshots, optional local MediaPipe checks & transient audio RMS. */
(function () {
  "use strict";

  const root = document.getElementById("exam-root");
  if (!root) return;

  const attemptId = Number(root.dataset.attemptId);
  const monitoringEnabled = root.dataset.monitoringEnabled === "true";
  const requireWebcam = root.dataset.requireWebcam === "true";
  const requireMic = root.dataset.requireMic === "true";
  const exempt = root.dataset.exempt === "true";
  let remaining = Number(root.dataset.remainingSec || "0");

  const layoutData = JSON.parse(document.getElementById("exam-layout-json").textContent);
  const savedMap = JSON.parse(document.getElementById("exam-saved-json").textContent);
  const questions = layoutData.questions || [];
  let currentIdx = 0;
  let revisions = {};
  let videoStream = null;

  const timerEl = document.getElementById("exam-timer");
  const saveStateEl = document.getElementById("save-state");
  const qContainer = document.getElementById("question-container");
  const paletteEl = document.getElementById("question-palette");
  const prevBtn = document.getElementById("btn-prev");
  const nextBtn = document.getElementById("btn-next");
  const flagBtn = document.getElementById("btn-flag");
  const submitForm = document.getElementById("submit-exam-form");
  const previewVideo = document.getElementById("exam-webcam-preview");
  const camBadge = document.getElementById("cam-badge");
  const noticeBanner = document.getElementById("student-live-notice");

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (n) => String(n).padStart(2, "0");
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
  }

  function tickTimer() {
    if (timerEl) {
      timerEl.textContent = fmtTime(remaining);
      timerEl.classList.toggle("urgent", remaining <= 300);
    }
    if (remaining <= 0) {
      if (submitForm) submitForm.submit();
      return;
    }
    remaining -= 1;
  }
  tickTimer();
  setInterval(tickTimer, 1000);

  function getSaved(qid) {
    const key = String(qid);
    if (!savedMap[key]) {
      savedMap[key] = { selected_option_keys: [], text_answer: "", marked_for_review: false, client_revision: 0 };
    }
    return savedMap[key];
  }

  function renderPalette() {
    if (!paletteEl) return;
    paletteEl.innerHTML = "";
    questions.forEach((q, idx) => {
      const st = getSaved(q.question_id);
      const answered = (st.selected_option_keys && st.selected_option_keys.length > 0) || (st.text_answer && st.text_answer.trim().length > 0);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "palette-btn";
      if (answered) btn.classList.add("answered");
      if (st.marked_for_review) btn.classList.add("flagged");
      if (idx === currentIdx) btn.classList.add("current");
      btn.textContent = String(idx + 1);
      btn.setAttribute("aria-label", `Question ${idx + 1}${answered ? " answered" : ""}${st.marked_for_review ? " marked for review" : ""}`);
      btn.addEventListener("click", () => { currentIdx = idx; renderQuestion(); });
      paletteEl.appendChild(btn);
    });
  }

  async function saveAnswer(q) {
    const qid = q.question_id;
    const st = getSaved(qid);
    const nextRev = (revisions[qid] || st.client_revision || 0) + 1;
    revisions[qid] = nextRev;
    st.client_revision = nextRev;
    if (saveStateEl) saveStateEl.textContent = "Saving...";
    try {
      const resp = await window.egFetch(`/exams/api/attempt/${attemptId}/autosave`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question_id: qid,
          selected_option_keys: st.selected_option_keys,
          text_answer: st.text_answer,
          marked_for_review: st.marked_for_review,
          client_revision: nextRev,
        }),
      });
      if (resp.status === 409) {
        window.location.href = `/exams/attempt/${attemptId}/submitted`;
        return;
      }
      if (resp.ok) {
        const data = await resp.json();
        if (typeof data.remaining_seconds === "number") remaining = data.remaining_seconds;
        if (saveStateEl) saveStateEl.textContent = "Saved";
      } else {
        if (saveStateEl) saveStateEl.textContent = "Save retry needed";
      }
    } catch (err) {
      if (saveStateEl) saveStateEl.textContent = "Offline — will retry";
    }
    renderPalette();
  }

  function renderQuestion() {
    if (!questions.length || !qContainer) return;
    const q = questions[currentIdx];
    const st = getSaved(q.question_id);
    qContainer.innerHTML = "";

    const head = document.createElement("div");
    head.className = "between";
    const hTitle = document.createElement("h3");
    hTitle.textContent = `Question ${currentIdx + 1} of ${questions.length}`;
    const markBadge = document.createElement("span");
    markBadge.className = "badge";
    markBadge.textContent = `${q.marks} mark${q.marks === 1 ? "" : "s"}${q.negative_marks > 0 ? ` · -${q.negative_marks} neg` : ""}`;
    head.append(hTitle, markBadge);

    const prompt = document.createElement("p");
    prompt.style.marginTop = "12px";
    prompt.style.fontSize = "1.02rem";
    prompt.style.color = "var(--ink)";
    prompt.textContent = q.prompt_text;
    qContainer.append(head, prompt);

    if (["mcq_single", "mcq_multi", "true_false"].includes(q.question_type)) {
      const isMulti = q.question_type === "mcq_multi";
      (q.options || []).forEach((opt) => {
        const label = document.createElement("label");
        const isSelected = (st.selected_option_keys || []).includes(opt.option_key);
        label.className = "option-choice" + (isSelected ? " selected" : "");
        const inp = document.createElement("input");
        inp.type = isMulti ? "checkbox" : "radio";
        inp.name = `q_${q.question_id}`;
        inp.value = opt.option_key;
        inp.checked = isSelected;
        inp.addEventListener("change", () => {
          if (isMulti) {
            const set = new Set(st.selected_option_keys || []);
            if (inp.checked) set.add(opt.option_key); else set.delete(opt.option_key);
            st.selected_option_keys = Array.from(set);
          } else {
            st.selected_option_keys = [opt.option_key];
          }
          renderQuestion();
          saveAnswer(q);
        });
        const span = document.createElement("span");
        span.textContent = opt.text;
        label.append(inp, span);
        qContainer.appendChild(label);
      });
    } else {
      const ta = document.createElement("textarea");
      ta.rows = q.question_type === "long_answer" ? 8 : 4;
      ta.placeholder = "Type your answer here. It autosaves shortly after you pause typing.";
      ta.value = st.text_answer || "";
      let timer = null;
      ta.addEventListener("input", () => {
        st.text_answer = ta.value;
        clearTimeout(timer);
        timer = setTimeout(() => saveAnswer(q), 650);
      });
      qContainer.appendChild(ta);
    }

    if (prevBtn) prevBtn.disabled = currentIdx === 0;
    if (nextBtn) nextBtn.disabled = currentIdx >= questions.length - 1;
    if (flagBtn) flagBtn.textContent = st.marked_for_review ? "Unmark Review" : "Mark for Review";
    renderPalette();
  }

  if (prevBtn) prevBtn.addEventListener("click", () => { if (currentIdx > 0) { currentIdx--; renderQuestion(); } });
  if (nextBtn) nextBtn.addEventListener("click", () => { if (currentIdx < questions.length - 1) { currentIdx++; renderQuestion(); } });
  if (flagBtn) {
    flagBtn.addEventListener("click", () => {
      const q = questions[currentIdx];
      const st = getSaved(q.question_id);
      st.marked_for_review = !st.marked_for_review;
      saveAnswer(q);
      renderQuestion();
    });
  }
  renderQuestion();

  // ---- Monitoring Event Reporter (review-only, neutral wording) ----
  function captureFrameDataUrl() {
    if (!previewVideo || !previewVideo.videoWidth) return null;
    try {
      const c = document.createElement("canvas");
      c.width = 320;
      c.height = 240;
      c.getContext("2d").drawImage(previewVideo, 0, 0, 320, 240);
      return c.toDataURL("image/jpeg", 0.65);
    } catch (e) {
      return null;
    }
  }

  async function reportEvent(eventType, detail, source, confidence) {
    if (!monitoringEnabled || exempt) return;
    const body = {
      event_type: eventType,
      source: source || "browser",
      detail: detail || "",
    };
    if (typeof confidence === "number") body.confidence = confidence;
    if (requireWebcam && !exempt) {
      const snap = captureFrameDataUrl();
      if (snap) body.image_data = snap;
    }
    try {
      await window.egFetch(`/monitoring/api/attempt/${attemptId}/event`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (e) { /* non-fatal during offline drop */ }
  }

  // Expose hook for optional vision_client.js
  window.egReportMonitoringEvent = reportEvent;

  function showNotice(msg) {
    if (noticeBanner) {
      noticeBanner.textContent = msg;
      noticeBanner.style.display = "block";
    }
    window.egToast(msg, 4500);
  }

  if (monitoringEnabled && !exempt) {
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        showNotice("Please return to the examination window. Tab switches are noted for review.");
        reportEvent("tab_hidden", "Tab visibility changed to hidden");
      }
    });
    window.addEventListener("blur", () => {
      reportEvent("tab_hidden", "Browser window lost focus");
    });
    document.addEventListener("fullscreenchange", () => {
      if (!document.fullscreenElement) {
        showNotice("You exited fullscreen mode. This event is noted for review.");
        reportEvent("fullscreen_exit", "Fullscreen exited");
      }
    });
    ["copy", "paste", "contextmenu"].forEach((evt) => {
      document.addEventListener(evt, (e) => {
        if (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT") {
          if (evt === "contextmenu") return;
        }
        e.preventDefault();
        reportEvent("copy_paste_attempt", `${evt} action in exam UI`);
      });
    });

    if (window.screen && "isExtended" in window.screen && window.screen.isExtended) {
      reportEvent("extra_display", "Browser reported extended display");
    }
  }

  // Heartbeat every 8s (server considers absent > 15s)
  let cameraState = exempt ? "exempt" : "unknown";
  let micState = requireMic ? "unknown" : "not_required";
  async function sendHeartbeat() {
    try {
      const resp = await window.egFetch(`/exams/api/attempt/${attemptId}/heartbeat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          camera_state: cameraState,
          mic_state: micState,
          model_state: window.EG_VISION_STATE || "unavailable",
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.status === "auto_submitted") {
          window.location.href = `/exams/attempt/${attemptId}/submitted`;
        } else if (typeof data.remaining_seconds === "number") {
          remaining = data.remaining_seconds;
        }
      }
    } catch (e) { /* retry on next beat */ }
  }
  sendHeartbeat();
  setInterval(sendHeartbeat, 8000);

  // Webcam preview & transient in-memory snapshot every 5s
  async function initMedia() {
    if (!monitoringEnabled || exempt || (!requireWebcam && !requireMic)) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cameraState = "unavailable";
      if (camBadge) camBadge.textContent = "Camera unavailable (HTTPS/localhost required)";
      return;
    }
    if (requireWebcam) {
      try {
        videoStream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 }, audio: false });
        if (previewVideo) {
          previewVideo.srcObject = videoStream;
          await previewVideo.play().catch(() => {});
        }
        cameraState = "ok";
        if (camBadge) camBadge.textContent = "Camera active (preview only)";
        videoStream.getVideoTracks().forEach((t) => {
          t.addEventListener("ended", () => {
            cameraState = "stopped";
            showNotice("Your camera has been disconnected. Please check it or contact your invigilator.");
            reportEvent("device_stopped", "Camera track ended");
          });
        });

        // Low-res transient live snapshot every 5 seconds (held in memory on server)
        setInterval(() => {
          const snap = captureFrameDataUrl();
          if (snap) {
            window.egFetch(`/monitoring/api/attempt/${attemptId}/snapshot`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ image_data: snap }),
            }).catch(() => {});
          }
        }, 5000);

        if (window.egStartLocalVision && previewVideo) {
          window.egStartLocalVision(previewVideo, reportEvent);
        }
      } catch (err) {
        cameraState = "denied";
        if (camBadge) camBadge.textContent = "Camera permission denied or unavailable";
        reportEvent("device_stopped", "Camera access failed at start");
      }
    }

    // Transient local audio RMS analysis — ZERO audio bytes stored or transmitted
    if (requireMic) {
      try {
        const astream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        micState = "ok";
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const src = ctx.createMediaStreamSource(astream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        let loudSince = null;
        setInterval(() => {
          analyser.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / data.length);
          const now = Date.now();
          if (rms > 0.14) {
            if (!loudSince) loudSince = now;
            else if (now - loudSince > 4000) {
              reportEvent("sustained_speech", "Transient sound level above threshold > 4s", "audio_transient");
              loudSince = now;
            }
          } else {
            loudSince = null;
          }
        }, 500);
      } catch (err) {
        micState = "denied";
        reportEvent("device_stopped", "Microphone permission denied");
      }
    }
  }
  initMedia();
})();
