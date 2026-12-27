import { useState, useEffect } from "react";
import { getMyRegistrations, getStudentExamResult } from "../../api";
import { formatTime, formatDate } from "../../lib/utils";
import {
  DataTable,
  InlineAlert,
  SkeletonRows,
  StatusBadge,
} from "../../components/common";
import { Icon } from "../../components/icons";

export function StudentExaminationsPage({ onStartExam }) {
  const [registrations, setRegistrations] = useState([]);
  const [submittedExamIds, setSubmittedExamIds] = useState([]);
  const [loadingRegistrations, setLoadingRegistrations] = useState(true);
  const [registrationsError, setRegistrationsError] = useState("");

  async function fetchMyExaminations() {
    const response = await getMyRegistrations();
    const registrationList = response?.registrations ?? response?.data ?? [];
    const onlineRegistrations = registrationList.filter(
      (item) => String(item.mode ?? item.exam_mode ?? "").toUpperCase() === "ONLINE"
    );

    const resultChecks = await Promise.all(
      onlineRegistrations.map(async (item) => {
        try {
          const result = await getStudentExamResult(Number(item.exam_id));
          return String(result?.status ?? "").toUpperCase() === "SUBMITTED"
            ? Number(item.exam_id)
            : null;
        } catch {
          return null;
        }
      })
    );

    return {
      registrationList,
      submittedIds: resultChecks.filter((id) => id !== null),
    };
  }

  useEffect(() => {
    let cancelled = false;

    fetchMyExaminations()
      .then(({ registrationList, submittedIds }) => {
        if (cancelled) return;
        setRegistrations(registrationList);
        setSubmittedExamIds(submittedIds);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("My examinations loading error:", error);
        setRegistrationsError(
          error.message || "Unable to load your examination registrations."
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingRegistrations(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleRefreshExaminations() {
    setLoadingRegistrations(true);
    setRegistrationsError("");
    try {
      const { registrationList, submittedIds } = await fetchMyExaminations();
      setRegistrations(registrationList);
      setSubmittedExamIds(submittedIds);
    } catch (error) {
      console.error("My examinations loading error:", error);
      setRegistrationsError(
        error.message || "Unable to load your examination registrations."
      );
    } finally {
      setLoadingRegistrations(false);
    }
  }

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
          onClick={handleRefreshExaminations}
          disabled={loadingRegistrations}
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
              onClick={handleRefreshExaminations}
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
              onClick={handleRefreshExaminations}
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
                  <span
                    className="cell-subline"
                  >
                    {formatTime(item.start_time)} – {formatTime(item.end_time)}
                  </span>
                </>
              ),
            },
            {
              key: "mode",
              label: "Mode",
              render: (item) => {
                const mode = String(item.mode ?? item.exam_mode ?? "").toUpperCase();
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
                const mode = String(item.mode ?? item.exam_mode ?? "").toUpperCase();
                if (mode !== "ONLINE") {
                  return (
                    <div className="cell-actions">
                      <StatusBadge tone="neutral" icon="seating">
                        Offline hall
                      </StatusBadge>
                    </div>
                  );
                }
                const isSubmitted = submittedExamIds.includes(Number(item.exam_id));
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
                        Start exam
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
