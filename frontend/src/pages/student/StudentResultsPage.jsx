import { useEffect, useState } from "react";
import { getMyRegistrations, getStudentExamResult } from "../../api";
import { getList } from "../../lib/utils";
import {
  EmptyState,
  InlineAlert,
  SkeletonRows,
  StatCard,
  StatusBadge,
} from "../../components/common";
import { Icon } from "../../components/icons";

function formatStudentResultDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString("en-IN");
}

export function StudentResultsPage() {
  const [registrations, setRegistrations] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState("");
  const [examId, setExamId] = useState("");
  const [result, setResult] = useState(null);
  const [loadingResult, setLoadingResult] = useState(false);
  const [resultError, setResultError] = useState("");

  function applyRegistrations(response) {
    const list = getList(response, ["registrations", "data"]);
    setRegistrations(list);
    setExamId((previous) => previous || (list[0] ? String(list[0].exam_id) : ""));
  }

  function loadRegistrations() {
    setLoadingList(true);
    setListError("");
    getMyRegistrations()
      .then(applyRegistrations)
      .catch((error) =>
        setListError(error.message || "Unable to load your registered examinations.")
      )
      .finally(() => setLoadingList(false));
  }

  useEffect(() => {
    let cancelled = false;
    getMyRegistrations()
      .then((response) => {
        if (!cancelled) applyRegistrations(response);
      })
      .catch((error) => {
        if (!cancelled)
          setListError(
            error.message || "Unable to load your registered examinations."
          );
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function loadStudentResult(event) {
    event.preventDefault();
    const numericExamId = Number(examId);
    if (!Number.isInteger(numericExamId) || numericExamId <= 0) {
      setResultError("Select one of your registered examinations.");
      setResult(null);
      return;
    }

    setLoadingResult(true);
    setResultError("");
    setResult(null);

    try {
      const response = await getStudentExamResult(numericExamId);
      setResult(response);
    } catch (error) {
      const message = error.message || "Unable to load your examination result.";
      setResultError(
        message.toLowerCase().includes("not been published")
          ? "Your result has not been published by the administrator yet. Please check again later."
          : message
      );
    } finally {
      setLoadingResult(false);
    }
  }

  return (
    <section>
      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Select examination</h3>
          <span className="sheet-meta">Published results only</span>
        </div>
        <div className="sheet-body">
          {listError && (
            <InlineAlert
              tone="error"
              action={
                <button
                  type="button"
                  className="secondary-button small-button"
                  onClick={loadRegistrations}
                >
                  Retry
                </button>
              }
            >
              {listError}
            </InlineAlert>
          )}

          {loadingList ? (
            <SkeletonRows rows={2} label="Loading registered examinations" />
          ) : registrations.length === 0 ? (
            <EmptyState
              icon="results"
              title="No registered examinations"
              message="Results appear here after you are registered for an online examination and an administrator publishes them."
            />
          ) : (
            <form onSubmit={loadStudentResult}>
              <div className="form-group">
                <label htmlFor="student-result-exam-id">Registered examination</label>
                <select
                  id="student-result-exam-id"
                  value={examId}
                  onChange={(event) => {
                    setExamId(event.target.value);
                    setResult(null);
                    setResultError("");
                  }}
                  required
                >
                  <option value="">Select an examination</option>
                  {registrations.map((registration) => (
                    <option
                      key={registration.registration_id ?? registration.exam_id}
                      value={registration.exam_id}
                    >
                      {registration.exam_name || `Examination ${registration.exam_id}`}
                    </option>
                  ))}
                </select>
              </div>
              <div className="button-row">
                <button
                  type="submit"
                  className="primary-button"
                  disabled={loadingResult || !examId}
                >
                  <Icon name="results" size={15} />
                  {loadingResult ? "Loading result..." : "View my result"}
                </button>
              </div>
            </form>
          )}

          {resultError && <InlineAlert tone="warning">{resultError}</InlineAlert>}
        </div>
      </div>

      {result && (
        <div className="ledger-sheet">
          <div className="sheet-header">
            <h3>{result.exam_name || `Examination ${result.exam_id}`}</h3>
            <StatusBadge tone="success" icon="check">
              {result.status || "PUBLISHED"}
            </StatusBadge>
          </div>
          <div className="sheet-body">
            <p className="score-reveal" style={{ margin: "4px 0 18px" }}>
              {result.score ?? "—"} / {result.total_marks ?? "—"}
            </p>
            <div className="stats-grid">
              <StatCard
                title="Marks obtained"
                value={result.score ?? "—"}
                description="Your score"
              />
              <StatCard
                title="Total marks"
                value={result.total_marks ?? "—"}
                description="Maximum marks"
              />
              <StatCard
                title="Percentage"
                value={
                  result.percentage == null ? "—" : `${result.percentage}%`
                }
                description="Result percentage"
              />
              <StatCard
                title="Status"
                value={result.status || "—"}
                description="Attempt status"
              />
            </div>
            <div className="hall-detail-list" style={{ marginTop: 12 }}>
              <div className="hall-detail-row">
                <span>Started</span>
                <strong>{formatStudentResultDate(result.started_at)}</strong>
              </div>
              <div className="hall-detail-row">
                <span>Submitted</span>
                <strong>{formatStudentResultDate(result.submitted_at)}</strong>
              </div>
            </div>
            {result.message && (
              <InlineAlert tone="info">{result.message}</InlineAlert>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
