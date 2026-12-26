/* Smart ExamGuard shared client utilities: CSRF helper, theme toggle, toasts, confirms */
(function () {
  "use strict";

  const csrfMeta = document.querySelector('meta[name="csrf-token"]');
  window.EXAMGUARD_CSRF = csrfMeta ? csrfMeta.getAttribute("content") : "";

  window.egFetch = function (url, options) {
    const opts = Object.assign({ credentials: "same-origin" }, options || {});
    opts.headers = Object.assign({}, opts.headers || {});
    const method = (opts.method || "GET").toUpperCase();
    if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
      opts.headers["X-CSRFToken"] = window.EXAMGUARD_CSRF;
    }
    return fetch(url, opts);
  };

  window.egToast = function (message, durationMs) {
    let container = document.querySelector(".toast-container");
    if (!container) {
      container = document.createElement("div");
      container.className = "toast-container";
      container.setAttribute("role", "status");
      container.setAttribute("aria-live", "polite");
      document.body.appendChild(container);
    }
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), durationMs || 4200);
  };

  // Light / Dark theme toggle (persisted in localStorage)
  const storedTheme = localStorage.getItem("eg-theme");
  if (storedTheme === "dark" || storedTheme === "light") {
    document.documentElement.setAttribute("data-theme", storedTheme);
  }

  document.addEventListener("click", (e) => {
    const toggle = e.target.closest("[data-theme-toggle]");
    if (toggle) {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("eg-theme", next);
      return;
    }
    const menuBtn = e.target.closest("[data-sidebar-toggle]");
    if (menuBtn) {
      const sb = document.querySelector(".sidebar");
      if (sb) sb.classList.toggle("open");
      return;
    }
    const dismiss = e.target.closest("[data-dismiss-alert]");
    if (dismiss) {
      const box = dismiss.closest(".alert");
      if (box) box.remove();
    }
  });

  // Confirm destructive actions
  document.addEventListener("submit", (e) => {
    const msg = e.target.getAttribute("data-confirm");
    if (msg && !window.confirm(msg)) {
      e.preventDefault();
    }
  });
})();
