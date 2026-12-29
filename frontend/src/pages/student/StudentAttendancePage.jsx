import { useQuery } from "@tanstack/react-query";
import { getMyAttendance } from "../../api";
import { queryKeys } from "../../lib/queryClient";
import { formatDate, formatTime } from "../../lib/utils";
import { DataTable, InlineAlert, StatusBadge } from "../../components/common";

function formatCheckIn(value) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? String(value)
    : d.toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
}

export function StudentAttendancePage() {
  const attendanceQuery = useQuery({
    queryKey: queryKeys.myAttendance,
    queryFn: getMyAttendance,
  });

  const summary = attendanceQuery.data?.summary || {};
  const records = attendanceQuery.data?.attendance_history || [];
  const recordedSessions = Number(summary.recorded_sessions || 0);
  const pct = summary.attendance_percentage;

  return (
    <section>
      <div className="today-v4-kpi-grid" style={{ marginBottom: 16 }}>
        <div className="glass-card glass-card--lime">
          <div className="kpi-card-top">
            <span className="kpi-card-label">Overall attendance</span>
          </div>
          <p className="kpi-card-value">
            {attendanceQuery.isLoading
              ? "—"
              : pct !== null && pct !== undefined
                ? `${pct}%`
                : "—"}
          </p>
          <p className="kpi-card-sub">
            {recordedSessions > 0
              ? `Across ${recordedSessions} recorded session${recordedSessions === 1 ? "" : "s"}`
              : "No attendance recorded yet"}
          </p>
        </div>

        <div className="glass-card glass-card--blue">
          <div className="kpi-card-top">
            <span className="kpi-card-label">Present</span>
          </div>
          <p className="kpi-card-value">
            {attendanceQuery.isLoading ? "—" : summary.present ?? 0}
          </p>
          <p className="kpi-card-sub">Verified check-ins</p>
        </div>

        <div className="glass-card glass-card--orange">
          <div className="kpi-card-top">
            <span className="kpi-card-label">Absent</span>
          </div>
          <p className="kpi-card-value">
            {attendanceQuery.isLoading ? "—" : summary.absent ?? 0}
          </p>
          <p className="kpi-card-sub">
            {summary.unrecorded
              ? `${summary.unrecorded} not yet recorded`
              : "Recorded absences"}
          </p>
        </div>
      </div>

      {attendanceQuery.isError && (
        <InlineAlert
          tone="error"
          action={
            <button
              type="button"
              className="secondary-button small-button"
              onClick={() => attendanceQuery.refetch()}
            >
              Retry
            </button>
          }
        >
          {attendanceQuery.error?.message || "Unable to load your attendance records."}
        </InlineAlert>
      )}

      <DataTable
        caption="Your examination attendance records"
        loading={attendanceQuery.isLoading}
        rows={records}
        emptyMessage="No examination registrations or attendance records are linked to your account yet."
        columns={[
          {
            key: "exam_name",
            label: "Examination",
            render: (row) => (
              <>
                <strong>{row.exam_name}</strong>
                <span className="cell-subline">{row.subject || "—"}</span>
              </>
            ),
          },
          {
            key: "schedule",
            label: "Date & session",
            render: (row) => (
              <>
                {formatDate(row.exam_date)}
                <span className="cell-subline">
                  {formatTime(row.start_time)}–{formatTime(row.end_time)}
                </span>
              </>
            ),
          },
          {
            key: "hall",
            label: "Hall & seat",
            render: (row) => {
              if (row.room_name) {
                return (
                  <>
                    <strong>{row.room_name}</strong>
                    <span className="cell-subline">
                      {row.seat_number ? `Seat ${row.seat_number}` : "Assigned"}
                    </span>
                  </>
                );
              }
              return row.mode === "ONLINE" ? "Online" : "—";
            },
          },
          {
            key: "method",
            label: "Method",
            render: (row) => {
              if (!row.verification_method) return "—";
              return row.verification_method === "QR" ? "QR" : "Manual";
            },
          },
          {
            key: "checked_in_at",
            label: "Recorded at",
            render: (row) => formatCheckIn(row.checked_in_at),
          },
          {
            key: "attendance_status",
            label: "Status",
            render: (row) => {
              const status = row.attendance_status;
              return (
                <div className="cell-actions">
                  {status === "PRESENT" ? (
                    <StatusBadge tone="success" icon="check">
                      Present
                    </StatusBadge>
                  ) : status === "ABSENT" ? (
                    <StatusBadge tone="warning" icon="warning">
                      Absent
                    </StatusBadge>
                  ) : (
                    <StatusBadge tone="neutral">Not recorded</StatusBadge>
                  )}
                </div>
              );
            },
          },
        ]}
      />
    </section>
  );
}
