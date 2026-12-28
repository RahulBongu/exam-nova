import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { getMyExamHistory } from "../../api";
import { queryKeys } from "../../lib/queryClient";
import { formatDate, formatTime } from "../../lib/utils";
import { DataTable, InlineAlert, StatusBadge } from "../../components/common";

const STATUS_META = {
  RESULTS_PUBLISHED: { label: "Results published", tone: "success", icon: "check" },
  SUBMITTED: { label: "Submitted", tone: "info", icon: "check" },
  IN_PROGRESS: { label: "In progress", tone: "warning", icon: "clock" },
  AVAILABLE: { label: "Open now", tone: "success", icon: "online" },
  UPCOMING: { label: "Upcoming", tone: "info", icon: "calendar" },
  ENDED: { label: "Ended", tone: "neutral" },
  OFFLINE: { label: "Offline hall", tone: "warning", icon: "rooms" },
};

export function StudentHistoryPage() {
  const historyQuery = useQuery({
    queryKey: queryKeys.myHistory,
    queryFn: getMyExamHistory,
  });

  const rows = historyQuery.data?.history || [];

  return (
    <section>
      {historyQuery.isError && (
        <InlineAlert
          tone="error"
          action={
            <button
              type="button"
              className="secondary-button small-button"
              onClick={() => historyQuery.refetch()}
            >
              Retry
            </button>
          }
        >
          {historyQuery.error?.message || "Unable to load your examination history."}
        </InlineAlert>
      )}

      <DataTable
        caption="Your complete examination history"
        loading={historyQuery.isLoading}
        rows={rows}
        emptyMessage="No examinations are linked to your account yet."
        columns={[
          {
            key: "exam_name",
            label: "Examination",
            render: (row) => (
              <>
                <strong>{row.exam_name}</strong>
                <span className="cell-subline">
                  {row.subject || "—"} — {row.mode === "ONLINE" ? "Online" : "Offline"}
                </span>
              </>
            ),
          },
          {
            key: "schedule",
            label: "Date & time",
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
            label: "Hall / seat",
            render: (row) =>
              row.room_name ? (
                <>
                  <strong>{row.room_name}</strong>
                  <span className="cell-subline">
                    {row.seat_number ? `Seat ${row.seat_number}` : "Assigned"}
                  </span>
                </>
              ) : row.mode === "ONLINE" ? (
                "Online paper"
              ) : (
                "Not assigned"
              ),
          },
          {
            key: "status",
            label: "Status",
            render: (row) => {
              const meta = STATUS_META[row.display_status] || {
                label: row.display_status || "Registered",
                tone: "neutral",
              };
              return (
                <StatusBadge tone={meta.tone} icon={meta.icon}>
                  {meta.label}
                </StatusBadge>
              );
            },
          },
          {
            key: "outcome",
            label: "Outcome / action",
            render: (row) => {
              if (row.results_published && row.attempt_status === "SUBMITTED" && row.score !== null) {
                return (
                  <div className="cell-actions">
                    <Link to="/student/results" className="today-pill-tag today-pill-tag--lime" viewTransition>
                      {row.score}/{row.total_marks} ({row.percentage}%)
                    </Link>
                  </div>
                );
              }
              if (row.display_status === "AVAILABLE" || row.display_status === "IN_PROGRESS") {
                return (
                  <div className="cell-actions">
                    <Link
                      to={`/student/exams/${row.exam_id}`}
                      state={{ exam: row }}
                      className="primary-button small-button"
                      viewTransition
                    >
                      {row.display_status === "IN_PROGRESS" ? "Resume" : "Open exam"}
                    </Link>
                  </div>
                );
              }
              if (row.attempt_status === "SUBMITTED") {
                return <div className="cell-actions">Awaiting publication</div>;
              }
              if (row.attendance_status === "PRESENT") {
                return <div className="cell-actions">Checked in</div>;
              }
              return <div className="cell-actions">—</div>;
            },
          },
        ]}
      />
    </section>
  );
}
