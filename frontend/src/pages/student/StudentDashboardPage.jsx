import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  getMyAttendance,
  getMyExamHistory,
  getMyPublishedResults,
} from "../../api";
import { queryKeys } from "../../lib/queryClient";
import { formatDate, formatTime } from "../../lib/utils";
import { EmptyState, InlineAlert, SkeletonRows, StatusBadge } from "../../components/common";
import { Icon } from "../../components/icons";

function formatTimestamp(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? String(iso)
    : d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function StudentDashboardPage({ currentUser }) {
  const historyQuery = useQuery({
    queryKey: queryKeys.myHistory,
    queryFn: getMyExamHistory,
  });
  const attendanceQuery = useQuery({
    queryKey: queryKeys.myAttendance,
    queryFn: getMyAttendance,
  });
  const resultsQuery = useQuery({
    queryKey: queryKeys.myResults,
    queryFn: getMyPublishedResults,
  });

  const history = historyQuery.data?.history || [];
  const attendanceSummary = attendanceQuery.data?.summary || {};
  const attendanceHistory = attendanceQuery.data?.attendance_history || [];
  const publishedResults = resultsQuery.data?.results || [];

  const serverNow = historyQuery.data?.server_now || null;
  const upcomingOrLive = history
    .filter((item) =>
      ["IN_PROGRESS", "AVAILABLE", "UPCOMING", "OFFLINE"].includes(item.display_status)
    )
    .filter((item) => {
      if (item.display_status !== "OFFLINE") return true;
      if (!item.end_datetime || !serverNow) return true;
      return new Date(item.end_datetime) > new Date(serverNow);
    })
    .sort((a, b) => new Date(a.start_datetime || 0) - new Date(b.start_datetime || 0));

  const recentlyCompleted = history
    .filter((item) => item.attempt_status === "SUBMITTED" || item.attendance_status === "PRESENT")
    .slice(0, 4);

  const submittedPublished = publishedResults.filter((r) => r.status === "SUBMITTED" && r.percentage !== null);
  const latestResult = submittedPublished[0] || null;
  const recentAttendance = attendanceHistory
    .filter((r) => r.attendance_id !== null && r.attendance_id !== undefined)
    .slice(0, 4);

  const hasError = historyQuery.isError || attendanceQuery.isError || resultsQuery.isError;
  const attendancePct = attendanceSummary.attendance_percentage;
  const recordedSessions = Number(attendanceSummary.recorded_sessions || 0);
  const displayFullName =
    currentUser?.full_name || attendanceQuery.data?.student?.full_name || "";
  const firstName = displayFullName.trim().split(/\s+/)[0] || currentUser?.username || "";

  return (
    <section>
      <div className="page-head-block">
        <div>
          <h1 className="page-title-xl">
            Welcome{firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="page-subtitle">
            Your upcoming exams, published results, and verified attendance.
          </p>
        </div>
        <div className="button-row">
          <Link to="/student/exams" className="primary-button small-button" viewTransition>
            <Icon name="exams" size={14} />
            My exams
          </Link>
        </div>
      </div>

      {hasError && (
        <InlineAlert tone="warning">
          Some personal records could not load right now. Refresh the page to retry.
        </InlineAlert>
      )}

      <div className="today-v4-kpi-grid">
        <div className="glass-card glass-card--lime">
          <div className="kpi-card-top">
            <span className="kpi-card-label">Attendance</span>
            {recordedSessions > 0 && (
              <span className="delta-pill">{recordedSessions} recorded</span>
            )}
          </div>
          <p className="kpi-card-value">
            {attendanceQuery.isLoading
              ? "—"
              : attendancePct !== null && attendancePct !== undefined
                ? `${attendancePct}%`
                : "—"}
          </p>
          <p className="kpi-card-sub">
            {recordedSessions > 0
              ? `${attendanceSummary.present ?? 0} present, ${attendanceSummary.absent ?? 0} absent`
              : "No attendance recorded yet"}
          </p>
          <Link to="/student/attendance" className="today-pill-tag today-pill-tag--lime" viewTransition>
            View attendance
          </Link>
        </div>

        <div className="glass-card glass-card--orange">
          <div className="kpi-card-top">
            <span className="kpi-card-label">Latest published result</span>
            {latestResult && (
              <span className="delta-pill">
                {latestResult.passed ? "Pass" : "Below threshold"}
              </span>
            )}
          </div>
          <p className="kpi-card-value">
            {resultsQuery.isLoading
              ? "—"
              : latestResult
                ? `${latestResult.percentage}%`
                : "—"}
          </p>
          <p className="kpi-card-sub">
            {latestResult
              ? `${latestResult.exam_name} (${latestResult.score}/${latestResult.total_marks})`
              : "No published results yet"}
          </p>
          <Link to="/student/results" className="today-pill-tag today-pill-tag--orange" viewTransition>
            View results
          </Link>
        </div>

        <div className="glass-card glass-card--blue">
          <div className="kpi-card-top">
            <span className="kpi-card-label">Registered exams</span>
            <span className="delta-pill">{upcomingOrLive.length} upcoming</span>
          </div>
          <p className="kpi-card-value">
            {historyQuery.isLoading ? "—" : history.length}
          </p>
          <p className="kpi-card-sub">
            {publishedResults.length} published result{publishedResults.length === 1 ? "" : "s"} on file
          </p>
          <Link to="/student/history" className="today-pill-tag today-pill-tag--blue" viewTransition>
            View history
          </Link>
        </div>
      </div>

      <div className="today-v4-mid-grid">
        <div className="glass-card">
          <div className="today-card-head">
            <div>
              <h2>Upcoming and open examinations</h2>
              <p>Only examinations assigned to your account</p>
            </div>
            <Link to="/student/exams" className="today-pill-tag today-pill-tag--lime" viewTransition>
              Open exams
            </Link>
          </div>
          {historyQuery.isLoading ? (
            <SkeletonRows rows={3} label="Loading upcoming exams" />
          ) : upcomingOrLive.length === 0 ? (
            <EmptyState
              icon="calendar"
              title="No upcoming examinations"
              message="Scheduled examinations will appear here once you are registered."
            />
          ) : (
            <div className="today-row-list">
              {upcomingOrLive.slice(0, 5).map((item) => (
                <div key={item.registration_id ?? item.exam_id} className="today-ruled-row">
                  <div>
                    <strong>{item.exam_name}</strong>
                    <small>
                      {item.subject} — {formatDate(item.exam_date)} ({formatTime(item.start_time)}–{formatTime(item.end_time)})
                      {item.room_name ? `, ${item.room_name}${item.seat_number ? ` Seat ${item.seat_number}` : ""}` : ""}
                    </small>
                  </div>
                  <StatusBadge
                    tone={
                      item.display_status === "AVAILABLE" || item.display_status === "IN_PROGRESS"
                        ? "success"
                        : item.display_status === "OFFLINE"
                          ? "warning"
                          : "info"
                    }
                  >
                    {item.display_status === "AVAILABLE"
                      ? "Open now"
                      : item.display_status === "IN_PROGRESS"
                        ? "In progress"
                        : item.display_status === "OFFLINE"
                          ? "Offline hall"
                          : "Upcoming"}
                  </StatusBadge>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-card">
          <div className="today-card-head">
            <div>
              <h2>Recent attendance</h2>
              <p>Verified hall check-ins</p>
            </div>
          </div>
          {attendanceQuery.isLoading ? (
            <SkeletonRows rows={3} label="Loading attendance" />
          ) : recentAttendance.length === 0 ? (
            <EmptyState
              icon="attendance"
              title="No recorded check-ins"
              message="Attendance appears here after your examination hall check-in is recorded."
            />
          ) : (
            <div className="today-row-list">
              {recentAttendance.map((row) => (
                <div key={row.attendance_id} className="today-ruled-row">
                  <div>
                    <strong>{row.exam_name}</strong>
                    <small>
                      {row.checked_in_at ? formatTimestamp(row.checked_in_at) : formatDate(row.exam_date)}
                      {row.verification_method ? ` (${row.verification_method === "QR" ? "QR" : "Manual"})` : ""}
                    </small>
                  </div>
                  <StatusBadge tone={row.attendance_status === "PRESENT" ? "success" : "warning"}>
                    {row.attendance_status === "PRESENT" ? "Present" : "Absent"}
                  </StatusBadge>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="glass-card" style={{ marginTop: 14 }}>
        <div className="today-card-head">
          <div>
            <h2>Recently completed</h2>
            <p>Latest submitted papers and attended sessions</p>
          </div>
          <Link to="/student/history" className="today-pill-tag today-pill-tag--blue" viewTransition>
            Full history
          </Link>
        </div>
        {historyQuery.isLoading ? (
          <SkeletonRows rows={2} label="Loading completed exams" />
        ) : recentlyCompleted.length === 0 ? (
          <EmptyState
            icon="check"
            title="No completed examinations yet"
            message="Completed online attempts and attended offline exams appear here."
          />
        ) : (
          <div className="today-row-list">
            {recentlyCompleted.map((item) => (
              <div key={item.registration_id ?? item.exam_id} className="today-ruled-row">
                <div>
                  <strong>{item.exam_name}</strong>
                  <small>
                    {item.subject} — {formatDate(item.exam_date)}
                  </small>
                </div>
                {item.results_published && item.attempt_status === "SUBMITTED" && item.percentage !== null ? (
                  <StatusBadge tone="success">
                    {item.score}/{item.total_marks} ({item.percentage}%)
                  </StatusBadge>
                ) : (
                  <StatusBadge tone="info">
                    {item.attempt_status === "SUBMITTED" ? "Submitted" : "Attended"}
                  </StatusBadge>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
