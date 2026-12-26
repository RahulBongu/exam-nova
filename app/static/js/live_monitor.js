/* Teacher live monitoring console: Socket.IO authorized updates + transient snapshot refresh */
(function () {
  "use strict";

  const root = document.getElementById("monitor-root");
  if (!root) return;
  const examId = Number(root.dataset.examId);
  const feedEl = document.getElementById("alert-feed");
  const statusBadge = document.getElementById("socket-status");

  function refreshStudentImg(studentId) {
    const img = document.getElementById(`snap-img-${studentId}`);
    if (!img) return;
    const url = `/monitoring/exam/${examId}/student/${studentId}/snapshot?t=${Date.now()}`;
    img.src = url;
    img.style.display = "block";
    const ph = document.getElementById(`snap-ph-${studentId}`);
    if (ph) ph.style.display = "none";
  }

  function appendAlert(ev) {
    if (!feedEl) return;
    const item = document.createElement("div");
    item.className = "feed-item";
    const sevClass = ev.severity === "high" ? "badge-bad" : ev.severity === "medium" ? "badge-warn" : "badge-info";
    const top = document.createElement("div");
    top.className = "between";
    const badge = document.createElement("span");
    badge.className = `badge ${sevClass}`;
    badge.textContent = ev.severity;
    const time = document.createElement("span");
    time.style.fontSize = "0.75rem";
    time.style.color = "#cbd5e1";
    time.textContent = new Date(ev.observed_at).toLocaleTimeString();
    top.append(badge, time);

    const title = document.createElement("div");
    title.style.fontWeight = "600";
    title.style.marginTop = "6px";
    title.style.color = "#f8fafc";
    title.textContent = ev.summary || ev.label;

    const meta = document.createElement("div");
    meta.style.fontSize = "0.8rem";
    meta.style.color = "#cbd5e1";
    meta.style.marginTop = "4px";
    meta.textContent = `${ev.student_name} · ${ev.source}`;

    const link = document.createElement("a");
    link.href = `/incidents/${ev.incident_id}`;
    link.className = "btn btn-sm monitor-btn mt-1";
    link.textContent = `Review ${ev.incident_code}`;

    item.append(top, title, meta, link);
    feedEl.prepend(item);
  }

  // Fallback polling for transient snapshots every 6s even if Socket.IO reconnects
  setInterval(() => {
    document.querySelectorAll("[data-student-id]").forEach((el) => {
      refreshStudentImg(el.dataset.studentId);
    });
  }, 6000);

  // Connect via local Socket.IO client if available, otherwise honest polling mode
  if (typeof window.io === "function") {
    const socket = window.io({ transports: ["websocket", "polling"] });
    socket.on("connect", () => {
      socket.emit("join_exam_monitor", { exam_id: examId }, (res) => {
        if (res && res.ok && statusBadge) {
          statusBadge.textContent = "Live connected";
          statusBadge.className = "badge badge-ok";
        }
      });
    });
    socket.on("disconnect", () => {
      if (statusBadge) {
        statusBadge.textContent = "Disconnected — polling fallback";
        statusBadge.className = "badge badge-warn";
      }
    });
    socket.on("monitoring_event", (ev) => {
      if (ev.exam_id === examId) appendAlert(ev);
    });
    socket.on("snapshot_updated", (info) => {
      if (info.exam_id === examId) refreshStudentImg(info.student_user_id);
    });
  } else if (statusBadge) {
    statusBadge.textContent = "HTTP refresh mode (no WS client bundle)";
    statusBadge.className = "badge badge-info";
  }

  // Live filter input for student grid
  const search = document.getElementById("monitor-search");
  if (search) {
    search.addEventListener("input", () => {
      const q = search.value.trim().toLowerCase();
      document.querySelectorAll(".cam-tile").forEach((tile) => {
        const hay = (tile.dataset.search || "").toLowerCase();
        tile.style.display = (!q || hay.includes(q)) ? "" : "none";
      });
    });
  }
})();
