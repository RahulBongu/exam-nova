import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getMyPublishedResults } from "../../api";
import { queryKeys } from "../../lib/queryClient";
import { formatDate } from "../../lib/utils";
import {
  DataTable,
  EmptyState,
  InlineAlert,
  StatCard,
  StatusBadge,
} from "../../components/common";

function formatResultTimestamp(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

export function StudentResultsPage() {
  const resultsQuery = useQuery({
    queryKey: queryKeys.myResults,
    queryFn: getMyPublishedResults,
  });

  const [selectedExamId, setSelectedExamId] = useState(null);

  const data = resultsQuery.data;
  const results = data?.results || [];
  const selected =
    results.find((r) => Number(r.exam_id) === Number(selectedExamId)) ||
    results[0] ||
    null;

  return (
    <section>
      <div className="today-v4-kpi-grid" style={{ marginBottom: 16 }}>
        <div className="glass-card glass-card--lime">
          <div className="kpi-card-top">
            <span className="kpi-card-label">Published results</span>
          </div>
          <p className="kpi-card-value">
            {resultsQuery.isLoading ? "—" : data?.published_count ?? 0}
          </p>
          <p className="kpi-card-sub">
            {data?.submitted_count ?? 0} submitted attempt{(data?.submitted_count ?? 0) === 1 ? "" : "s"}
          </p>
        </div>

        <div className="glass-card glass-card--blue">
          <div className="kpi-card-top">
            <span className="kpi-card-label">Average percentage</span>
          </div>
          <p className="kpi-card-value">
            {resultsQuery.isLoading
              ? "—"
              : data?.average_percentage !== null && data?.average_percentage !== undefined
                ? `${data.average_percentage}%`
                : "—"}
          </p>
          <p className="kpi-card-sub">Across published submitted exams</p>
        </div>

        <div className="glass-card glass-card--orange">
          <div className="kpi-card-top">
            <span className="kpi-card-label">Passed</span>
          </div>
          <p className="kpi-card-value">
            {resultsQuery.isLoading ? "—" : data?.pass_count ?? 0}
          </p>
          <p className="kpi-card-sub">
            Passing threshold {data?.passing_percentage ?? 40}%
          </p>
        </div>
      </div>

      {resultsQuery.isError && (
        <InlineAlert
          tone="error"
          action={
            <button
              type="button"
              className="secondary-button small-button"
              onClick={() => resultsQuery.refetch()}
            >
              Retry
            </button>
          }
        >
          {resultsQuery.error?.message || "Unable to load your published results."}
        </InlineAlert>
      )}

      {selected && selected.status === "SUBMITTED" && (
        <div className="ledger-sheet" style={{ marginBottom: 16 }}>
          <div className="sheet-header">
            <h3>{selected.exam_name}</h3>
            <StatusBadge tone={selected.passed ? "success" : "warning"} icon={selected.passed ? "check" : "warning"}>
              {selected.passed ? "Pass" : "Below threshold"}
            </StatusBadge>
          </div>
          <div className="sheet-body">
            <p className="score-reveal" style={{ margin: "4px 0 18px" }}>
              {selected.score ?? "—"} / {selected.total_marks ?? "—"}
            </p>
            <div className="stats-grid">
              <StatCard
                title="Marks obtained"
                value={selected.score ?? "—"}
                description="Your score"
              />
              <StatCard
                title="Total marks"
                value={selected.total_marks ?? "—"}
                description="Maximum marks"
              />
              <StatCard
                title="Percentage"
                value={selected.percentage === null ? "—" : `${selected.percentage}%`}
                description="Result percentage"
              />
              <StatCard
                title="Publication"
                value="Published"
                description="Released by office"
              />
            </div>
            <div className="hall-detail-list" style={{ marginTop: 12 }}>
              <div className="hall-detail-row">
                <span>Started</span>
                <strong>{formatResultTimestamp(selected.started_at)}</strong>
              </div>
              <div className="hall-detail-row">
                <span>Submitted</span>
                <strong>{formatResultTimestamp(selected.submitted_at)}</strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {!resultsQuery.isLoading && results.length === 0 ? (
        <div className="ledger-sheet">
          <EmptyState
            icon="results"
            title="No published results yet"
            message="Marks appear here only after an administrator publishes results for your registered examinations."
          />
        </div>
      ) : (
        <DataTable
          caption="Your published examination results"
          loading={resultsQuery.isLoading}
          rows={results}
          emptyMessage="No published results are available yet."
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
              key: "exam_date",
              label: "Exam date",
              render: (row) => formatDate(row.exam_date),
            },
            {
              key: "marks",
              label: "Marks",
              render: (row) =>
                row.status === "SUBMITTED" && row.score !== null
                  ? `${row.score} / ${row.total_marks}`
                  : "—",
            },
            {
              key: "percentage",
              label: "Percentage",
              render: (row) => (row.percentage !== null ? `${row.percentage}%` : "—"),
            },
            {
              key: "status",
              label: "Status",
              render: (row) => {
                if (row.status !== "SUBMITTED") {
                  return <StatusBadge tone="neutral">Not submitted</StatusBadge>;
                }
                return (
                  <StatusBadge tone={row.passed ? "success" : "warning"}>
                    {row.passed ? "Pass" : "Below threshold"}
                  </StatusBadge>
                );
              },
            },
            {
              key: "action",
              label: "Action",
              render: (row) => (
                <div className="cell-actions">
                  {row.status === "SUBMITTED" ? (
                    <button
                      type="button"
                      className="secondary-button small-button"
                      onClick={() => setSelectedExamId(row.exam_id)}
                    >
                      View details
                    </button>
                  ) : (
                    "—"
                  )}
                </div>
              ),
            },
          ]}
        />
      )}
    </section>
  );
}
