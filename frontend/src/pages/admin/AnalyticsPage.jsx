import { useEffect, useState } from "react";
import { ChartBar, Funnel } from "@phosphor-icons/react";
import {
  getAnalyticsOverview,
  getExamPerformance,
  getStudentPerformance,
} from "../../api";
import {
  Alert,
  Badge,
  DataTable,
  SkeletonRows,
  StatCard,
} from "../../components/ui/UiKit";
import { formatDate, getExamId, getExamMode, getExamName } from "../../utils/format";

export default function AnalyticsPage({ exams = [], students = [] }) {
  const onlineExams = exams.filter((e) => getExamMode(e) === "ONLINE");

  const [passingPercentage, setPassingPercentage] = useState("40");
  const [selectedExamId, setSelectedExamId] = useState("");
  const activeExamId =
    selectedExamId || (onlineExams[0] ? String(getExamId(onlineExams[0])) : "");
  const [studentId, setStudentId] = useState("");

  const [overview, setOverview] = useState(null);
  const [loadingOverview, setLoadingOverview] = useState(true);

  const [examPerfState, setExamPerfState] = useState({ key: "", data: null });
  const [studentPerfState, setStudentPerfState] = useState({ id: "", data: null });
  const [error, setError] = useState("");

  const threshold = Math.min(100, Math.max(0, Number(passingPercentage) || 40));
  const examQueryKey = activeExamId ? `${activeExamId}:${threshold}` : "";
  const loadingExam = Boolean(examQueryKey) && examPerfState.key !== examQueryKey;
  const examPerf = examPerfState.key === examQueryKey ? examPerfState.data : null;

  const loadingStudent = Boolean(studentId) && studentPerfState.id !== studentId;
  const studentPerf =
    studentId && studentPerfState.id === studentId ? studentPerfState.data : null;

  useEffect(() => {
    let cancelled = false;
    getAnalyticsOverview(threshold)
      .then((res) => {
        if (!cancelled) {
          setOverview(res);
          setError("");
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Unable to load analytics overview.");
      })
      .finally(() => {
        if (!cancelled) setLoadingOverview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [threshold]);

  useEffect(() => {
    if (!activeExamId) return;
    let cancelled = false;
    const key = `${activeExamId}:${threshold}`;
    getExamPerformance(Number(activeExamId), threshold)
      .then((res) => {
        if (!cancelled) setExamPerfState({ key, data: res });
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Unable to load exam performance.");
      });
    return () => {
      cancelled = true;
    };
  }, [activeExamId, threshold]);

  useEffect(() => {
    if (!studentId) return;
    let cancelled = false;
    getStudentPerformance(Number(studentId))
      .then((res) => {
        if (!cancelled) setStudentPerfState({ id: studentId, data: res });
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Unable to load student performance.");
      });
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  const pct = (v) => `${Number(v ?? 0).toFixed(1)}%`;
  const passedCount = overview?.passed_count ?? 0;
  const failedCount = overview?.failed_count ?? 0;
  const passTotal = passedCount + failedCount;
  const passWidth = passTotal > 0 ? (passedCount / passTotal) * 100 : 0;

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>Performance Analytics</h1>
          <p>Cohort pass thresholds, exam-level score distributions, and individual student progress.</p>
        </div>
        <div className="page-actions">
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Funnel size={16} color="var(--ink-muted)" />
            <label htmlFor="pass-threshold" style={{ fontSize: "13px", fontWeight: 600 }}>
              Pass Threshold (%)
            </label>
            <input
              id="pass-threshold"
              type="number"
              min="0"
              max="100"
              className="input mono"
              style={{ width: "86px" }}
              value={passingPercentage}
              onChange={(e) => setPassingPercentage(e.target.value)}
            />
          </div>
        </div>
      </div>

      {error && <Alert tone="danger">{error}</Alert>}

      <div className="surface-card">
        <div className="surface-header">
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <ChartBar size={18} color="var(--accent-primary)" />
            <div>
              <h2>Institution Overview (Online Assessments)</h2>
              <p>Aggregated across all submitted online examination attempts.</p>
            </div>
          </div>
        </div>

        {loadingOverview ? (
          <SkeletonRows count={3} />
        ) : overview ? (
          <>
            <div className="kpi-grid">
              <StatCard
                title="Total Enrollments"
                value={overview.total_registered}
                meta={`${overview.submitted_count} Submitted`}
              />
              <StatCard
                title="Submission Rate"
                value={pct(overview.submission_rate)}
                meta={`${overview.pending_count} Pending`}
              />
              <StatCard
                title="Average Score"
                value={pct(overview.average_percentage)}
                meta={`High ${pct(overview.highest_percentage)}`}
              />
              <StatCard
                title="Passed Candidates"
                value={overview.passed_count}
                meta={`Failed ${overview.failed_count}`}
              />
            </div>

            <div
              style={{
                padding: "16px",
                border: "1px solid var(--border-hairline)",
                borderRadius: "var(--radius-md)",
                background: "var(--bg-subtle)",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px", fontSize: "13px" }}>
                <strong>Pass / Fail Ratio (Threshold: {overview.passing_percentage}%)</strong>
                <span className="mono">
                  {passedCount} Passed · {failedCount} Failed
                </span>
              </div>
              <div
                style={{
                  display: "flex",
                  height: "12px",
                  borderRadius: "999px",
                  overflow: "hidden",
                  background: "var(--border-hairline)",
                }}
              >
                <div style={{ width: `${passWidth}%`, background: "#15803d" }} />
                <div style={{ width: `${passTotal > 0 ? 100 - passWidth : 0}%`, background: "#dc2626" }} />
              </div>
            </div>
          </>
        ) : null}
      </div>

      <div className="surface-card">
        <div className="surface-header">
          <div>
            <h2>Exam-Wise Breakdown</h2>
            <p>Inspect candidate performance for a specific examination.</p>
          </div>
          <select
            className="select"
            style={{ width: "auto", minWidth: "240px" }}
            value={activeExamId}
            onChange={(e) => setSelectedExamId(e.target.value)}
          >
            <option value="">Choose an examination</option>
            {exams.map((ex) => (
              <option key={getExamId(ex)} value={getExamId(ex)}>
                {getExamName(ex)} ({ex.mode})
              </option>
            ))}
          </select>
        </div>

        {loadingExam ? (
          <SkeletonRows count={4} />
        ) : examPerf ? (
          <>
            <div className="kpi-grid">
              <StatCard title="Registered" value={examPerf.total_registered} />
              <StatCard title="Submitted" value={examPerf.submitted_count} />
              <StatCard title="Average" value={pct(examPerf.average_percentage)} />
              <StatCard
                title="Passed"
                value={examPerf.passed_count}
                meta={`Failed ${examPerf.failed_count}`}
              />
            </div>

            <DataTable
              rows={examPerf.students || []}
              rowKey={(row) => row.student_id}
              searchPlaceholder="Search student..."
              searchKeys={["student_name", "register_number", "result"]}
              columns={[
                {
                  key: "register_number",
                  label: "Register No.",
                  render: (r) => <span className="mono">{r.register_number}</span>,
                },
                { key: "student_name", label: "Candidate" },
                {
                  key: "score",
                  label: "Score",
                  render: (r) => (
                    <span className="mono">
                      {r.score} / {r.total_marks}
                    </span>
                  ),
                },
                {
                  key: "percentage",
                  label: "Percentage",
                  render: (r) => <span className="mono">{pct(r.percentage)}</span>,
                },
                {
                  key: "result",
                  label: "Outcome",
                  render: (r) => (
                    <Badge
                      tone={
                        r.result === "PASS"
                          ? "success"
                          : r.result === "FAIL"
                            ? "danger"
                            : "warning"
                      }
                    >
                      {r.result}
                    </Badge>
                  ),
                },
              ]}
            />
          </>
        ) : null}
      </div>

      <div className="surface-card">
        <div className="surface-header">
          <div>
            <h2>Individual Student Drilldown</h2>
            <p>Track one student&apos;s performance across all enrolled examinations.</p>
          </div>
          <select
            className="select"
            style={{ width: "auto", minWidth: "240px" }}
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
          >
            <option value="">Select a student...</option>
            {students.map((st) => (
              <option key={st.student_id} value={st.student_id}>
                {st.register_number} — {st.full_name}
              </option>
            ))}
          </select>
        </div>

        {loadingStudent ? (
          <SkeletonRows count={3} />
        ) : studentPerf ? (
          <>
            <div className="kpi-grid">
              <StatCard title="Enrolled Exams" value={studentPerf.total_examinations} />
              <StatCard title="Submitted" value={studentPerf.submitted_examinations} />
              <StatCard title="Pending" value={studentPerf.pending_examinations} />
              <StatCard title="Average Score" value={pct(studentPerf.average_percentage)} />
            </div>

            <DataTable
              rows={studentPerf.examinations || []}
              rowKey={(r) => r.exam_id}
              searchable={false}
              columns={[
                { key: "exam_name", label: "Examination" },
                { key: "subject", label: "Subject" },
                {
                  key: "exam_date",
                  label: "Date",
                  render: (r) => <span className="mono">{formatDate(r.exam_date)}</span>,
                },
                {
                  key: "score",
                  label: "Score",
                  render: (r) => (
                    <span className="mono">
                      {r.score} / {r.total_marks}
                    </span>
                  ),
                },
                {
                  key: "percentage",
                  label: "Percentage",
                  render: (r) => <span className="mono">{pct(r.percentage)}</span>,
                },
                {
                  key: "status",
                  label: "Status",
                  render: (r) => (
                    <Badge tone={r.status === "SUBMITTED" ? "success" : "neutral"}>
                      {r.status}
                    </Badge>
                  ),
                },
              ]}
            />
          </>
        ) : (
          <p style={{ color: "var(--ink-muted)", fontSize: "13.5px", margin: 0 }}>
            Choose a student from the dropdown above to inspect their individual exam performance.
          </p>
        )}
      </div>
    </section>
  );
}
