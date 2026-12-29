import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getAnalyticsOverview,
  getExamPerformance,
  getStudentPerformance,
} from "../../api";
import { getExamName, getExamMode } from "../../lib/utils";
import {
  DataTable,
  DelayedSkeleton,
  EmptyState,
  Field,
  InlineAlert,
  SelectField,
  StatusBadge,
} from "../../components/ui";

function formatPercent(value) {
  return value == null || value === "" ? "—" : `${Number(value).toFixed(1)}%`;
}

export function AnalyticsPage({ exams = [], students = [] }) {
  const [overview, setOverview] = useState(null);
  const [examIdState, setExamId] = useState("");
  const [examPerformance, setExamPerformance] = useState(null);
  const [studentId, setStudentId] = useState("");
  const [studentPerformance, setStudentPerformance] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [passingPercentage, setPassingPercentage] = useState("40");

  const defaultExam = exams.find((exam) => getExamMode(exam) === "ONLINE") || exams[0];
  const examId =
    examIdState || (defaultExam ? String(defaultExam.exam_id ?? defaultExam.id ?? "") : "");
  const autoLoadedRef = useRef("");

  const loadAnalytics = useCallback(async (targetExamId, thresholdVal, targetStudentId) => {
    const threshold = Number(thresholdVal);
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
      setError("Enter a passing percentage between 0 and 100.");
      return;
    }
    if (!targetExamId) {
      setError("Choose an examination first.");
      return;
    }

    setError("");
    setLoading(true);
    try {
      const promises = [
        getAnalyticsOverview(threshold),
        getExamPerformance(Number(targetExamId), threshold),
      ];
      if (targetStudentId) promises.push(getStudentPerformance(Number(targetStudentId)));

      const [overviewRes, examRes, studentRes] = await Promise.all(promises);
      setOverview(overviewRes);
      setExamPerformance(examRes);
      setStudentPerformance(studentRes || null);
    } catch (err) {
      setError(err.message || "Unable to load performance analytics.");
    } finally {
      setLoading(false);
    }
  }, []);

  // Automatically load the latest exam once available so Analytics is never blank on arrival.
  useEffect(() => {
    if (!examId || autoLoadedRef.current === examId) return;
    const timer = window.setTimeout(() => {
      autoLoadedRef.current = examId;
      loadAnalytics(examId, passingPercentage, studentId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [examId, passingPercentage, studentId, loadAnalytics]);

  async function handleApply() {
    await loadAnalytics(examId, passingPercentage, studentId);
  }

  // Build real 5-bucket mark distribution from examPerformance.students.
  const distributionBuckets = useMemo(() => {
    const buckets = [
      { label: "0–20", min: 0, max: 20, count: 0 },
      { label: "21–40", min: 20.0001, max: 40, count: 0 },
      { label: "41–60", min: 40.0001, max: 60, count: 0 },
      { label: "61–80", min: 60.0001, max: 80, count: 0 },
      { label: "81–100", min: 80.0001, max: 100, count: 0 },
    ];
    (examPerformance?.students || []).forEach((s) => {
      if (s.percentage == null || s.percentage === "") return;
      const pct = Number(s.percentage);
      const hit = buckets.find((b) => pct >= b.min && pct <= b.max);
      if (hit) hit.count += 1;
    });
    return buckets;
  }, [examPerformance]);

  const maxBucket = Math.max(1, ...distributionBuckets.map((b) => b.count));

  return (
    <section>
      <div className="ledger-sheet" style={{ marginBottom: 16 }}>
        <div className="sheet-header">
          <h3>Performance filters</h3>
        </div>
        <div className="sheet-body">
          <div className="field-row">
            <Field
              id="analytics-passing"
              label="Passing percentage"
              type="number"
              min="0"
              max="100"
              value={passingPercentage}
              onChange={(e) => setPassingPercentage(e.target.value)}
            />
            <SelectField
              id="analytics-exam"
              label="Examination"
              value={examId}
              onChange={(e) => setExamId(e.target.value)}
              options={[
                { value: "", label: "Choose an examination" },
                ...exams.map((exam) => ({
                  value: String(exam.exam_id ?? exam.id),
                  label: getExamName(exam),
                })),
              ]}
            />
          </div>
          <SelectField
            id="analytics-student"
            label="Student (optional history)"
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
            options={[
              { value: "", label: "All students" },
              ...students.map((s) => ({
                value: String(s.student_id ?? s.id),
                label: `${s.full_name || s.name || `Student ${s.student_id}`} (${s.register_number || s.student_id})`,
              })),
            ]}
          />
          <button type="button" className="primary-button" onClick={handleApply} disabled={loading || !examId}>
            {loading ? "Loading..." : "Apply filters"}
          </button>
          {error && <InlineAlert tone="error">{error}</InlineAlert>}
        </div>
      </div>

      {loading ? (
        <DelayedSkeleton rows={6} delayMs={150} label="Loading analytics" />
      ) : !overview ? (
        <div className="ledger-sheet">
          <EmptyState
            icon="analytics"
            title="Select filters to view analytics"
            message="Choose an examination and click Apply filters to load score summaries and mark distribution."
          />
        </div>
      ) : (
        <>
          <div className="stats-grid">
            <div className="stat-card">
              <p>Average score</p>
              <h2>{formatPercent(overview.average_percentage)}</h2>
            </div>
            <div className="stat-card">
              <p>Pass rate</p>
              <h2>
                {overview.passed_count + overview.failed_count > 0
                  ? `${((overview.passed_count / (overview.passed_count + overview.failed_count)) * 100).toFixed(1)}%`
                  : "—"}
              </h2>
            </div>
            <div className="stat-card">
              <p>Highest score</p>
              <h2>{formatPercent(overview.highest_percentage)}</h2>
            </div>
            <div className="stat-card">
              <p>Submissions</p>
              <h2>{overview.submitted_count}</h2>
            </div>
          </div>

          <div className="ledger-sheet" style={{ marginBottom: 16 }}>
            <div className="sheet-header">
              <h3>Mark distribution</h3>
              <span className="sheet-meta">{getExamName(examPerformance || {})}</span>
            </div>
            <div className="sheet-body">
              <div className="bar-chart" role="img" aria-label="Mark distribution across percentage buckets">
                {distributionBuckets.map((bucket) => (
                  <div className="bar-col" key={bucket.label}>
                    <span className="bar-value">{bucket.count}</span>
                    <div
                      className="bar-rect"
                      style={{ height: `${Math.max(4, (bucket.count / maxBucket) * 145)}px` }}
                    />
                  </div>
                ))}
              </div>
              <div className="bar-axis">
                {distributionBuckets.map((bucket) => (
                  <span key={bucket.label}>{bucket.label}</span>
                ))}
              </div>
            </div>
          </div>

          {examPerformance && (
            <div style={{ marginBottom: 16 }}>
              <DataTable
                caption="Candidate performance breakdown"
                rows={examPerformance.students || []}
                emptyMessage="No candidates registered for this examination."
                columns={[
                  { key: "register_number", label: "Register no." },
                  { key: "student_name", label: "Student" },
                  { key: "score", label: "Score", render: (r) => `${r.score ?? "—"} / ${r.total_marks ?? "—"}` },
                  {
                    key: "percentage",
                    label: "Percentage",
                    render: (r) => (
                      <span>
                        {formatPercent(r.percentage)}
                        {r.percentage != null && (
                          <span className="inline-bar-track" aria-hidden="true">
                            <span
                              className="inline-bar-fill"
                              style={{ width: `${Math.max(0, Math.min(100, Number(r.percentage)))}%` }}
                            />
                          </span>
                        )}
                      </span>
                    ),
                  },
                  {
                    key: "result",
                    label: "Result",
                    render: (r) =>
                      r.result ? (
                        <StatusBadge tone={String(r.result).toUpperCase().includes("PASS") ? "success" : "danger"}>
                          {r.result}
                        </StatusBadge>
                      ) : (
                        "—"
                      ),
                  },
                ]}
              />
            </div>
          )}

          {studentPerformance && (
            <div className="ledger-sheet">
              <div className="sheet-header">
                <h3>{studentPerformance.student_name}</h3>
                <span className="sheet-meta">{studentPerformance.register_number}</span>
              </div>
              <DataTable
                caption="Student examination history"
                rows={studentPerformance.examinations || []}
                emptyMessage="No examinations recorded for this student."
                columns={[
                  { key: "exam_name", label: "Exam" },
                  { key: "subject", label: "Subject" },
                  { key: "score", label: "Score", render: (r) => `${r.score ?? "—"} / ${r.total_marks ?? "—"}` },
                  { key: "percentage", label: "Percentage", render: (r) => formatPercent(r.percentage) },
                  { key: "status", label: "Status" },
                ]}
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}
