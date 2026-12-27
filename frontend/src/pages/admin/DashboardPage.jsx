import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { getDashboardSummary } from "../../api";
import { queryKeys } from "../../lib/queryClient";
import {
  formatDate,
  formatTime,
  getExamId,
  getExamName,
  getRecordId,
  getRoomName,
  getStudentName,
} from "../../lib/utils";
import { DelayedSkeleton, EmptyState, InlineAlert, SeatGrid } from "../../components/ui";

function istStartUtcMs(exam) {
  if (!exam?.exam_date || !exam?.start_time) return null;
  const dateStr = String(exam.exam_date).slice(0, 10);
  const timeStr =
    typeof exam.start_time === "string"
      ? exam.start_time.slice(0, 8).padEnd(8, ":00")
      : formatTime(exam.start_time) + ":00";
  const parsed = Date.parse(`${dateStr}T${timeStr}+05:30`);
  return Number.isFinite(parsed) ? parsed : null;
}

function istEndUtcMs(exam) {
  if (!exam?.exam_date || !exam?.end_time) return null;
  const dateStr = String(exam.exam_date).slice(0, 10);
  const timeStr =
    typeof exam.end_time === "string"
      ? exam.end_time.slice(0, 8).padEnd(8, ":00")
      : formatTime(exam.end_time) + ":00";
  const parsed = Date.parse(`${dateStr}T${timeStr}+05:30`);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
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
  const [nowMs, setNowMs] = useState(() => Date.now());
  const prevPresentKeysRef = useRef(new Set());
  const [arrivedKeys, setArrivedKeys] = useState(new Set());

  const summaryQuery = useQuery({
    queryKey: queryKeys.summary,
    queryFn: getDashboardSummary,
    refetchInterval: 5000,
  });

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const serverOffsetMs = useMemo(() => {
    const parsed = Date.parse(summaryQuery.data?.server_now || "");
    return Number.isFinite(parsed) ? parsed - nowMs : 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summaryQuery.data?.server_now]);

  const effectiveNow = nowMs + serverOffsetMs;

  // Pick the nearest live or upcoming exam.
  const nextExamInfo = useMemo(() => {
    const candidates = exams
      .map((exam) => {
        const start = istStartUtcMs(exam);
        const end = istEndUtcMs(exam);
        return { exam, start, end };
      })
      .filter((entry) => entry.start && entry.end && entry.end > effectiveNow)
      .sort((a, b) => a.start - b.start);

    const pick = candidates[0];
    if (!pick) return null;
    const isLive = pick.start <= effectiveNow && effectiveNow < pick.end;
    const target = isLive ? pick.end : pick.start;
    return {
      exam: pick.exam,
      isLive,
      seconds: Math.max(0, Math.floor((target - effectiveNow) / 1000)),
    };
  }, [exams, effectiveNow]);

  // Default to the first room that actually has assigned seats for this exam.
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

  // Trigger a soft one-shot arrival pulse when a seat flips to present via polling.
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

  const presentCount = seats.filter((s) => s.state === "present").length;
  const assignedCount = seats.filter((s) => s.state === "assigned").length;

  const activeAttempts = summaryQuery.data?.active_attempts || [];
  const unpublishedExams = summaryQuery.data?.unpublished_exams || [];
  const unassignedGroups = summaryQuery.data?.unassigned_students || [];
  const unassignedTotal = unassignedGroups.reduce((s, g) => s + Number(g.student_count || 0), 0);

  if (loading) {
    return <DelayedSkeleton rows={6} delayMs={150} label="Loading today view" />;
  }

  return (
    <div className="today-layout">
      <section className="hall-canvas" aria-label="Live hall attendance map">
        <div className="hall-canvas-head">
          <div>
            <h2>{activeRoom ? getRoomName(activeRoom) : "No hall configured"}</h2>
            <span className="sheet-meta">
              {selectedSeatingExamId
                ? `Attendance map for ${getExamName(
                    offlineExams.find((e) => String(getExamId(e)) === String(selectedSeatingExamId))
                  )}`
                : "Add a room and offline exam to display seating"}
            </span>
          </div>
          {activeRoom && (
            <span className="hall-tally">
              {presentCount} of {roomCapacity} present
            </span>
          )}
        </div>

        {(rooms.length > 1 || offlineExams.length > 1) && (
          <div className="today-hall-tabs">
            {offlineExams.length > 1 && (
              <select
                className="filter-select"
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
              <div className="chip-row" role="group" aria-label="Choose hall">
                {rooms.map((room) => {
                  const id = String(room.room_id ?? room.id);
                  const active = activeRoomId === Number(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`chip${active ? " active" : ""}`}
                      aria-pressed={active}
                      onClick={() => setSelectedRoomId(id)}
                    >
                      {getRoomName(room)}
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
              columns={Math.min(6, Math.max(4, Math.ceil(Math.sqrt(roomCapacity))))}
              showDesk
              ariaLabel={`${getRoomName(activeRoom)} attendance seat map`}
            />
            <div className="hall-legend" aria-label="Seat legend">
              <span className="legend-item">
                <span className="legend-swatch legend-swatch--present" aria-hidden="true" />
                Present ({presentCount})
              </span>
              <span className="legend-item">
                <span className="legend-swatch legend-swatch--assigned" aria-hidden="true" />
                Assigned ({assignedCount})
              </span>
              <span className="legend-item">
                <span className="legend-swatch" aria-hidden="true" />
                Empty ({Math.max(0, roomCapacity - presentCount - assignedCount)})
              </span>
            </div>
          </>
        ) : (
          <EmptyState
            icon="rooms"
            title="No hall map yet"
            message="Create a room and generate seating for an offline exam to watch live attendance fill the hall."
            action={
              <Link to="/rooms" className="primary-button small-button">
                Add room
              </Link>
            }
          />
        )}
      </section>

      <aside className="today-rail" aria-label="Today summary">
        <section className="today-section">
          {nextExamInfo ? (
            <>
              <p className="today-label">
                {nextExamInfo.isLive ? "Ends in" : "Starts in"}
              </p>
              <p className="today-countdown" aria-live="off">
                {formatClock(nextExamInfo.seconds)}
              </p>
              <h3 className="today-exam-title">{getExamName(nextExamInfo.exam)}</h3>
              <p className="today-exam-detail">
                {nextExamInfo.exam.subject || "Examination"} on {formatDate(nextExamInfo.exam.exam_date)} at {formatTime(nextExamInfo.exam.start_time)}
              </p>
              <Link
                to={String(nextExamInfo.exam.mode).toUpperCase() === "OFFLINE" ? "/seating" : "/online-exams"}
                className="primary-button"
              >
                {String(nextExamInfo.exam.mode).toUpperCase() === "OFFLINE"
                  ? "Open hall map"
                  : "Open online paper"}
              </Link>
            </>
          ) : (
            <>
              <p className="today-label">Next examination</p>
              <h3 className="today-exam-title">No upcoming exam</h3>
              <p className="today-exam-detail">Schedule an offline or online paper to start the countdown.</p>
              <Link to="/exams" className="primary-button small-button">
                Schedule exam
              </Link>
            </>
          )}
        </section>

        <section className="today-section">
          <div className="today-section-head">
            <h3>Needs your attention</h3>
          </div>
          {summaryQuery.isError ? (
            <InlineAlert tone="warning">
              Attention summary could not refresh right now.
            </InlineAlert>
          ) : unpublishedExams.length === 0 && unassignedTotal === 0 ? (
            <p className="today-exam-detail" style={{ marginBottom: 0 }}>
              All submitted results are published and registered offline candidates have seats.
            </p>
          ) : (
            <div>
              {unpublishedExams.length > 0 && (
                <div className="today-ruled-row">
                  <div>
                    <strong>Unpublished results</strong>
                    <span>{unpublishedExams.length} {unpublishedExams.length === 1 ? "exam" : "exams"} ready to review</span>
                  </div>
                  <Link to="/online-results" className="btn-link">
                    Review
                  </Link>
                </div>
              )}
              {unassignedTotal > 0 && (
                <div className="today-ruled-row">
                  <div>
                    <strong>Students without assigned seats</strong>
                    <span>{unassignedTotal} {unassignedTotal === 1 ? "student" : "students"} across {unassignedGroups.length} {unassignedGroups.length === 1 ? "exam" : "exams"}</span>
                  </div>
                  <Link to="/seating" className="btn-link">
                    Assign
                  </Link>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="today-section">
          <div className="today-section-head">
            <h3>Online attempts in progress</h3>
            <span>{activeAttempts.length} active</span>
          </div>
          {summaryQuery.isError ? (
            <InlineAlert tone="warning">Could not load active attempts.</InlineAlert>
          ) : activeAttempts.length === 0 ? (
            <p className="today-exam-detail" style={{ marginBottom: 0 }}>
              No students are actively taking an online paper right now.
            </p>
          ) : (
            <div>
              {activeAttempts.map((attempt) => {
                const endsMs = Date.parse(attempt.ends_at || "");
                const minsLeft = Number.isFinite(endsMs)
                  ? Math.max(0, Math.ceil((endsMs - effectiveNow) / 60000))
                  : null;
                const remainingLabel =
                  minsLeft === null
                    ? ""
                    : minsLeft >= 60
                      ? `${Math.floor(minsLeft / 60)}h ${minsLeft % 60}m left`
                      : `${minsLeft}m left`;
                return (
                  <div className="today-ruled-row" key={attempt.attempt_id}>
                    <div>
                      <strong>{attempt.full_name}</strong>
                      <span>{attempt.register_number} — {attempt.subject || attempt.exam_name}</span>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <strong>{attempt.answered_count} of {attempt.total_questions}</strong>
                      <span>{remainingLabel}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </aside>
    </div>
  );
}
