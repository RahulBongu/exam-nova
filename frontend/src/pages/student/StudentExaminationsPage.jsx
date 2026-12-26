import { useState, useEffect } from "react";
import { getMyRegistrations, getStudentExamResult } from "../../api";
import { getList, formatTime, formatDate } from "../../lib/utils";
import { DataTable } from "../../components/common";
import { Icon } from "../../components/icons";

export function StudentExaminationsPage({ onStartExam }) {
  const [registrations, setRegistrations] = useState([]);
  const [submittedExamIds, setSubmittedExamIds] = useState([]);
  const [loadingRegistrations, setLoadingRegistrations] = useState(true);
  const [registrationsError, setRegistrationsError] = useState("");

  async function fetchMyExaminations() {
    const response = await getMyRegistrations();
    const registrationList = getList(response, ["registrations", "data"]);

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
          // No submitted result was found for this examination.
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
        setRegistrations([]);
        setSubmittedExamIds([]);
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingRegistrations(false);
        }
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
      setRegistrations([]);
      setSubmittedExamIds([]);
    } finally {
      setLoadingRegistrations(false);
    }
  }

  function formatRegistrationDate(value) {
    if (!value) return "—";

    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? String(value)
      : date.toLocaleString("en-IN");
  }

  if (loadingRegistrations) {
    return (
      <div className="table-container">
        <h2>My Examinations</h2>
        <p>Loading your examination registrations...</p>
      </div>
    );
  }

  return (
    <section>
      <div className="table-container">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <div>
            <h2>My Examinations</h2>
            <p>View the examinations for which you are registered.</p>
          </div>
          <button
            type="button"
            className="primary-button"
            onClick={handleRefreshExaminations}
            disabled={loadingRegistrations}
          >
            Refresh
          </button>
        </div>

        {registrationsError && (
          <p role="alert" style={{ color: "var(--danger-text)", marginTop: "16px" }}>
            {registrationsError}
          </p>
        )}

        {!registrationsError && registrations.length === 0 && (
          <p style={{ marginTop: "18px" }}>
            You are not currently registered for any examinations.
          </p>
        )}

        {registrations.length > 0 && (
          <>
            <p style={{ marginTop: "18px" }}>
              Total registered examinations: <strong>{registrations.length}</strong>
            </p>
            <DataTable
              rows={registrations}
              emptyMessage="No examination registrations found."
              columns={[
                {
                  key: "registration_id",
                  label: "Registration ID",
                  render: (item) => item.registration_id ?? "—",
                },
                {
                  key: "exam_id",
                  label: "Examination ID",
                  render: (item) => item.exam_id ?? "—",
                },
                {
                  key: "exam_name",
                  label: "Examination Name",
                  render: (item) => item.exam_name ?? `Exam ${item.exam_id ?? ""}`,
                },
                {
                  key: "exam_date",
                  label: "Examination Date",
                  render: (item) => formatDate(item.exam_date),
                },
                {
                  key: "start_time",
                  label: "Start Time",
                  render: (item) => formatTime(item.start_time),
                },
                {
                  key: "end_time",
                  label: "End Time",
                  render: (item) => formatTime(item.end_time),
                },
                {
                  key: "mode",
                  label: "Examination Mode",
                  render: (item) => item.mode ?? item.exam_mode ?? "—",
                },
                {
                  key: "action",
                  label: "Action",
                  render: (item) => {
                    if (
                      String(item.mode ?? item.exam_mode ?? "").toUpperCase() !== "ONLINE"
                    ) {
                      return <span>Offline Exam</span>;
                    }

                    const isSubmitted = submittedExamIds.includes(
                      Number(item.exam_id)
                    );

                    return isSubmitted ? (
                      <span className="badge badge-online">
                        <Icon name="check" size={12} weight="bold" />
                        Completed
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="primary-button"
                        onClick={() => onStartExam(item)}
                      >
                        Start Exam
                      </button>
                    );
                  },
                },
                {
                  key: "registered_at",
                  label: "Registered At",
                  render: (item) => formatRegistrationDate(item.registered_at),
                },
              ]}
            />
          </>
        )}
      </div>
    </section>
  );
}
