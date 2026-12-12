import { useEffect, useState } from "react";
import {
  Armchair,
  ArrowRight,
  CalendarBlank,
  CheckSquareOffset,
  Plus,
  QrCode,
  Users,
} from "@phosphor-icons/react";
import { getAnalyticsOverview } from "../../api";
import { Badge, EmptyState, StatCard } from "../../components/ui/UiKit";
import { formatDate, formatTime, getExamId, getExamMode, getExamName } from "../../utils/format";

export default function DashboardPage({ data, onNavigate }) {
  const [analytics, setAnalytics] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getAnalyticsOverview(40)
      .then((res) => {
        if (!cancelled) setAnalytics(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const totalCapacity = data.rooms.reduce(
    (sum, room) => sum + Number(room.capacity ?? 0),
    0
  );
  const offlineExams = data.exams.filter((e) => getExamMode(e) === "OFFLINE");
  const onlineExams = data.exams.filter((e) => getExamMode(e) === "ONLINE");

  const offlineRegistrations = data.registrations.filter((r) =>
    offlineExams.some((e) => Number(getExamId(e)) === Number(r.exam_id))
  ).length;

  const seatFillRate =
    totalCapacity > 0
      ? Math.min(100, Math.round((data.assignments.length / totalCapacity) * 1000) / 10)
      : 0;

  const attendancePresent = data.attendance.filter(
    (a) => String(a.attendance_status || "").toUpperCase() === "PRESENT"
  ).length;
  const attendanceRate =
    analytics?.attendance_summary?.attendance_rate ??
    (data.attendance.length > 0
      ? Math.round((attendancePresent / data.attendance.length) * 1000) / 10
      : 0);

  const seatingReadiness =
    offlineRegistrations > 0
      ? Math.min(100, Math.round((data.assignments.length / offlineRegistrations) * 100))
      : data.assignments.length > 0
        ? 100
        : 0;

  const submissionRate = analytics?.submission_rate ?? 0;
  const examBreakdown = analytics?.exam_breakdown ?? [];

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>Examination Operations Overview</h1>
          <p>
            Real-time scheduling, room allocation, QR attendance, and online assessment telemetry.
          </p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onNavigate("QR Verification")}
          >
            <QrCode size={16} /> QR Check-In
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onNavigate("Exams")}
          >
            <Plus size={16} weight="bold" /> Schedule Exam
          </button>
        </div>
      </div>

      <div className="kpi-grid">
        <StatCard
          title="Registered Students"
          value={data.students.length}
          meta={`${data.registrations.length} Enrollments`}
          icon={<Users size={18} weight="duotone" />}
        />
        <StatCard
          title="Scheduled Exams"
          value={data.exams.length}
          meta={`${onlineExams.length} Online · ${offlineExams.length} Offline`}
          icon={<CalendarBlank size={18} weight="duotone" />}
        />
        <StatCard
          title="Offline Seat Fill Rate"
          value={`${seatFillRate}%`}
          meta={`${data.rooms.length} Rooms`}
          icon={<Armchair size={18} weight="duotone" />}
        />
        <StatCard
          title="Attendance Rate"
          value={`${attendanceRate}%`}
          meta={`${attendancePresent} Checked In`}
          icon={<CheckSquareOffset size={18} weight="duotone" />}
        />
      </div>

      <div className="split-grid">
        <div className="surface-card">
          <div className="surface-header">
            <div>
              <h2>Upcoming Examinations</h2>
              <p>Scheduled institutional offline and online assessments.</p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onNavigate("Exams")}
            >
              View All <ArrowRight size={14} />
            </button>
          </div>

          {data.exams.length === 0 ? (
            <EmptyState
              title="No examinations scheduled"
              description="Create your first offline or online examination to begin registrations."
              action={
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onNavigate("Exams")}
                >
                  Schedule Exam
                </button>
              }
            />
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Examination</th>
                    <th>Date & Time</th>
                    <th>Mode</th>
                  </tr>
                </thead>
                <tbody>
                  {data.exams.slice(0, 6).map((exam) => (
                    <tr key={getExamId(exam)}>
                      <td className="mono">#{getExamId(exam)}</td>
                      <td>
                        <strong style={{ display: "block" }}>{getExamName(exam)}</strong>
                        <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                          {exam.subject || "General"}
                        </span>
                      </td>
                      <td className="mono" style={{ fontSize: "12.5px" }}>
                        <div>{formatDate(exam.exam_date)}</div>
                        <div style={{ color: "var(--ink-muted)" }}>
                          {formatTime(exam.start_time)} – {formatTime(exam.end_time)}
                        </div>
                      </td>
                      <td>
                        <Badge tone={getExamMode(exam) === "ONLINE" ? "accent" : "neutral"}>
                          {getExamMode(exam) || "—"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="surface-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div className="surface-header">
              <div>
                <h2>Operations & Readiness</h2>
                <p>Live hall capacity, seating, and submission coverage.</p>
              </div>
              <QrCode size={18} color="var(--ink-muted)" />
            </div>

            <div className="progress-row">
              <div className="progress-meta">
                <span>Offline Seating Allocation</span>
                <strong className="mono">{seatingReadiness}%</strong>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${seatingReadiness}%` }} />
              </div>
              <span className="field-hint mono">
                {data.assignments.length} assigned / {totalCapacity} total seats
              </span>
            </div>

            <div className="progress-row">
              <div className="progress-meta">
                <span>Online Exam Submissions</span>
                <strong className="mono">{submissionRate}%</strong>
              </div>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{ width: `${submissionRate}%`, background: "#0f172a" }}
                />
              </div>
              <span className="field-hint mono">
                {analytics?.submitted_count ?? 0} submitted / {analytics?.total_registered ?? 0} registered
              </span>
            </div>

            <div className="progress-row">
              <div className="progress-meta">
                <span>Attendance Verification</span>
                <strong className="mono">{attendanceRate}%</strong>
              </div>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{ width: `${attendanceRate}%`, background: "#15803d" }}
                />
              </div>
              <span className="field-hint mono">
                {attendancePresent} present / {data.attendance.length} check-in records
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "8px",
              marginTop: "20px",
              paddingTop: "16px",
              borderTop: "1px solid var(--border-hairline)",
            }}
          >
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onNavigate("Seating Assignments")}
            >
              Manage Seating
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onNavigate("Question Bank")}
            >
              Question Bank
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onNavigate("Online Results")}
            >
              Publish Results
            </button>
          </div>
        </div>
      </div>

      <div className="surface-card">
        <div className="surface-header">
          <div>
            <h2>Online Exam Pass & Submission Overview</h2>
            <p>Cohort submission and pass rates across scheduled online examinations.</p>
          </div>
          <div style={{ display: "flex", gap: "16px", fontSize: "12px", color: "var(--ink-secondary)" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: "var(--accent-primary)" }} />
              Pass Rate (%)
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: "#cbd5e1" }} />
              Submission Rate (%)
            </span>
          </div>
        </div>

        {examBreakdown.length === 0 ? (
          <EmptyState
            title="No online exam analytics yet"
            description="Once students are registered and submit online examinations, comparative bar metrics will render here."
          />
        ) : (
          <div style={{ overflowX: "auto" }}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: `repeat(${Math.min(examBreakdown.length, 8)}, minmax(84px, 1fr))`,
                gap: "16px",
                alignItems: "end",
                minHeight: "200px",
                padding: "16px 8px 4px",
                borderBottom: "1px solid var(--border-hairline)",
              }}
            >
              {examBreakdown.slice(0, 8).map((item) => (
                <div
                  key={item.exam_id}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: "8px",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-end",
                      gap: "6px",
                      height: "145px",
                    }}
                  >
                    <div
                      title={`Pass Rate: ${item.pass_rate}%`}
                      style={{
                        width: "18px",
                        height: `${Math.max(4, (item.pass_rate / 100) * 140)}px`,
                        background: "var(--accent-primary)",
                        borderRadius: "4px 4px 0 0",
                      }}
                    />
                    <div
                      title={`Submission Rate: ${item.submission_rate}%`}
                      style={{
                        width: "18px",
                        height: `${Math.max(4, (item.submission_rate / 100) * 140)}px`,
                        background: "#cbd5e1",
                        borderRadius: "4px 4px 0 0",
                      }}
                    />
                  </div>
                  <div style={{ textAlign: "center" }}>
                    <div
                      className="mono"
                      style={{
                        fontSize: "11px",
                        fontWeight: 600,
                        color: "var(--ink-primary)",
                        maxWidth: "96px",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={item.exam_name}
                    >
                      {item.subject || item.exam_name}
                    </div>
                    <div className="mono" style={{ fontSize: "10.5px", color: "var(--ink-muted)" }}>
                      {item.pass_rate}% pass
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
