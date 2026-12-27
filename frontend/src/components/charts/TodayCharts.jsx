import { useState } from "react";

export function WeeklyAttendanceChart({ items = [] }) {
  const [hovered, setHovered] = useState(null);

  if (!items || items.length === 0) {
    return (
      <div className="chart-empty" role="status">
        No attendance sessions recorded yet. Check-ins will appear here as exams run.
      </div>
    );
  }

  const width = 600;
  const height = 204;
  const plotLeft = 46;
  const plotRight = 584;
  const plotTop = 30;
  const plotBottom = 172;
  const plotHeight = plotBottom - plotTop;

  const peakIndex = items.reduce(
    (best, item, idx) => (Number(item.rate || 0) > Number(items[best]?.rate || 0) ? idx : best),
    0
  );

  const slotWidth = (plotRight - plotLeft) / Math.max(1, items.length);
  const barWidth = Math.min(50, Math.max(24, slotWidth * 0.58));

  const activeItem = hovered !== null ? items[hovered] : items[peakIndex];
  const activeIdx = hovered !== null ? hovered : peakIndex;
  const activeCx = plotLeft + slotWidth * activeIdx + slotWidth / 2;
  const activeRate = Math.max(0, Math.min(100, Number(activeItem?.rate || 0)));
  const activeBarTop = plotBottom - (activeRate / 100) * plotHeight;
  const badgeX = Math.max(plotLeft + 2, Math.min(plotRight - 64, activeCx - 31));
  const badgeY = Math.max(4, activeBarTop - 28);

  return (
    <div style={{ position: "relative" }}>
      <p className="chart-summary-sr">
        Weekly attendance across {items.length} recent exam dates:{" "}
        {items.map((it) => `${it.short_label} ${it.rate}% (${it.present} of ${it.expected})`).join(", ")}.
      </p>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        height={height}
        role="img"
        aria-label="Weekly attendance striped bar chart"
        onMouseLeave={() => setHovered(null)}
      >
        <defs>
          <pattern
            id="v4LimeStripe"
            width="10"
            height="10"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(40)"
          >
            <rect width="10" height="10" fill="#9BE36A" />
            <line x1="0" y1="0" x2="0" y2="10" stroke="#76C24A" strokeWidth="3" />
          </pattern>
          <pattern
            id="v4TealStripe"
            width="10"
            height="10"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(40)"
          >
            <rect width="10" height="10" fill="#14433D" />
            <line x1="0" y1="0" x2="0" y2="10" stroke="#24635A" strokeWidth="3" />
          </pattern>
        </defs>

        <g stroke="currentColor" strokeOpacity="0.12" strokeWidth="1">
          {[100, 75, 50, 25].map((pct) => {
            const y = plotBottom - (pct / 100) * plotHeight;
            return <line key={pct} x1={plotLeft} y1={y} x2={plotRight} y2={y} />;
          })}
          <line x1={plotLeft} y1={plotBottom} x2={plotRight} y2={plotBottom} strokeOpacity="0.28" />
        </g>

        <g fontSize="11" fill="var(--muted)" fontFamily="var(--font-sans)">
          {[100, 75, 50, 25, 0].map((pct) => {
            const y = plotBottom - (pct / 100) * plotHeight + 4;
            return (
              <text key={pct} x={plotLeft - 8} y={y} textAnchor="end">
                {pct}%
              </text>
            );
          })}
        </g>

        <g>
          {items.map((item, idx) => {
            const pct = Math.max(0, Math.min(100, Number(item.rate || 0)));
            const h = Math.max(6, (pct / 100) * plotHeight);
            const cx = plotLeft + slotWidth * idx + slotWidth / 2;
            const x = cx - barWidth / 2;
            const y = plotBottom - h;
            const isPeak = idx === peakIndex;
            const isHighlighted = hovered === idx;

            return (
              <g
                key={item.exam_date}
                tabIndex={0}
                role="graphics-symbol"
                aria-label={`${item.short_label}: ${item.present} of ${item.expected} present (${pct}%)`}
                onMouseEnter={() => setHovered(idx)}
                onFocus={() => setHovered(idx)}
                onBlur={() => setHovered(null)}
                style={{ cursor: "pointer", outline: "none" }}
              >
                <rect
                  className="chart-bar-draw"
                  x={x}
                  y={y}
                  width={barWidth}
                  height={h}
                  rx="10"
                  fill={isPeak || isHighlighted ? "url(#v4TealStripe)" : "url(#v4LimeStripe)"}
                  style={{
                    transformOrigin: `${cx}px ${plotBottom}px`,
                    animationDelay: `${idx * 25}ms`,
                  }}
                />
                <text
                  x={cx}
                  y={192}
                  textAnchor="middle"
                  fontSize="11.5"
                  fontWeight={isPeak || isHighlighted ? "700" : "600"}
                  fill={isPeak || isHighlighted ? "var(--ink)" : "var(--muted)"}
                >
                  {item.short_label}
                </text>
              </g>
            );
          })}
        </g>

        {activeItem && (
          <g pointerEvents="none">
            <rect x={badgeX} y={badgeY} width="62" height="22" rx="11" fill="#14433D" />
            <text
              x={badgeX + 31}
              y={badgeY + 15}
              textAnchor="middle"
              fontSize="11"
              fontWeight="700"
              fill="#FFFFFF"
            >
              {Math.round(activeRate)}%
            </text>
          </g>
        )}
      </svg>
      {activeItem && (
        <p style={{ margin: "2px 0 0", fontSize: 12, color: "var(--muted)", textAlign: "right" }}>
          {activeItem.short_label}: {activeItem.present} of {activeItem.expected} present ({activeItem.qr_count} QR, {activeItem.manual_count} manual)
        </p>
      )}
    </div>
  );
}

export function AttendanceGaugeChart({
  points = [],
  qrCount = 0,
  manualCount = 0,
  remaining = 0,
  isFallbackDate = false,
  trendDate = "",
}) {
  if (!points || points.length === 0) {
    return (
      <div className="chart-empty" role="status">
        No check-in timestamps yet. The exam-day curve will draw automatically once attendance starts.
      </div>
    );
  }

  const width = 380;
  const height = 188;
  const left = 40;
  const right = 364;
  const top = 38;
  const bottom = 136;
  const plotW = right - left;
  const plotH = bottom - top;

  const normalized = points.length === 1 ? [
    { ...points[0], time_label: points[0].time_label, rate: Math.max(0, Number(points[0].rate) * 0.25) },
    points[0],
  ] : points;

  const coords = normalized.map((pt, i) => {
    const x = left + (i / Math.max(1, normalized.length - 1)) * plotW;
    const pct = Math.max(0, Math.min(100, Number(pt.rate || 0)));
    const y = bottom - (pct / 100) * plotH;
    return { x, y, pt, pct };
  });

  const topLine = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPath = `${topLine} L${coords[coords.length - 1].x.toFixed(1)},${bottom} L${coords[0].x.toFixed(1)},${bottom} Z`;

  const last = coords[coords.length - 1];
  const pillX = Math.max(left, Math.min(right - 56, last.x - 28));
  const pillY = Math.max(6, last.y - 32);

  // Show up to 4 evenly spaced x-axis time labels
  const labelIndices = new Set([0, coords.length - 1]);
  if (coords.length >= 3) labelIndices.add(Math.floor((coords.length - 1) / 2));
  if (coords.length >= 4) {
    labelIndices.add(Math.floor((coords.length - 1) / 3));
    labelIndices.add(Math.floor(((coords.length - 1) * 2) / 3));
  }

  return (
    <div>
      <p className="chart-summary-sr">
        Cumulative attendance reached {last.pct.toFixed(1)}% with {qrCount} QR scans, {manualCount} manual check-ins, and {remaining} remaining.
      </p>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        height={height}
        role="img"
        aria-label="Attendance gauge hatched comparison band across exam day"
      >
        <defs>
          <pattern
            id="v4BandHatch"
            width="8"
            height="8"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(42)"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="8"
              stroke="var(--ink)"
              strokeOpacity="0.34"
              strokeWidth="1.5"
            />
          </pattern>
        </defs>

        <g stroke="currentColor" strokeOpacity="0.14" strokeWidth="1" strokeDasharray="3 3">
          {[100, 50, 0].map((pct) => {
            const y = bottom - (pct / 100) * plotH;
            return <line key={pct} x1={left} y1={y} x2={right} y2={y} />;
          })}
        </g>

        <g fontSize="10.5" fill="var(--muted)" fontFamily="var(--font-sans)">
          <text x={left - 6} y={top + 4} textAnchor="end">100%</text>
          <text x={left - 6} y={top + plotH / 2 + 4} textAnchor="end">50%</text>
          <text x={left - 6} y={bottom + 4} textAnchor="end">0%</text>
        </g>

        <path className="chart-band-draw" d={areaPath} fill="url(#v4BandHatch)" stroke="var(--ink)" strokeWidth="1.4" />
        <circle cx={last.x} cy={last.y} r="5" fill="var(--ink)" />

        <rect
          x={pillX}
          y={pillY}
          width="56"
          height="24"
          rx="12"
          fill="#C6F432"
          stroke="#0F1315"
          strokeWidth="1.4"
        />
        <text
          x={pillX + 28}
          y={pillY + 16}
          textAnchor="middle"
          fontSize="11.5"
          fontWeight="800"
          fill="#0F1315"
        >
          {last.pct.toFixed(1)}%
        </text>

        <g fontSize="10.5" fill="var(--muted)" textAnchor="middle">
          {coords.map((c, idx) =>
            labelIndices.has(idx) ? (
              <text key={`${c.pt.time_label}-${idx}`} x={c.x} y={156}>
                {c.pt.time_label}
              </text>
            ) : null
          )}
        </g>

        <text x={left} y={178} fontSize="11.5" fontWeight="600" fill="var(--muted)">
          {qrCount} QR scans, {manualCount} manual, {remaining} remaining
          {isFallbackDate && trendDate ? ` (from ${trendDate})` : ""}
        </text>
      </svg>
    </div>
  );
}
