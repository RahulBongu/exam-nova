import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { getDashboardInsights, getDashboardSummary } from "../../api";
import { queryKeys } from "../../lib/queryClient";
import {
  formatDate,
  formatTime,
  getExamId,
  getExamMode,
  getExamName,
  getRecordId,
  getRoomName,
  getStudentName,
} from "../../lib/utils";
import { DelayedSkeleton, EmptyState, InlineAlert, SeatGrid } from "../../components/ui";
import {
  AttendanceGaugeChart,
  WeeklyAttendanceChart,
} from "../../components/charts/TodayCharts";

function BarcodeTicks({ ratio = 0, tone = "lime" }) {
  const safe = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const filled = Math.round(safe * 24);
  return (
    <div className={`kpi-ticks kpi-ticks--${tone}`} aria-hidden="true">
      {Array.from({ length: 24 }, (_, idx) => (
        <span key={idx} className={idx < filled ? "on" : undefined} />
      ))}
    </div>
  );
}

function formatModeLabel(mode) {
  const upper = String(mode || "").toUpperCase();
  if (upper === "ONLINE") return "Online";
  if (upper === "OFFLINE") return "Offline";
  return mode || "Exam";
}

export function DashboardPage({
  data,
  loading = false,
  offlineExams = [],
  selectedSeatingExamId,
  onSelectSeatingExam,
}) {
  const { exams = [], rooms = [], assignments = [], attendance = [], students = [] } = data;
  const [selectedRoomId, setSelectedRoomId] = useState("");
  const prevPresentKeysRef = useRef(new Set());
  const [arrivedKeys, setArrivedKeys] = useState(new Set());

  const insightsQuery = useQuery({
    queryKey: queryKeys.insights,
    queryFn: () => getDashboardInsights(40),
    refetchInterval: 15_000,
  });

  const summaryQuery = useQuery({
    queryKey: queryKeys.summary,
    queryFn: getDashboardSummary,
    refetchInterval: 5000,
  });

  // Default to the first room with assigned seats for the active offline exam.
  const activeRoom =
    rooms.find((r) => String(r.room_id ?? r.id) === String(selectedRoomId)) ||
    rooms.find((r) =>
      assignments.some((a) => Number(a.room_id) === Number(r.room_id ?? r.id))
    ) ||
    rooms[0] ||
    null;
  const activeRoomId = activeRoom ? Number(activeRoom.room_id ?? activeRoom.id) : null;
  const roomCapacity = Number(activeRoom?.capacity ?? activeRoom?.total_seats ?? 0);

  const presentStudentIds = useMemo(() => {
    const set = new Set();
    attendance.forEach((row) => {
      const sameExam =
        !selectedSeatingExamId || Number(row.exam_id) === Number(selectedSeatingExamId);
      if (sameExam && String(row.attendance_status || "").toUpperCase() === "PRESENT") {
        set.add(Number(row.student_id));
      }
    });
    return set;
  }, [attendance, selectedSeatingExamId]);

  const seats = useMemo(() => {
    if (!activeRoom || roomCapacity <= 0) return [];
    const roomAssignments = assignments.filter(
      (a) => Number(a.room_id) === activeRoomId
    );
    const result = [];
    for (let i = 0; i < roomCapacity; i++) {
      const num = i + 1;
      const assignment = roomAssignments.find((item) => {
        const raw = item.seat_number ?? item.seat_label ?? item.seat_name;
        const parsed = raw != null ? Number(String(raw).match(/\d+$/)?.[0]) : NaN;
        return Number.isFinite(parsed) && parsed === num;
      });
      const student = assignment
        ? students.find((s) => Number(getRecordId(s)) === Number(assignment.student_id))
        : null;
      const isPresent = assignment && presentStudentIds.has(Number(assignment.student_id));
      const state = isPresent ? "present" : assignment ? "assigned" : "empty";
      const key = `${activeRoomId}-${num}`;
      const studentLabel = student ? getStudentName(student) : null;

      result.push({
        key,
        label: String(num),
        state,
        justArrived: arrivedKeys.has(key),
        ariaLabel: assignment
          ? `Seat ${num}, ${studentLabel || `Student ${assignment.student_id}`}, ${state}`
          : `Seat ${num}, empty`,
        title: assignment
          ? `${studentLabel || `Student ${assignment.student_id}`} (${state})`
          : "Empty seat",
      });
    }
    return result;
  }, [activeRoom, roomCapacity, assignments, activeRoomId, students, presentStudentIds, arrivedKeys]);

  // One-shot pulse when a seat switches to present via polling.
  useEffect(() => {
    const nowPresent = new Set(
      seats.filter((s) => s.state === "present").map((s) => s.key)
    );
    const prev = prevPresentKeysRef.current;
    if (prev.size > 0) {
      const fresh = new Set();
      nowPresent.forEach((k) => {
        if (!prev.has(k)) fresh.add(k);
      });
      if (fresh.size > 0) {
        const addTimer = window.setTimeout(() => setArrivedKeys(fresh), 0);
        const clearTimer = window.setTimeout(() => setArrivedKeys(new Set()), 950);
        prevPresentKeysRef.current = nowPresent;
        return () => {
          window.clearTimeout(addTimer);
          window.clearTimeout(clearTimer);
        };
      }
    }
    prevPresentKeysRef.current = nowPresent;
    return undefined;
  }, [seats]);

  const presentSeatCount = seats.filter((s) => s.state === "present").length;
  const assignedSeatCount = seats.filter((s) => s.state === "assigned").length;
  const emptySeatCount = Math.max(0, roomCapacity - presentSeatCount - assignedSeatCount);

  if (loading && !insightsQuery.data) {
    return <DelayedSkeleton rows={6} delayMs={150} label="Loading today view" />;
  }

  const insights = insightsQuery.data || null;
  const pt = insights?.present_today || { present: 0, expected: 0, qr_count: 0, manual_count: 0, remaining: 0, rate: null, delta_pct: null };
  const pr = insights?.pass_rate || { passed: 0, total: 0, rate: null, delta_pct: null };
  const st = insights?.seating || { assigned: 0, expected: 0, unassigned: 0, total_seats: 0, rate: null };
  const weekly = insights?.weekly_attendance || [];
  const trend = insights?.attendance_trend || { points: [], is_fallback_date: false, date: null };
  const nextExamsList = insights?.next_exams || exams.slice(0, 3);
  const attention = insights?.attention || {
    unpublished_results: summaryQuery.data?.unpublished_exams?.length || 0,
    unassigned_students: (summaryQuery.data?.unassigned_students || []).reduce(
      (sum, g) => sum + Number(g.student_count || 0),
      0
    ),
    missing_qr_cards: 0,
  };
  const activeAttemptsCount = summaryQuery.data?.active_attempts?.length || 0;

  const peakBar = weekly.reduce(
    (best, row) => (!best || Number(row.rate) > Number(best.rate) ? row : best),
    null
  );

  return (
    <div>
      <div className="page-head-block">
        <div>
          <h1 className="page-title-xl">Today</h1>
          <p className="page-subtitle">
            {rooms.length > 0
              ? `Live session overview across ${rooms.length} ${rooms.length === 1 ? "hall" : "halls"}`
              : "Examination office overview"}
          </p>
        </div>
        <div className="button-row">
          <span className="live-indicator" title="Attendance polls every 5 seconds">
            <span className="live-dot" aria-hidden="true" />
            Live · Asia/Kolkata
          </span>
        </div>
      </div>

      {insightsQuery.isError && (
        <InlineAlert tone="warning">
          Dashboard insights could not refresh right now. Hall seating and live attendance remain active.
        </InlineAlert>
      )}

      {/* Row 1: 3 Pastel Glass KPI cards with real DB metrics & barcode tick sparklines */}
      <section className="today-v4-kpi-grid" aria-label="Key metrics">
        <article className="glass-card glass-card--lime">
          <div className="kpi-card-top">
            <span className="kpi-card-label">Present today</span>
            {pt.delta_pct !== null && pt.delta_pct !== undefined && (
              <span className="delta-pill">
                {pt.delta_pct >= 0 ? `↗ +${pt.delta_pct}%` : `↘ ${pt.delta_pct}%`}
              </span>
            )}
          </div>
          <p className="kpi-card-value">
            {pt.expected > 0 ? `${pt.present} / ${pt.expected}` : `${pt.present}`}
          </p>
          <p className="kpi-card-sub">
            {pt.rate !== null && pt.rate !== undefined
              ? `${pt.rate}% checked in${pt.previous_date ? ` vs ${pt.previous_date}` : ""}`
              : "No exams registered for today"}
          </p>
          <BarcodeTicks ratio={pt.expected > 0 ? pt.present / pt.expected : 0} tone="lime" />
        </article>

        <article className="glass-card glass-card--orange">
          <div className="kpi-card-top">
            <span className="kpi-card-label">Pass rate</span>
            <span className="delta-pill">
              {pr.total > 0 ? `${pr.passed} / ${pr.total}` : "No attempts"}
            </span>
          </div>
          <p className="kpi-card-value">
            {pr.rate !== null && pr.rate !== undefined ? `${pr.rate}%` : "—"}
          </p>
          <p className="kpi-card-sub">
            {pr.total > 0
              ? `Submitted online attempts passed${pr.delta_pct !== null && pr.delta_pct !== undefined ? ` (${pr.delta_pct >= 0 ? "+" : ""}${pr.delta_pct}% vs prior day)` : ""}`
              : "Awaiting submitted online papers"}
          </p>
          <BarcodeTicks ratio={pr.rate !== null && pr.rate !== undefined ? pr.rate / 100 : 0} tone="orange" />
        </article>

        <article className="glass-card glass-card--blue">
          <div className="kpi-card-top">
            <span className="kpi-card-label">Seats assigned</span>
            <span className="delta-pill">
              {st.rate !== null && st.rate !== undefined ? `${st.rate}%` : "—"}
            </span>
          </div>
          <p className="kpi-card-value">
            {st.expected > 0 ? `${st.assigned} / ${st.expected}` : `${st.assigned}`}
          </p>
          <p className="kpi-card-sub">
            {st.expected > 0
              ? `${st.unassigned} ${st.unassigned === 1 ? "candidate" : "candidates"} awaiting allocation`
              : `${st.total_seats} seats configured across rooms`}
          </p>
          <BarcodeTicks ratio={st.expected > 0 ? st.assigned / st.expected : 0} tone="blue" />
        </article>
      </section>

      {/* Row 2: A-style striped Weekly attendance + C-style hatched Attendance gauge */}
      <section className="today-v4-mid-grid" aria-label="Attendance analytics">
        <article className="glass-card">
          <div className="today-card-head">
            <div>
              <h2>Weekly attendance</h2>
              <p>Check-in rate across recent exam days</p>
            </div>
            {peakBar && (
              <span className="peak-badge">
                Peak {peakBar.short_label} {Math.round(Number(peakBar.rate))}%
              </span>
            )}
          </div>
          <WeeklyAttendanceChart items={weekly} />
        </article>

        <article className="glass-card">
          <div className="today-card-head">
            <div>
              <h2>Attendance gauge</h2>
              <p>
                {trend.is_fallback_date
                  ? `Latest check-in curve (${trend.date})`
                  : "Cumulative check-in curve today"}
              </p>
            </div>
          </div>
          <AttendanceGaugeChart
            points={trend.points}
            qrCount={pt.qr_count}
            manualCount={pt.manual_count}
            remaining={pt.remaining}
            isFallbackDate={trend.is_fallback_date}
            trendDate={trend.date}
          />
        </article>
      </section>

      {/* Row 3: Circular mono neon hall grid (no ticks) + Next exams + Needs your attention */}
      <section className="today-v4-low-grid" aria-label="Hall status and upcoming work">
        <article className="glass-card">
          <div className="today-card-head">
            <div>
              <h2>{activeRoom ? `${getRoomName(activeRoom)} seat grid` : "Hall seat grid"}</h2>
              <p>
                {activeRoom
                  ? `${presentSeatCount} present, ${assignedSeatCount} assigned, ${emptySeatCount} empty`
                  : "Add a room and offline exam to display seating"}
              </p>
            </div>
            <Link to="/seating" className="today-pill-tag today-pill-tag--lime">
              Open hall
            </Link>
          </div>

          {(rooms.length > 1 || offlineExams.length > 1) && (
            <div className="today-hall-tabs">
              {offlineExams.length > 1 && (
                <select
                  className="filter-select"
                  style={{ minHeight: 32, fontSize: 12.5, padding: "4px 10px" }}
                  aria-label="Offline exam"
                  value={selectedSeatingExamId}
                  onChange={(e) => onSelectSeatingExam?.(e.target.value)}
                >
                  {offlineExams.map((exam) => (
                    <option key={getExamId(exam)} value={String(getExamId(exam))}>
                      {getExamName(exam)}
                    </option>
                  ))}
                </select>
              )}
              {rooms.length > 1 && (
                <div className="chip-row" role="group" aria-label="Select hall">
                  {rooms.slice(0, 4).map((room) => {
                    const id = String(room.room_id ?? room.id);
                    const active = activeRoomId === Number(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`chip${active ? " active" : ""}`}
                        style={{ minHeight: 28, padding: "0 10px", fontSize: 12 }}
                        aria-pressed={active}
                        onClick={() => setSelectedRoomId(id)}
                      >
                        {getRoomName(room).replace(/^\[Demo\]\s*/i, "")}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {seats.length > 0 ? (
            <>
              <SeatGrid
                seats={seats}
                compact
                columns={Math.min(6, Math.max(5, Math.ceil(Math.sqrt(roomCapacity))))}
                showDesk
                ariaLabel={`${getRoomName(activeRoom)} circular seat grid`}
              />
              <div className="hall-legend" aria-label="Seat legend">
                <span className="legend-item">
                  <span className="legend-swatch legend-swatch--present" aria-hidden="true" />
                  Present
                </span>
                <span className="legend-item">
                  <span className="legend-swatch legend-swatch--assigned" aria-hidden="true" />
                  Assigned
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" aria-hidden="true" />
                  Empty
                </span>
              </div>
            </>
          ) : (
            <EmptyState
              icon="rooms"
              title="No hall map yet"
              message="Create a room and generate seating for an offline exam to watch live attendance fill the grid."
              action={
                <Link to="/rooms" className="primary-button small-button">
                  Add room
                </Link>
              }
            />
          )}
        </article>

        <article className="glass-card">
          <div className="today-card-head">
            <div>
              <h2>Next exams</h2>
              <p>{activeAttemptsCount > 0 ? `${activeAttemptsCount} online attempts in progress` : "Upcoming schedule"}</p>
            </div>
          </div>
          {nextExamsList.length === 0 ? (
            <EmptyState
              icon="exams"
              title="No upcoming exams"
              message="Schedule an offline or online paper to populate your calendar."
              action={<Link to="/exams" className="primary-button small-button">Add exam</Link>}
            />
          ) : (
            <div className="today-row-list">
              {nextExamsList.slice(0, 4).map((exam) => {
                const mode = formatModeLabel(getExamMode(exam));
                return (
                  <div className="today-ruled-row" key={getExamId(exam)}>
                    <div>
                      <strong>{getExamName(exam)}</strong>
                      <small>
                        {formatDate(exam.exam_date)} at {formatTime(exam.start_time)}
                        {exam.registered_count != null ? `, ${exam.registered_count} registered` : ""}
                      </small>
                    </div>
                    <Link
                      to={mode === "Offline" ? "/seating" : "/online-exams"}
                      className={`today-pill-tag ${mode === "Online" ? "today-pill-tag--blue" : "today-pill-tag--orange"}`}
                    >
                      {mode}
                    </Link>
                  </div>
                );
              })}
            </div>
          )}
        </article>

        <article className="glass-card">
          <div className="today-card-head">
            <div>
              <h2>Needs your attention</h2>
              <p>Action required</p>
            </div>
          </div>
          {attention.unpublished_results === 0 &&
          attention.unassigned_students === 0 &&
          attention.missing_qr_cards === 0 ? (
            <p className="page-subtitle" style={{ marginTop: 12 }}>
              All submitted results are published, offline candidates are seated, and active QR cards are issued.
            </p>
          ) : (
            <div className="today-row-list">
              {attention.unpublished_results > 0 && (
                <div className="today-ruled-row">
                  <div>
                    <strong>Unpublished results</strong>
                    <small>
                      {attention.unpublished_results} online {attention.unpublished_results === 1 ? "exam" : "exams"} awaiting review
                    </small>
                  </div>
                  <Link to="/online-results" className="today-pill-tag today-pill-tag--lime">
                    Review
                  </Link>
                </div>
              )}
              {attention.unassigned_students > 0 && (
                <div className="today-ruled-row">
                  <div>
                    <strong>Students without seats</strong>
                    <small>
                      {attention.unassigned_students} {attention.unassigned_students === 1 ? "student" : "students"} needing allocation
                    </small>
                  </div>
                  <Link to="/seating" className="today-pill-tag today-pill-tag--orange">
                    Assign
                  </Link>
                </div>
              )}
              {attention.missing_qr_cards > 0 && (
                <div className="today-ruled-row">
                  <div>
                    <strong>QR hall cards missing</strong>
                    <small>
                      {attention.missing_qr_cards} upcoming {attention.missing_qr_cards === 1 ? "registration" : "registrations"} without active QR
                    </small>
                  </div>
                  <Link to="/qr-codes" className="today-pill-tag today-pill-tag--blue">
                    Issue
                  </Link>
                </div>
              )}
            </div>
          )}
        </article>
      </section>
    </div>
  );
}
