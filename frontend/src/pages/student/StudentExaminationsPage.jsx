import { useQuery } from "@tanstack/react-query";
import { getMyExamHistory } from "../../api";
import { queryKeys } from "../../lib/queryClient";
import { formatTime, formatDate } from "../../lib/utils";
import {
  DataTable,
  InlineAlert,
  SkeletonRows,
  StatusBadge,
} from "../../components/common";
import { Icon } from "../../components/icons";

export function StudentExaminationsPage({ onStartExam }) {
  const historyQuery = useQuery({
    queryKey: queryKeys.myHistory,
    queryFn: getMyExamHistory,
  });

  const registrations = historyQuery.data?.history || [];
  const loadingRegistrations = historyQuery.isLoading;
  const registrationsError = historyQuery.isError
    ? historyQuery.error?.message || "Unable to load your examination registrations."
    : "";

  return (
    <section>
      <div className="sheet-toolbar">
        <div>
          <h3>Registered examinations</h3>
          <p>
            Answers save automatically. Submitting is final, and timers are
            server-enforced.
          </p>
        </div>
        <button
          type="button"
          className="secondary-button small-button"
          onClick={() => historyQuery.refetch()}
          disabled={loadingRegistrations || historyQuery.isFetching}
        >
          <Icon name="arrowRight" size={14} />
          Refresh
        </button>
      </div>

      {registrationsError && (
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
          {registrationsError}
        </InlineAlert>
      )}

      {loadingRegistrations ? (
        <div className="ledger-sheet">
          <SkeletonRows rows={4} label="Loading registered examinations" />
        </div>
      ) : (
        <DataTable
          caption="Your registered examinations"
          rows={registrations}
          emptyMessage="You are not currently registered for any examinations. Contact your examination office if this looks incorrect."
          emptyAction={
            <button
              type="button"
              className="secondary-button small-button"
              onClick={() => historyQuery.refetch()}
            >
              Refresh
            </button>
          }
          columns={[
            {
              key: "exam_name",
              label: "Examination",
              render: (item) => (
                <>
                  <strong>
                    {item.exam_name || `Examination ${item.exam_id ?? ""}`}
                  </strong>
                  <span className="cell-subline">
                    Registered{" "}
                    {item.registered_at
                      ? new Date(item.registered_at).toLocaleDateString("en-IN")
                      : "—"}
                  </span>
                </>
              ),
            },
            {
              key: "schedule",
              label: "Date & time",
              render: (item) => (
                <>
                  {formatDate(item.exam_date)}
                  <span className="cell-subline">
                    {formatTime(item.start_time)} – {formatTime(item.end_time)}
                  </span>
                </>
              ),
            },
            {
              key: "mode",
              label: "Mode",
              render: (item) => {
                const mode = String(item.mode ?? "").toUpperCase();
                const label = mode === "ONLINE" ? "Online" : mode === "OFFLINE" ? "Offline" : mode || "Unspecified";
                return (
                  <StatusBadge
                    tone={mode === "ONLINE" ? "info" : "warning"}
                    icon={mode === "ONLINE" ? "online" : "rooms"}
                  >
                    {label}
                  </StatusBadge>
                );
              },
            },
            {
              key: "action",
              label: "Status / action",
              render: (item) => {
                const mode = String(item.mode ?? "").toUpperCase();
                if (mode !== "ONLINE") {
                  return (
                    <div className="cell-actions">
                      <StatusBadge tone="neutral" icon="seating">
                        {item.room_name
                          ? `${item.room_name}${item.seat_number ? `, Seat ${item.seat_number}` : ""}`
                          : "Offline hall"}
                      </StatusBadge>
                    </div>
                  );
                }
                const isSubmitted = item.attempt_status === "SUBMITTED";
                return (
                  <div className="cell-actions">
                    {isSubmitted ? (
                      <StatusBadge tone="success" icon="check">
                        Completed
                      </StatusBadge>
                    ) : (
                      <button
                        type="button"
                        className="primary-button small-button"
                        onClick={() => onStartExam(item)}
                      >
                        {item.attempt_status === "IN_PROGRESS" ? "Resume exam" : "Start exam"}
                        <Icon name="arrowRight" size={14} />
                      </button>
                    )}
                  </div>
                );
              },
            },
          ]}
        />
      )}
    </section>
  );
}
