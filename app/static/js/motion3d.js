/* Smart ExamGuard — Progressive-Enhancement 3D Motion & Micro-Interactions
 * Pure vanilla JS + HTML5 Canvas 2D 3D projection. Zero external dependencies, CSP-clean.
 * Automatically bypassed inside #exam-root active exams and respects prefers-reduced-motion.
 */
(function () {
  "use strict";

  var MAX_DPR = 2;
  var EASE_OUT_CSS = "cubic-bezier(0.23, 1, 0.32, 1)";

  var reducedMotionMQ = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;
  var finePointerMQ = window.matchMedia
    ? window.matchMedia("(hover: hover) and (pointer: fine)")
    : null;

  var activeCanvases = [];
  var resizeListenersBound = false;
  var themeObserverBound = false;
  var delegatesBound = false;

  function isExamActive() {
    return !!document.getElementById("exam-root");
  }

  function isReducedMotion() {
    return !!(reducedMotionMQ && reducedMotionMQ.matches);
  }

  function isFinePointer() {
    return !!(finePointerMQ && finePointerMQ.matches);
  }

  function isDarkTheme() {
    return document.documentElement.getAttribute("data-theme") === "dark";
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function easeOutCubic(t) {
    var inv = 1 - clamp(t, 0, 1);
    return 1 - inv * inv * inv;
  }

  function damp(current, target, factor, dtSec) {
    var k = 1 - Math.pow(1 - factor, clamp(dtSec * 60, 0.25, 4));
    return lerp(current, target, k);
  }

  function stripTransformTransition(el) {
    var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
    if (!cs || !cs.transitionProperty) return false;
    var props = cs.transitionProperty.split(",").map(function (s) {
      return s.trim();
    });
    if (props.indexOf("transform") === -1 && props.indexOf("all") === -1) return false;
    var kept = props.filter(function (p) {
      return p !== "transform" && p !== "all";
    });
    el.style.transitionProperty = kept.length ? kept.join(", ") : "none";
    return true;
  }

  /* ---------- 3D Math Helpers ---------- */
  function rotatePoint(p, rx, ry, rz) {
    var x = p.x;
    var y = p.y;
    var z = p.z;

    if (rx) {
      var cx = Math.cos(rx);
      var sx = Math.sin(rx);
      var y1 = y * cx - z * sx;
      var z1 = y * sx + z * cx;
      y = y1;
      z = z1;
    }

    if (ry) {
      var cy = Math.cos(ry);
      var sy = Math.sin(ry);
      var x2 = x * cy + z * sy;
      var z2 = -x * sy + z * cy;
      x = x2;
      z = z2;
    }

    if (rz) {
      var cz = Math.cos(rz);
      var sz = Math.sin(rz);
      var x3 = x * cz - y * sz;
      var y3 = x * sz + y * cz;
      x = x3;
      y = y3;
    }

    return { x: x, y: y, z: z };
  }

  function projectPoint(p, cx, cy, focal) {
    var denom = Math.max(24, focal + p.z);
    var scale = focal / denom;
    return {
      x: cx + p.x * scale,
      y: cy + p.y * scale,
      z: p.z,
      scale: scale
    };
  }

  function hexToRgba(hex, alpha) {
    var clean = hex.replace("#", "");
    if (clean.length === 3) {
      clean =
        clean.charAt(0) +
        clean.charAt(0) +
        clean.charAt(1) +
        clean.charAt(1) +
        clean.charAt(2) +
        clean.charAt(2);
    }
    var n = parseInt(clean, 16);
    var r = (n >> 16) & 255;
    var g = (n >> 8) & 255;
    var b = n & 255;
    return "rgba(" + r + "," + g + "," + b + "," + clamp(alpha, 0, 1).toFixed(3) + ")";
  }

  /* ---------- Canvas Lifecycle Helpers ---------- */
  function registerCanvasController(ctrl) {
    activeCanvases.push(ctrl);

    if (!themeObserverBound && typeof MutationObserver !== "undefined") {
      themeObserverBound = true;
      var mo = new MutationObserver(function () {
        for (var i = 0; i < activeCanvases.length; i++) {
          activeCanvases[i].onThemeChange();
        }
      });
      mo.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"]
      });
    }

    if (!resizeListenersBound) {
      resizeListenersBound = true;
      document.addEventListener("visibilitychange", function () {
        var visible = document.visibilityState !== "hidden";
        for (var i = 0; i < activeCanvases.length; i++) {
          activeCanvases[i].setVisible(visible);
        }
      });
      if (reducedMotionMQ) {
        var handleMQ = function () {
          if (isReducedMotion()) revealAllImmediate();
          for (var i = 0; i < activeCanvases.length; i++) {
            activeCanvases[i].onMotionChange();
          }
        };
        if (reducedMotionMQ.addEventListener) {
          reducedMotionMQ.addEventListener("change", handleMQ);
        } else if (reducedMotionMQ.addListener) {
          reducedMotionMQ.addListener(handleMQ);
        }
      }
    }
  }

  function observeCanvasSize(canvas, onResize) {
    if (typeof ResizeObserver !== "undefined") {
      var target = canvas.parentElement || canvas;
      var ro = new ResizeObserver(function () {
        onResize();
      });
      ro.observe(target);
    } else {
      window.addEventListener("resize", onResize, { passive: true });
    }
  }

  function observeCanvasInView(canvas, onChange) {
    if (typeof IntersectionObserver !== "undefined") {
      var io = new IntersectionObserver(
        function (entries) {
          for (var i = 0; i < entries.length; i++) {
            onChange(entries[i].isIntersecting);
          }
        },
        { threshold: 0.02 }
      );
      io.observe(canvas);
    } else {
      onChange(true);
    }
  }

  /* ---------- 1. Interactive 3D Orbital Shield & Constellation ---------- */
  function initShieldCanvas(canvas) {
    if (canvas.dataset.egMotionBound === "1") return;
    canvas.dataset.egMotionBound = "1";

    var ctx = canvas.getContext("2d");
    if (!ctx) return;

    var width = 0;
    var height = 0;
    var dpr = 1;
    var rafId = 0;
    var lastTs = 0;
    var elapsed = 0;
    var inView = true;
    var tabVisible = document.visibilityState !== "hidden";

    var targetYaw = 0;
    var targetPitch = 0;
    var currentYaw = 0;
    var currentPitch = 0;
    var maxParallax = (12 * Math.PI) / 180;

    var host = canvas.closest(".hero-stage, [data-eg-3d-host]") || canvas.parentElement || canvas;

    // Normalized shield silhouette vertices (y negative = top)
    var outerContour = [
      { x: 0, y: -1.0 },
      { x: 0.42, y: -0.84 },
      { x: 0.78, y: -0.68 },
      { x: 0.76, y: -0.1 },
      { x: 0.56, y: 0.42 },
      { x: 0.28, y: 0.76 },
      { x: 0, y: 0.96 },
      { x: -0.28, y: 0.76 },
      { x: -0.56, y: 0.42 },
      { x: -0.76, y: -0.1 },
      { x: -0.78, y: -0.68 },
      { x: -0.42, y: -0.84 }
    ];

    var innerContour = outerContour.map(function (pt) {
      return { x: pt.x * 0.68, y: pt.y * 0.68 - 0.01 };
    });

    var checkPoints = [
      { x: -0.29, y: 0.02 },
      { x: -0.07, y: 0.24 },
      { x: 0.34, y: -0.2 }
    ];

    // 3 tilted orbital rings
    var orbits = [
      { rx: 1.56, ry: 0.52, tiltX: 0.36, tiltZ: -0.34, speed: 0.24, dash: false, opacity: 0.55 },
      { rx: 1.38, ry: 0.44, tiltX: -0.54, tiltZ: 0.42, speed: -0.18, dash: true, opacity: 0.42 },
      { rx: 1.78, ry: 0.62, tiltX: 0.98, tiltZ: 0.14, speed: 0.14, dash: false, opacity: 0.26 }
    ];

    // Orbiting telemetry nodes with accurate ExamGuard domain cues
    var nodes = [
      { orbit: 0, angle: 0.35, size: 4.5, colorKey: "cobalt", label: "SET A-D" },
      { orbit: 0, angle: 2.45, size: 3.8, colorKey: "emerald", label: "LOCAL CV" },
      { orbit: 0, angle: 4.55, size: 3.5, colorKey: "electric", label: "" },
      { orbit: 1, angle: 0.95, size: 4.2, colorKey: "amber", label: "REVIEW" },
      { orbit: 1, angle: 3.15, size: 3.6, colorKey: "electric", label: "OFFLINE" },
      { orbit: 1, angle: 5.2, size: 3.2, colorKey: "cobalt", label: "" },
      { orbit: 2, angle: 0.1, size: 3.4, colorKey: "emerald", label: "AUDIT" },
      { orbit: 2, angle: 1.85, size: 3.0, colorKey: "cobalt", label: "" },
      { orbit: 2, angle: 3.65, size: 3.6, colorKey: "electric", label: "NO CLOUD" },
      { orbit: 2, angle: 5.3, size: 2.8, colorKey: "amber", label: "" }
    ];

    // Ambient spherical constellation anchors
    var anchors = [];
    var golden = Math.PI * (3 - Math.sqrt(5));
    for (var ai = 0; ai < 14; ai++) {
      var ay = 1 - (ai / 13) * 2;
      var rad = Math.sqrt(Math.max(0, 1 - ay * ay));
      var theta = golden * ai;
      var dist = 1.18 + ((ai * 37) % 10) * 0.068;
      anchors.push({
        x: Math.cos(theta) * rad * dist,
        y: ay * dist * 0.88,
        z: Math.sin(theta) * rad * dist,
        size: 1.5 + (ai % 3) * 0.55
      });
    }

    function getPalette() {
      if (isDarkTheme()) {
        return {
          cobalt: "#60a5fa",
          electric: "#3b82f6",
          emerald: "#10b981",
          amber: "#f59e0b",
          ring: "#93c5fd",
          edge: "#60a5fa",
          shieldBack: "#0f1e3a",
          shieldEdge: "#60a5fa",
          shieldFacetA: "rgba(37, 99, 235, 0.24)",
          shieldFacetB: "rgba(59, 130, 246, 0.10)",
          shieldCoreTop: "rgba(59, 130, 246, 0.30)",
          shieldCoreBot: "rgba(15, 23, 42, 0.72)",
          shieldInnerStroke: "rgba(147, 197, 253, 0.60)",
          checkStroke: "#dbeafe",
          glow: "rgba(59, 130, 246, 0.22)",
          ripple: "#60a5fa",
          label: "rgba(226, 232, 240, 0.86)",
          labelBg: "rgba(11, 18, 34, 0.78)",
          labelBorder: "rgba(148, 163, 184, 0.26)"
        };
      }
      return {
        cobalt: "#1d4ed8",
        electric: "#3b82f6",
        emerald: "#059669",
        amber: "#d97706",
        ring: "#1d4ed8",
        edge: "#2563eb",
        shieldBack: "#dbeafe",
        shieldEdge: "#1d4ed8",
        shieldFacetA: "rgba(29, 78, 216, 0.16)",
        shieldFacetB: "rgba(59, 130, 246, 0.08)",
        shieldCoreTop: "rgba(255, 255, 255, 0.92)",
        shieldCoreBot: "rgba(219, 234, 254, 0.78)",
        shieldInnerStroke: "rgba(29, 78, 216, 0.34)",
        checkStroke: "#1d4ed8",
        glow: "rgba(37, 99, 235, 0.14)",
        ripple: "#1d4ed8",
        label: "rgba(15, 23, 42, 0.84)",
        labelBg: "rgba(255, 255, 255, 0.88)",
        labelBorder: "rgba(148, 163, 184, 0.38)"
      };
    }

    function resize() {
      var rect = canvas.getBoundingClientRect();
      var w = Math.max(120, Math.round(rect.width || canvas.clientWidth || 360));
      var h = Math.max(120, Math.round(rect.height || canvas.clientHeight || 320));
      dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      width = w;
      height = h;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawFrame(elapsed);
    }

    function transformShieldPt(p, radius, zOffset, floatY, rx, ry) {
      return rotatePoint(
        {
          x: p.x * radius,
          y: p.y * radius + floatY,
          z: zOffset * radius
        },
        rx,
        ry,
        0
      );
    }

    function sampleOrbitPt(orbit, angle, radius, globalRx, globalRy, floatY) {
      var local = {
        x: Math.cos(angle) * orbit.rx * radius,
        y: Math.sin(angle) * orbit.ry * radius,
        z: Math.sin(angle) * orbit.rx * 0.42 * radius
      };
      var tilted = rotatePoint(local, orbit.tiltX, 0, orbit.tiltZ);
      tilted.y += floatY * 0.45;
      return rotatePoint(tilted, globalRx, globalRy, 0);
    }

    function drawOrbitArcs(backPass, radius, cx, cy, focal, globalRx, globalRy, floatY, pal, t) {
      var segments = 76;
      for (var oi = 0; oi < orbits.length; oi++) {
        var o = orbits[oi];
        var phase = t * o.speed * 0.12;
        ctx.save();
        if (o.dash) {
          ctx.setLineDash([4, 6]);
        }
        ctx.lineWidth = oi === 0 ? 1.35 : 1.05;

        var prev = null;
        for (var si = 0; si <= segments; si++) {
          var ang = phase + (si / segments) * Math.PI * 2;
          var p3 = sampleOrbitPt(o, ang, radius, globalRx, globalRy, floatY);
          var p2 = projectPoint(p3, cx, cy, focal);
          if (prev) {
            var avgZ = (prev.z + p3.z) * 0.5;
            var isBack = avgZ > 0;
            if (isBack === backPass) {
              var depthFade = clamp(1 - avgZ / (radius * 2.5), 0.25, 1.05);
              ctx.strokeStyle = hexToRgba(pal.ring, o.opacity * (backPass ? 0.42 : 0.92) * depthFade);
              ctx.beginPath();
              ctx.moveTo(prev.x, prev.y);
              ctx.lineTo(p2.x, p2.y);
              ctx.stroke();
            }
          }
          prev = p2;
        }
        ctx.restore();
      }
    }

    function drawShield(radius, cx, cy, focal, rx, ry, floatY, pal) {
      var backVerts = outerContour.map(function (pt) {
        return projectPoint(transformShieldPt(pt, radius, 0.2, floatY, rx, ry), cx, cy, focal);
      });
      var frontVerts = outerContour.map(function (pt) {
        return projectPoint(transformShieldPt(pt, radius, -0.1, floatY, rx, ry), cx, cy, focal);
      });
      var innerVerts = innerContour.map(function (pt) {
        return projectPoint(transformShieldPt(pt, radius, -0.18, floatY, rx, ry), cx, cy, focal);
      });
      var apex = projectPoint(
        transformShieldPt({ x: 0, y: -0.04 }, radius, -0.26, floatY, rx, ry),
        cx,
        cy,
        focal
      );

      // Ambient radial halo behind shield
      var haloGrad = ctx.createRadialGradient(cx, cy + floatY, radius * 0.1, cx, cy + floatY, radius * 1.45);
      haloGrad.addColorStop(0, pal.glow);
      haloGrad.addColorStop(1, "rgba(59, 130, 246, 0)");
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(cx, cy + floatY, radius * 1.45, 0, Math.PI * 2);
      ctx.fill();

      // Extruded side bevel edges
      ctx.strokeStyle = hexToRgba(pal.shieldEdge, 0.26);
      ctx.lineWidth = 1;
      for (var bi = 0; bi < frontVerts.length; bi++) {
        ctx.beginPath();
        ctx.moveTo(backVerts[bi].x, backVerts[bi].y);
        ctx.lineTo(frontVerts[bi].x, frontVerts[bi].y);
        ctx.stroke();
      }

      // Back rim outline
      ctx.beginPath();
      for (var b = 0; b < backVerts.length; b++) {
        if (b === 0) ctx.moveTo(backVerts[b].x, backVerts[b].y);
        else ctx.lineTo(backVerts[b].x, backVerts[b].y);
      }
      ctx.closePath();
      ctx.fillStyle = hexToRgba(pal.shieldBack, isDarkTheme() ? 0.55 : 0.45);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(pal.shieldEdge, 0.34);
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Front crystalline base plate
      var faceGrad = ctx.createLinearGradient(cx, cy - radius, cx, cy + radius);
      faceGrad.addColorStop(0, pal.shieldCoreTop);
      faceGrad.addColorStop(1, pal.shieldCoreBot);

      ctx.beginPath();
      for (var f = 0; f < frontVerts.length; f++) {
        if (f === 0) ctx.moveTo(frontVerts[f].x, frontVerts[f].y);
        else ctx.lineTo(frontVerts[f].x, frontVerts[f].y);
      }
      ctx.closePath();
      ctx.fillStyle = faceGrad;
      ctx.fill();
      ctx.strokeStyle = hexToRgba(pal.shieldEdge, isDarkTheme() ? 0.85 : 0.72);
      ctx.lineWidth = 1.65;
      ctx.stroke();

      // Subtle crystalline facets radiating from apex to inner contour
      for (var fi = 0; fi < innerVerts.length; fi++) {
        var next = (fi + 1) % innerVerts.length;
        ctx.beginPath();
        ctx.moveTo(apex.x, apex.y);
        ctx.lineTo(innerVerts[fi].x, innerVerts[fi].y);
        ctx.lineTo(innerVerts[next].x, innerVerts[next].y);
        ctx.closePath();
        ctx.fillStyle = fi % 2 === 0 ? pal.shieldFacetA : pal.shieldFacetB;
        ctx.fill();
      }

      // Inner shield ridge line
      ctx.beginPath();
      for (var ir = 0; ir < innerVerts.length; ir++) {
        if (ir === 0) ctx.moveTo(innerVerts[ir].x, innerVerts[ir].y);
        else ctx.lineTo(innerVerts[ir].x, innerVerts[ir].y);
      }
      ctx.closePath();
      ctx.strokeStyle = pal.shieldInnerStroke;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Crisp floating verification checkmark
      var ck = checkPoints.map(function (pt) {
        return projectPoint(transformShieldPt(pt, radius, -0.28, floatY, rx, ry), cx, cy, focal);
      });
      ctx.save();
      ctx.strokeStyle = pal.checkStroke;
      ctx.lineWidth = Math.max(2.6, radius * 0.072);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.shadowColor = hexToRgba(pal.electric, isDarkTheme() ? 0.55 : 0.25);
      ctx.shadowBlur = isDarkTheme() ? 14 : 6;
      ctx.beginPath();
      ctx.moveTo(ck[0].x, ck[0].y);
      ctx.lineTo(ck[1].x, ck[1].y);
      ctx.lineTo(ck[2].x, ck[2].y);
      ctx.stroke();
      ctx.restore();
    }

    function drawRipples(radius, cx, cy, floatY, pal, t) {
      if (isReducedMotion()) return;
      for (var i = 0; i < 2; i++) {
        var cycle = ((t * 0.22 + i * 0.5) % 1);
        var eased = easeOutCubic(cycle);
        var rr = radius * (0.95 + eased * 1.15);
        var alpha = (1 - eased) * (isDarkTheme() ? 0.22 : 0.16);
        ctx.strokeStyle = hexToRgba(pal.ripple, alpha);
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.arc(cx, cy + floatY, rr, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    function drawFrame(t) {
      if (width <= 0 || height <= 0) return;
      ctx.clearRect(0, 0, width, height);

      var pal = getPalette();
      var cx = width * 0.5;
      var cy = height * 0.5;
      var radius = Math.min(width, height) * 0.245;
      var focal = radius * 5.2;
      var shieldYaw = isReducedMotion() ? 0.18 : Math.sin(t * 0.42) * 0.18;
      var shieldPitch = isReducedMotion() ? -0.08 : Math.cos(t * 0.31) * 0.07 - 0.05;
      var orbitYaw = isReducedMotion() ? 0.22 : Math.sin(t * 0.28) * 0.16 + t * 0.055;
      var floatY = isReducedMotion() ? 0 : Math.sin(t * 0.9) * 4;

      var shieldRx = shieldPitch + currentPitch;
      var shieldRy = shieldYaw + currentYaw;
      var globalRx = shieldPitch + currentPitch * 0.95;
      var globalRy = orbitYaw + currentYaw * 0.95;

      // Subtle verification ripple rings behind shield
      drawRipples(radius, cx, cy, floatY, pal, t);

      // Build depth-sorted constellation items (orbit nodes + ambient anchors)
      var items = [];
      for (var ai = 0; ai < anchors.length; ai++) {
        var anc = anchors[ai];
        var ap3 = rotatePoint(
          { x: anc.x * radius, y: anc.y * radius + floatY * 0.35, z: anc.z * radius },
          globalRx * 0.7,
          globalRy * 0.8 + (isReducedMotion() ? 0 : t * 0.03),
          0
        );
        var ap2 = projectPoint(ap3, cx, cy, focal);
        items.push({
          kind: "anchor",
          p3: ap3,
          p2: ap2,
          size: anc.size
        });
      }

      for (var ni = 0; ni < nodes.length; ni++) {
        var nd = nodes[ni];
        var orb = orbits[nd.orbit];
        var nAng = nd.angle + (isReducedMotion() ? 0 : t * orb.speed);
        var np3 = sampleOrbitPt(orb, nAng, radius, globalRx, globalRy, floatY);
        var np2 = projectPoint(np3, cx, cy, focal);
        items.push({
          kind: "node",
          p3: np3,
          p2: np2,
          size: nd.size,
          color: pal[nd.colorKey] || pal.electric,
          label: nd.label
        });
      }

      // Connecting geodesic edges between close 3D nodes & anchors
      var maxDist = radius * 1.48;
      var maxDistSq = maxDist * maxDist;
      ctx.lineWidth = 0.85;
      for (var i = 0; i < items.length; i++) {
        for (var j = i + 1; j < items.length; j++) {
          var a = items[i];
          var b = items[j];
          if (a.kind === "anchor" && b.kind === "anchor") continue;
          var dx = a.p3.x - b.p3.x;
          var dy = a.p3.y - b.p3.y;
          var dz = a.p3.z - b.p3.z;
          var dSq = dx * dx + dy * dy + dz * dz;
          if (dSq < maxDistSq) {
            var ratio = 1 - Math.sqrt(dSq) / maxDist;
            var avgZ = (a.p3.z + b.p3.z) * 0.5;
            var zFade = clamp(1 - avgZ / (radius * 2.4), 0.18, 1);
            ctx.strokeStyle = hexToRgba(pal.edge, ratio * (isDarkTheme() ? 0.28 : 0.20) * zFade);
            ctx.beginPath();
            ctx.moveTo(a.p2.x, a.p2.y);
            ctx.lineTo(b.p2.x, b.p2.y);
            ctx.stroke();
          }
        }
      }

      // Back orbital arcs (behind shield)
      drawOrbitArcs(true, radius, cx, cy, focal, globalRx, globalRy, floatY, pal, t);

      // Sort items farthest first
      items.sort(function (u, v) {
        return v.p3.z - u.p3.z;
      });

      var pendingLabels = [];

      function drawItem(it) {
        var depth = clamp(1.08 - it.p3.z / (radius * 2.5), 0.32, 1.25);
        if (it.kind === "anchor") {
          ctx.fillStyle = hexToRgba(pal.ring, (isDarkTheme() ? 0.38 : 0.28) * depth);
          ctx.beginPath();
          ctx.arc(it.p2.x, it.p2.y, Math.max(1, it.size * it.p2.scale), 0, Math.PI * 2);
          ctx.fill();
          return;
        }
        var r = Math.max(2.2, it.size * it.p2.scale);
        // Subtle halo
        var halo = ctx.createRadialGradient(it.p2.x, it.p2.y, r * 0.4, it.p2.x, it.p2.y, r * 3.1);
        halo.addColorStop(0, hexToRgba(it.color, (isDarkTheme() ? 0.48 : 0.28) * depth));
        halo.addColorStop(1, hexToRgba(it.color, 0));
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(it.p2.x, it.p2.y, r * 3.1, 0, Math.PI * 2);
        ctx.fill();

        // Crisp core dot
        ctx.fillStyle = hexToRgba(it.color, clamp(0.68 + depth * 0.32, 0.55, 1));
        ctx.beginPath();
        ctx.arc(it.p2.x, it.p2.y, r, 0, Math.PI * 2);
        ctx.fill();

        // Inner highlight specular
        ctx.fillStyle = hexToRgba("#ffffff", isDarkTheme() ? 0.65 : 0.85);
        ctx.beginPath();
        ctx.arc(it.p2.x - r * 0.28, it.p2.y - r * 0.28, r * 0.32, 0, Math.PI * 2);
        ctx.fill();

        // Queue foreground node label for closest-first collision-free placement
        if (it.label && width >= 300 && it.p3.z < 0) {
          pendingLabels.push({ item: it, r: r });
        }
      }

      function rectsOverlap(a, b, gap) {
        return !(
          a.x + a.w + gap <= b.x ||
          b.x + b.w + gap <= a.x ||
          a.y + a.h + gap <= b.y ||
          b.y + b.h + gap <= a.y
        );
      }

      function drawLabels() {
        if (!pendingLabels.length) return;
        // Closest nodes win label slots first
        pendingLabels.sort(function (a, b) {
          return a.item.p3.z - b.item.p3.z;
        });

        var placedLabelRects = [];
        var shieldRect = {
          x: cx - radius * 0.8,
          y: cy + floatY - radius * 0.98,
          w: radius * 1.6,
          h: radius * 1.94
        };

        ctx.save();
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textBaseline = "middle";
        var padX = 5;
        var pillH = 16;

        for (var li = 0; li < pendingLabels.length; li++) {
          var entry = pendingLabels[li];
          var it = entry.item;
          var r = entry.r;
          var tw = ctx.measureText(it.label).width;
          var pillW = tw + padX * 2;
          // Anchor outward away from shield center so left-side pills never cross the rim
          var lx = it.p2.x < cx
            ? clamp(it.p2.x - r - 6 - pillW, 8, width - pillW - 8)
            : clamp(it.p2.x + r + 6, 8, width - pillW - 8);
          var ly = clamp(it.p2.y - pillH * 0.5, 8, height - pillH - 8);
          var rect = { x: lx, y: ly, w: pillW, h: pillH };

          if (rectsOverlap(rect, shieldRect, 6)) continue;

          var collides = false;
          for (var pi = 0; pi < placedLabelRects.length; pi++) {
            if (rectsOverlap(rect, placedLabelRects[pi], 6)) {
              collides = true;
              break;
            }
          }
          if (collides) continue;

          placedLabelRects.push(rect);
          ctx.globalAlpha = clamp((1 - it.p3.z / (radius * 1.45)) * 0.92, 0.45, 0.95);
          ctx.fillStyle = pal.labelBg;
          ctx.strokeStyle = pal.labelBorder;
          ctx.lineWidth = 1;
          ctx.beginPath();
          if (ctx.roundRect) {
            ctx.roundRect(lx, ly, pillW, pillH, 4);
          } else {
            ctx.rect(lx, ly, pillW, pillH);
          }
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = pal.label;
          ctx.fillText(it.label, lx + padX, ly + pillH * 0.5 + 0.5);
        }
        ctx.restore();
      }

      // Draw back items (z >= 0)
      for (var bi = 0; bi < items.length; bi++) {
        if (items[bi].p3.z >= 0) drawItem(items[bi]);
      }

      // Centerpiece 3D shield (sways gently facing viewer — never flips backwards)
      drawShield(radius, cx, cy, focal, shieldRx, shieldRy, floatY, pal);

      // Front orbital arcs (in front of shield)
      drawOrbitArcs(false, radius, cx, cy, focal, globalRx, globalRy, floatY, pal, t);

      // Draw front items (z < 0)
      for (var fi = 0; fi < items.length; fi++) {
        if (items[fi].p3.z < 0) drawItem(items[fi]);
      }

      // Draw collision-free foreground telemetry labels above everything
      drawLabels();
    }

    function stopLoop() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function tick(ts) {
      if (!inView || !tabVisible || isReducedMotion()) {
        rafId = 0;
        return;
      }
      if (!lastTs) lastTs = ts;
      var dt = Math.min((ts - lastTs) / 1000, 0.05);
      lastTs = ts;
      elapsed += dt;

      currentYaw = damp(currentYaw, targetYaw, 0.08, dt);
      currentPitch = damp(currentPitch, targetPitch, 0.08, dt);

      drawFrame(elapsed);
      rafId = requestAnimationFrame(tick);
    }

    function startLoop() {
      if (rafId || !inView || !tabVisible || isReducedMotion()) return;
      lastTs = 0;
      rafId = requestAnimationFrame(tick);
    }

    if (isFinePointer()) {
      host.addEventListener(
        "pointermove",
        function (e) {
          if (isReducedMotion()) return;
          var rect = host.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          var nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
          var ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
          targetYaw = clamp(nx, -1, 1) * maxParallax;
          targetPitch = clamp(-ny, -1, 1) * maxParallax;
        },
        { passive: true }
      );

      host.addEventListener(
        "pointerleave",
        function () {
          targetYaw = 0;
          targetPitch = 0;
        },
        { passive: true }
      );
    }

    observeCanvasSize(canvas, resize);
    observeCanvasInView(canvas, function (vis) {
      inView = vis;
      if (vis) startLoop();
      else stopLoop();
    });

    registerCanvasController({
      onThemeChange: function () {
        drawFrame(elapsed);
      },
      setVisible: function (vis) {
        tabVisible = vis;
        if (vis) startLoop();
        else stopLoop();
      },
      onMotionChange: function () {
        if (isReducedMotion()) {
          stopLoop();
          targetYaw = 0;
          targetPitch = 0;
          currentYaw = 0;
          currentPitch = 0;
          drawFrame(elapsed);
        } else {
          startLoop();
        }
      }
    });

    resize();
    startLoop();
  }

  /* ---------- 2. Subtle Ambient 3D Particle/Node Mesh ---------- */
  function initAmbientCanvas(canvas) {
    if (canvas.dataset.egMotionBound === "1") return;
    canvas.dataset.egMotionBound = "1";

    var ctx = canvas.getContext("2d");
    if (!ctx) return;

    var width = 0;
    var height = 0;
    var dpr = 1;
    var rafId = 0;
    var lastTs = 0;
    var inView = true;
    var tabVisible = document.visibilityState !== "hidden";
    var points = [];
    var pointerX = 0;
    var pointerY = 0;
    var curPX = 0;
    var curPY = 0;

    function seedPoints(w, h) {
      var area = w * h;
      var count = clamp(Math.round(area / 32000), 18, 42);
      points = [];
      for (var i = 0; i < count; i++) {
        // Deterministic quasi-random distribution so layout looks composed immediately
        var s1 = Math.sin((i + 1) * 12.9898) * 43758.5453;
        var s2 = Math.sin((i + 1) * 78.233) * 19413.214;
        var s3 = Math.sin((i + 1) * 39.425) * 28471.819;
        var fx = s1 - Math.floor(s1);
        var fy = s2 - Math.floor(s2);
        var fz = s3 - Math.floor(s3);
        points.push({
          x: (fx - 0.5) * w * 1.05,
          y: (fy - 0.5) * h * 1.05,
          z: (fz - 0.5) * 260,
          vx: (fx - 0.5) * 9,
          vy: (fy - 0.5) * 7,
          size: 1.4 + (i % 3) * 0.65,
          accent: i % 7 === 0 ? "emerald" : "cobalt"
        });
      }
    }

    function resize() {
      var rect = canvas.getBoundingClientRect();
      var w = Math.max(120, Math.round(rect.width || window.innerWidth));
      var h = Math.max(120, Math.round(rect.height || window.innerHeight));
      var needsSeed = points.length === 0 || Math.abs(w - width) > 120 || Math.abs(h - height) > 120;
      width = w;
      height = h;
      dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (needsSeed) seedPoints(w, h);
      drawFrame();
    }

    function drawFrame() {
      if (width <= 0 || height <= 0) return;
      ctx.clearRect(0, 0, width, height);

      var dark = isDarkTheme();
      var dotCobalt = dark ? "#60a5fa" : "#1d4ed8";
      var dotEmerald = dark ? "#34d399" : "#059669";
      var edgeHex = dark ? "#60a5fa" : "#3b82f6";
      var dotAlphaBase = dark ? 0.34 : 0.22;
      var edgeAlphaBase = dark ? 0.11 : 0.08;
      var cx = width * 0.5 + curPX;
      var cy = height * 0.5 + curPY;
      var focal = 640;

      var projected = new Array(points.length);
      for (var i = 0; i < points.length; i++) {
        var pt = points[i];
        var p = projectPoint(pt, cx, cy, focal);
        projected[i] = p;
      }

      var linkDist = Math.min(180, Math.max(115, width * 0.15));
      var linkDistSq = linkDist * linkDist;
      ctx.lineWidth = 0.8;
      for (var a = 0; a < points.length; a++) {
        for (var b = a + 1; b < points.length; b++) {
          var dx = projected[a].x - projected[b].x;
          var dy = projected[a].y - projected[b].y;
          var dSq = dx * dx + dy * dy;
          if (dSq < linkDistSq) {
            var fade = 1 - Math.sqrt(dSq) / linkDist;
            ctx.strokeStyle = hexToRgba(edgeHex, edgeAlphaBase * fade);
            ctx.beginPath();
            ctx.moveTo(projected[a].x, projected[a].y);
            ctx.lineTo(projected[b].x, projected[b].y);
            ctx.stroke();
          }
        }
      }

      for (var k = 0; k < points.length; k++) {
        var pr = projected[k];
        var depthFade = clamp(1.05 - (points[k].z + 130) / 360, 0.35, 1);
        var col = points[k].accent === "emerald" ? dotEmerald : dotCobalt;
        ctx.fillStyle = hexToRgba(col, dotAlphaBase * depthFade);
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, Math.max(1, points[k].size * pr.scale), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function stopLoop() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function tick(ts) {
      if (!inView || !tabVisible || isReducedMotion()) {
        rafId = 0;
        return;
      }
      if (!lastTs) lastTs = ts;
      var dt = Math.min((ts - lastTs) / 1000, 0.05);
      lastTs = ts;

      var halfW = width * 0.56;
      var halfH = height * 0.56;
      for (var i = 0; i < points.length; i++) {
        var p = points[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.x < -halfW) p.x = halfW;
        else if (p.x > halfW) p.x = -halfW;
        if (p.y < -halfH) p.y = halfH;
        else if (p.y > halfH) p.y = -halfH;
      }

      curPX = damp(curPX, pointerX, 0.04, dt);
      curPY = damp(curPY, pointerY, 0.04, dt);

      drawFrame();
      rafId = requestAnimationFrame(tick);
    }

    function startLoop() {
      if (rafId || !inView || !tabVisible || isReducedMotion()) return;
      lastTs = 0;
      rafId = requestAnimationFrame(tick);
    }

    if (isFinePointer()) {
      window.addEventListener(
        "pointermove",
        function (e) {
          if (isReducedMotion()) return;
          pointerX = ((e.clientX / Math.max(1, window.innerWidth)) - 0.5) * -16;
          pointerY = ((e.clientY / Math.max(1, window.innerHeight)) - 0.5) * -12;
        },
        { passive: true }
      );
    }

    observeCanvasSize(canvas, resize);
    observeCanvasInView(canvas, function (vis) {
      inView = vis;
      if (vis) startLoop();
      else stopLoop();
    });

    registerCanvasController({
      onThemeChange: drawFrame,
      setVisible: function (vis) {
        tabVisible = vis;
        if (vis) startLoop();
        else stopLoop();
      },
      onMotionChange: function () {
        if (isReducedMotion()) {
          stopLoop();
          curPX = 0;
          curPY = 0;
          drawFrame();
        } else {
          startLoop();
        }
      }
    });

    resize();
    startLoop();
  }

  /* ---------- 3. Multi-plane 3D Perspective Card Tilt ---------- */
  function initTiltCard(el) {
    if (el.dataset.egMotionBound === "1") return;
    el.dataset.egMotionBound = "1";
    if (!isFinePointer() || isReducedMotion()) return;

    var inner = null;
    for (var i = 0; i < el.children.length; i++) {
      if (el.children[i].classList && el.children[i].classList.contains("tilt-inner")) {
        inner = el.children[i];
        break;
      }
    }
    var targetEl = inner || el;
    var needsPerspective = targetEl === el;
    var maxDeg = parseFloat(el.getAttribute("data-tilt-max") || "6");
    if (!isFinite(maxDeg) || maxDeg <= 0) maxDeg = 6;
    maxDeg = clamp(maxDeg, 1, 10);

    var curRX = 0;
    var curRY = 0;
    var tgtRX = 0;
    var tgtRY = 0;
    var rafId = 0;
    var lastTs = 0;
    var hovering = false;
    var strippedTransition = false;

    function applyTransform() {
      var prefix = needsPerspective ? "perspective(1000px) " : "";
      targetEl.style.transform =
        prefix +
        "rotateX(" +
        curRX.toFixed(3) +
        "deg) rotateY(" +
        curRY.toFixed(3) +
        "deg)";
    }

    function step(ts) {
      if (isReducedMotion()) {
        targetEl.style.transform = "";
        targetEl.style.willChange = "";
        if (strippedTransition) {
          targetEl.style.transitionProperty = "";
          strippedTransition = false;
        }
        rafId = 0;
        return;
      }
      if (!lastTs) lastTs = ts;
      var dt = Math.min((ts - lastTs) / 1000, 0.05);
      lastTs = ts;

      curRX = damp(curRX, tgtRX, 0.14, dt);
      curRY = damp(curRY, tgtRY, 0.14, dt);
      applyTransform();

      var settled =
        Math.abs(curRX - tgtRX) < 0.02 && Math.abs(curRY - tgtRY) < 0.02;
      if (settled) {
        curRX = tgtRX;
        curRY = tgtRY;
        if (!hovering && curRX === 0 && curRY === 0) {
          targetEl.style.transform = "";
          targetEl.style.willChange = "";
          if (strippedTransition) {
            targetEl.style.transitionProperty = "";
            strippedTransition = false;
          }
        } else {
          applyTransform();
        }
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(step);
    }

    function schedule() {
      if (!rafId) {
        lastTs = 0;
        if (!strippedTransition) {
          strippedTransition = stripTransformTransition(targetEl);
        }
        targetEl.style.willChange = "transform";
        rafId = requestAnimationFrame(step);
      }
    }

    el.addEventListener(
      "pointermove",
      function (e) {
        if (isReducedMotion()) return;
        hovering = true;
        var rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        var px = clamp((e.clientX - rect.left) / rect.width, 0, 1);
        var py = clamp((e.clientY - rect.top) / rect.height, 0, 1);
        var pctX = (px * 100).toFixed(2) + "%";
        var pctY = (py * 100).toFixed(2) + "%";
        el.style.setProperty("--mx", pctX);
        el.style.setProperty("--my", pctY);
        if (inner) {
          inner.style.setProperty("--mx", pctX);
          inner.style.setProperty("--my", pctY);
        }
        tgtRY = (px - 0.5) * 2 * maxDeg;
        tgtRX = (0.5 - py) * 2 * maxDeg;
        schedule();
      },
      { passive: true }
    );

    function resetTilt() {
      hovering = false;
      tgtRX = 0;
      tgtRY = 0;
      schedule();
    }

    el.addEventListener("pointerleave", resetTilt, { passive: true });
    el.addEventListener("pointercancel", resetTilt, { passive: true });
  }

  /* ---------- 4. Border Spotlight Tracker ---------- */
  function initSpotlight(el) {
    if (el.hasAttribute("data-tilt-3d")) return; // handled in tilt handler
    if (el.dataset.egSpotlightBound === "1") return;
    el.dataset.egSpotlightBound = "1";
    if (!isFinePointer()) return;

    var rafId = 0;
    var lastX = "50%";
    var lastY = "50%";

    el.addEventListener(
      "pointermove",
      function (e) {
        var rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        lastX = (clamp((e.clientX - rect.left) / rect.width, 0, 1) * 100).toFixed(2) + "%";
        lastY = (clamp((e.clientY - rect.top) / rect.height, 0, 1) * 100).toFixed(2) + "%";
        if (!rafId) {
          rafId = requestAnimationFrame(function () {
            el.style.setProperty("--mx", lastX);
            el.style.setProperty("--my", lastY);
            rafId = 0;
          });
        }
      },
      { passive: true }
    );
  }

  /* ---------- 5. Animated Number Ticker ---------- */
  function formatNumber(val, decimals, prefix, suffix) {
    var fixed = decimals > 0 ? val.toFixed(decimals) : String(Math.round(val));
    return (prefix || "") + fixed + (suffix || "");
  }

  function initCountups() {
    var els = document.querySelectorAll("[data-countup]");
    if (!els.length) return;

    function runCountup(el) {
      if (el.dataset.egCounted === "1") return;
      el.dataset.egCounted = "1";

      var raw = el.getAttribute("data-countup");
      var textFallback = (el.textContent || "").trim();
      var source = raw !== null && raw.trim() !== "" ? raw.trim() : textFallback;
      var parsed = parseFloat(source.replace(/[^0-9.\-]/g, ""));
      if (!isFinite(parsed)) return;

      var prefix = el.getAttribute("data-prefix") || "";
      var suffix = el.getAttribute("data-suffix") || "";
      var decAttr = el.getAttribute("data-decimals");
      var decimals = 0;
      if (decAttr !== null && decAttr !== "") {
        decimals = clamp(parseInt(decAttr, 10) || 0, 0, 4);
      } else if (source.indexOf(".") !== -1) {
        decimals = clamp((source.split(".")[1] || "").replace(/[^0-9]/g, "").length, 0, 3);
      }

      var duration = parseInt(el.getAttribute("data-duration") || "700", 10);
      if (!isFinite(duration) || duration <= 0) duration = 700;
      el.style.fontVariantNumeric = "tabular-nums";

      if (isReducedMotion() || isExamActive()) {
        el.textContent = formatNumber(parsed, decimals, prefix, suffix);
        return;
      }

      var startTs = 0;
      function frame(ts) {
        if (!startTs) startTs = ts;
        var p = clamp((ts - startTs) / duration, 0, 1);
        var val = parsed * easeOutCubic(p);
        el.textContent = formatNumber(val, decimals, prefix, suffix);
        if (p < 1) {
          requestAnimationFrame(frame);
        } else {
          el.textContent = formatNumber(parsed, decimals, prefix, suffix);
        }
      }
      requestAnimationFrame(frame);
    }

    if (typeof IntersectionObserver === "undefined" || isReducedMotion()) {
      for (var i = 0; i < els.length; i++) runCountup(els[i]);
      return;
    }

    var io = new IntersectionObserver(
      function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) {
            runCountup(entries[i].target);
            io.unobserve(entries[i].target);
          }
        }
      },
      { threshold: 0.15 }
    );

    for (var j = 0; j < els.length; j++) {
      if (els[j].dataset.egCounted === "1") continue;
      io.observe(els[j]);
    }
  }

  /* ---------- 6. Circular SVG Progress Rings ---------- */
  function initProgressRings() {
    var nodes = document.querySelectorAll("[data-ring-progress]");
    if (!nodes.length) return;

    function animateRing(node) {
      if (node.dataset.egRingDone === "1") return;
      node.dataset.egRingDone = "1";

      var raw = parseFloat(node.getAttribute("data-ring-progress") || "0");
      var pct = isFinite(raw) ? clamp(raw, 0, 100) : 0;

      var circle = null;
      if (node.tagName && node.tagName.toLowerCase() === "circle") {
        circle = node;
      } else {
        circle = node.querySelector("circle[data-ring-bar]");
        if (!circle) {
          var circles = node.querySelectorAll("circle");
          circle = circles.length ? circles[circles.length - 1] : null;
        }
      }
      if (!circle) return;

      var r = parseFloat(circle.getAttribute("r") || "0");
      var circumference = r > 0 ? 2 * Math.PI * r : 0;
      if (!circumference && typeof circle.getTotalLength === "function") {
        try {
          circumference = circle.getTotalLength();
        } catch (_err) {
          circumference = 0;
        }
      }
      if (!circumference) return;

      var targetOffset = circumference * (1 - pct / 100);
      circle.style.strokeDasharray = circumference.toFixed(2);

      if (isReducedMotion() || isExamActive()) {
        circle.style.strokeDashoffset = targetOffset.toFixed(2);
        return;
      }

      circle.style.transition = "none";
      circle.style.strokeDashoffset = circumference.toFixed(2);
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          circle.style.transition = "stroke-dashoffset 700ms cubic-bezier(0.22, 1, 0.36, 1)";
          circle.style.strokeDashoffset = targetOffset.toFixed(2);
        });
      });
    }

    if (typeof IntersectionObserver === "undefined" || isReducedMotion()) {
      for (var i = 0; i < nodes.length; i++) animateRing(nodes[i]);
      return;
    }

    var io = new IntersectionObserver(
      function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) {
            animateRing(entries[i].target);
            io.unobserve(entries[i].target);
          }
        }
      },
      { threshold: 0.1 }
    );

    for (var j = 0; j < nodes.length; j++) {
      if (nodes[j].dataset.egRingDone === "1") continue;
      io.observe(nodes[j]);
    }
  }

  /* ---------- 7. Scroll Reveal ---------- */
  function revealElement(el) {
    if (el.classList.contains("is-visible")) return;
    var delay = parseInt(el.getAttribute("data-reveal-delay") || "0", 10);
    // Index values 1..10 are staggered by CSS transition-delay in motion3d.css
    if (isFinite(delay) && delay > 10 && !isReducedMotion()) {
      var clampedDelay = clamp(delay, 0, 480);
      setTimeout(function () {
        el.classList.add("is-visible");
      }, clampedDelay);
    } else {
      el.classList.add("is-visible");
    }
  }

  function revealAllImmediate() {
    var els = document.querySelectorAll("[data-reveal]");
    for (var i = 0; i < els.length; i++) {
      els[i].classList.add("is-visible");
    }
  }

  function initScrollReveal() {
    var els = document.querySelectorAll("[data-reveal]");
    if (!els.length) return;

    if (typeof IntersectionObserver === "undefined" || isReducedMotion() || isExamActive()) {
      revealAllImmediate();
      return;
    }

    var vh = window.innerHeight || document.documentElement.clientHeight || 800;
    var io = new IntersectionObserver(
      function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) {
            revealElement(entries[i].target);
            io.unobserve(entries[i].target);
          }
        }
      },
      { threshold: 0.06, rootMargin: "0px 0px -20px 0px" }
    );

    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.dataset.egRevealBound === "1") continue;
      el.dataset.egRevealBound = "1";
      var rect = el.getBoundingClientRect();
      if (rect.top < vh + 32) {
        revealElement(el);
      } else {
        io.observe(el);
      }
    }

    // Safety fallback so nothing can ever stay stuck invisible
    setTimeout(function () {
      var pending = document.querySelectorAll("[data-reveal]:not(.is-visible)");
      for (var k = 0; k < pending.length; k++) {
        pending[k].classList.add("is-visible");
      }
    }, 1800);
  }

  /* ---------- 8. Magnetic Button Micro-Physics ---------- */
  function initMagnetic(el) {
    if (el.dataset.egMotionBound === "1") return;
    el.dataset.egMotionBound = "1";
    if (!isFinePointer() || isReducedMotion()) return;

    var maxPull = parseFloat(el.getAttribute("data-magnetic-strength") || "4");
    if (!isFinite(maxPull) || maxPull <= 0) maxPull = 4;
    maxPull = clamp(maxPull, 1, 8);

    var curX = 0;
    var curY = 0;
    var tgtX = 0;
    var tgtY = 0;
    var rafId = 0;
    var lastTs = 0;
    var inside = false;
    var pressed = false;
    var strippedTransition = false;

    function step(ts) {
      if (isReducedMotion()) {
        el.style.transform = "";
        if (strippedTransition) {
          el.style.transitionProperty = "";
          strippedTransition = false;
        }
        rafId = 0;
        return;
      }
      if (!lastTs) lastTs = ts;
      var dt = Math.min((ts - lastTs) / 1000, 0.05);
      lastTs = ts;

      var effX = pressed ? tgtX * 0.25 : tgtX;
      var effY = pressed ? tgtY * 0.25 + 1 : tgtY;
      curX = damp(curX, effX, pressed ? 0.35 : 0.18, dt);
      curY = damp(curY, effY, pressed ? 0.35 : 0.18, dt);

      if (!inside && !pressed && Math.abs(curX) < 0.04 && Math.abs(curY) < 0.04) {
        curX = 0;
        curY = 0;
        el.style.transform = "";
        if (strippedTransition) {
          el.style.transitionProperty = "";
          strippedTransition = false;
        }
        rafId = 0;
        return;
      }
      el.style.transform = "translate3d(" + curX.toFixed(2) + "px, " + curY.toFixed(2) + "px, 0)";
      rafId = requestAnimationFrame(step);
    }

    function schedule() {
      if (!rafId) {
        lastTs = 0;
        if (!strippedTransition) {
          strippedTransition = stripTransformTransition(el);
        }
        rafId = requestAnimationFrame(step);
      }
    }

    el.addEventListener(
      "pointermove",
      function (e) {
        if (isReducedMotion()) return;
        inside = true;
        var rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        var nx = clamp((e.clientX - (rect.left + rect.width * 0.5)) / (rect.width * 0.5), -1, 1);
        var ny = clamp((e.clientY - (rect.top + rect.height * 0.5)) / (rect.height * 0.5), -1, 1);
        tgtX = nx * maxPull;
        tgtY = ny * maxPull;
        schedule();
      },
      { passive: true }
    );

    el.addEventListener(
      "pointerdown",
      function () {
        if (isReducedMotion()) return;
        pressed = true;
        schedule();
      },
      { passive: true }
    );

    el.addEventListener(
      "pointerup",
      function () {
        pressed = false;
        schedule();
      },
      { passive: true }
    );

    function reset() {
      inside = false;
      pressed = false;
      tgtX = 0;
      tgtY = 0;
      schedule();
    }

    el.addEventListener("pointerleave", reset, { passive: true });
    el.addEventListener("pointercancel", reset, { passive: true });
  }

  /* ---------- 9a. Sliding Role-Tab Indicator ---------- */
  function initRoleIndicators() {
    var groups = document.querySelectorAll(".role-tabs");
    for (var i = 0; i < groups.length; i++) {
      bindRoleGroup(groups[i]);
    }
  }

  function bindRoleGroup(group) {
    var indicator = group.querySelector("[data-role-indicator]");
    if (!indicator || group.dataset.egRoleBound === "1") return;
    group.dataset.egRoleBound = "1";

    function positionIndicator(tab, animate) {
      if (!tab) return;
      // Anchor indicator at (0,0) so offsetLeft/offsetTop never double-count CSS inset padding
      indicator.style.left = "0";
      indicator.style.top = "0";
      indicator.style.bottom = "auto";
      var x = tab.offsetLeft;
      var y = tab.offsetTop;
      var w = tab.offsetWidth;
      var h = tab.offsetHeight;
      if (!animate || isReducedMotion()) {
        indicator.style.transition = "none";
      } else {
        indicator.style.transition =
          "transform 240ms " + EASE_OUT_CSS + ", width 240ms " + EASE_OUT_CSS + ", height 240ms " + EASE_OUT_CSS;
      }
      indicator.style.width = w + "px";
      indicator.style.height = h + "px";
      indicator.style.transform = "translate3d(" + x + "px, " + y + "px, 0)";
      indicator.style.opacity = "1";
    }

    var activeTab = group.querySelector(".role-tab.active") || group.querySelector(".role-tab");
    if (activeTab) {
      positionIndicator(activeTab, false);
    }

    var tabs = group.querySelectorAll(".role-tab");
    for (var t = 0; t < tabs.length; t++) {
      tabs[t].addEventListener("click", function (e) {
        var clicked = e.currentTarget;
        for (var j = 0; j < tabs.length; j++) {
          tabs[j].classList.remove("active");
        }
        clicked.classList.add("active");
        positionIndicator(clicked, true);
      });
    }

    if (typeof ResizeObserver !== "undefined") {
      var ro = new ResizeObserver(function () {
        var current = group.querySelector(".role-tab.active") || group.querySelector(".role-tab");
        positionIndicator(current, false);
      });
      ro.observe(group);
    } else {
      window.addEventListener(
        "resize",
        function () {
          var current = group.querySelector(".role-tab.active") || group.querySelector(".role-tab");
          positionIndicator(current, false);
        },
        { passive: true }
      );
    }
  }

  /* ---------- 9b. Isometric Seating Toggle ---------- */
  function bindGlobalDelegates() {
    if (delegatesBound) return;
    delegatesBound = true;

    document.addEventListener("click", function (e) {
      var toggle = e.target.closest ? e.target.closest("[data-toggle-iso-seats]") : null;
      if (!toggle) return;

      var selector = (toggle.getAttribute("data-toggle-iso-seats") || "").trim();
      var target = null;
      if (selector && selector !== "true" && selector !== "1") {
        try {
          target = document.querySelector(selector);
        } catch (_err) {
          target = null;
        }
      }
      if (!target) {
        var scope = toggle.closest(".panel, section, main") || document;
        target = scope.querySelector(".seat-grid") || document.querySelector(".seat-grid");
      }
      if (!target) return;

      var enabled = target.classList.toggle("iso-3d");
      toggle.setAttribute("aria-pressed", enabled ? "true" : "false");
      toggle.classList.toggle("is-active", enabled);

      var flatLabel = toggle.getAttribute("data-label-flat");
      var isoLabel = toggle.getAttribute("data-label-iso");
      if (flatLabel && isoLabel) {
        var span = toggle.querySelector("[data-toggle-label]") || toggle;
        span.textContent = enabled ? isoLabel : flatLabel;
      }
    });
  }

  /* ---------- Bootstrap ---------- */
  function init() {
    // Always keep interactive non-motion toggle working safely outside exams
    if (isExamActive()) {
      revealAllImmediate();
      return;
    }

    bindGlobalDelegates();
    initRoleIndicators();
    initScrollReveal();
    initCountups();
    initProgressRings();

    var shieldCanvases = document.querySelectorAll("canvas[data-eg-3d-shield]");
    for (var s = 0; s < shieldCanvases.length; s++) {
      initShieldCanvas(shieldCanvases[s]);
    }

    var ambientCanvases = document.querySelectorAll("canvas[data-eg-ambient-canvas]");
    for (var a = 0; a < ambientCanvases.length; a++) {
      initAmbientCanvas(ambientCanvases[a]);
    }

    var tiltEls = document.querySelectorAll("[data-tilt-3d]");
    for (var t = 0; t < tiltEls.length; t++) {
      initTiltCard(tiltEls[t]);
    }

    var spotEls = document.querySelectorAll("[data-spotlight]");
    for (var p = 0; p < spotEls.length; p++) {
      initSpotlight(spotEls[p]);
    }

    var magEls = document.querySelectorAll("[data-magnetic]");
    for (var m = 0; m < magEls.length; m++) {
      initMagnetic(magEls[m]);
    }
  }

  window.ExamGuardMotion = {
    init: init,
    refresh: init,
    isReducedMotion: isReducedMotion
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
