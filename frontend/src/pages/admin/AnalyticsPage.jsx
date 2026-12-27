import { useState } from "react";
import {
  getAnalyticsOverview,
  getExamPerformance,
  getStudentPerformance,
} from "../../api";
import { getExamName, getExamMode } from "../../lib/utils";
import {
  DataTable,
  InlineAlert,
  SkeletonRows,
  StatCard,
} from "../../components/common";
import { Icon } from "../../components/icons";

function formatPercent(value) {
  return value == null || value === ""
    ? "—"
    : `${Number(value).toFixed(2)}%`;
}

function formatAnalyticsDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString("en-IN");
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

  const defaultExam =
    exams.find((exam) => getExamMode(exam) === "ONLINE") || exams[0];
  const examId =
    examIdState || (defaultExam ? String(defaultExam.exam_id ?? defaultExam.id ?? "") : "");

  async function handleApplyAnalytics() {
    const threshold = Number(passingPercentage);
    if (
      passingPercentage.trim() === "" ||
      !Number.isFinite(threshold) ||
      threshold < 0 ||
      threshold > 100
    ) {
      setError("Enter a passing percentage between 0 and 100.");
      return;
    }
    if (!examId || !studentId) {
      setError("Select an examination and a student before applying the filters.");
      return;
    }

    setError("");
    setLoading(true);
    try {
      const [overviewResult, examResult, studentResult] = await Promise.all([
        getAnalyticsOverview(threshold),
        getExamPerformance(Number(examId), threshold),
        getStudentPerformance(Number(studentId)),
      ]);
      setOverview(overviewResult);
      setExamPerformance(examResult);
      setStudentPerformance(studentResult);
    } catch (loadError) {
      setError(
        loadError.message || "Unable to load performance analytics. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  const totalOutcome = (overview?.passed_count ?? 0) + (overview?.failed_count ?? 0);
  const passShare = totalOutcome
    ? ((overview.passed_count / totalOutcome) * 100).toFixed(1)
    : "0.0";
  const failShare = totalOutcome
    ? ((overview.failed_count / totalOutcome) * 100).toFixed(1)
    : "0.0";

  return (
    <section>
      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Performance filters</h3>
          <span className="sheet-meta">ONLINE EXAMINATIONS</span>
        </div>
        <div className="sheet-body">
          <div className="field-row">
            <div className="form-group">
              <label htmlFor="analytics-passing">Passing percentage</label>
              <input
                id="analytics-passing"
                type="number"
                min="0"
                max="100"
                step="1"
                value={passingPercentage}
                onChange={(event) => setPassingPercentage(event.target.value)}
              />
            </div>
            <div className="form-group">
              <label htmlFor="analytics-exam">Examination</label>
              <select
                id="analytics-exam"
                value={examId}
                onChange={(event) => setExamId(event.target.value)}
              >
                <option value="">Choose an examination</option>
                {exams.map((exam) => (
                  <option key={exam.exam_id ?? exam.id} value={exam.exam_id ?? exam.id}>
                    {getExamName(exam)} (ID: {exam.exam_id ?? exam.id})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="form-group">
            <label htmlFor="analytics-student">Student</label>
            <select
              id="analytics-student"
              value={studentId}
              onChange={(event) => setStudentId(event.target.value)}
            >
              <option value="">Choose a student</option>
              {students.map((student) => (
                <option
                  key={student.student_id ?? student.id}
                  value={student.student_id ?? student.id}
                >
                  {student.full_name ??
                    student.student_name ??
                    student.name ??
                    `Student ${student.student_id ?? student.id}`}{" "}
                  (ID: {student.student_id ?? student.id})
                </option>
              ))}
            </select>
          </div>

          <div className="button-row">
            <button
              type="button"
              className="primary-button"
              onClick={handleApplyAnalytics}
              disabled={loading || !examId || !studentId}
            >
              <Icon name="analytics" size={15} />
              {loading ? "Applying filters..." : "Apply filters"}
            </button>
          </div>

          {error && <InlineAlert tone="error">{error}</InlineAlert>}
        </div>
      </div>

      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Overall online examination overview</h3>
          <span className="sheet-meta">ALL SUBMITTED ATTEMPTS</span>
        </div>
        <div className="sheet-body">
          {loading ? (
            <SkeletonRows rows={3} label="Loading overview analytics" />
          ) : overview ? (
            <>
              <div className="stats-grid">
                <StatCard title="Total registered" value={overview.total_registered} description="Online exam registrations" />
                <StatCard title="Submitted" value={overview.submitted_count} description="Submitted attempts" />
                <StatCard title="Pending" value={overview.pending_count} description="Not submitted" />
                <StatCard title="Submission rate" value={formatPercent(overview.submission_rate)} description="Submitted / registered" />
              </div>
              <div className="stats-grid">
                <StatCard title="Passed" value={overview.passed_count} description={`Pass mark: ${overview.passing_percentage}%`} />
                <StatCard title="Failed" value={overview.failed_count} description="Among valid results" />
                <StatCard title="Average percentage" value={formatPercent(overview.average_percentage)} description="Submitted valid results" />
                <StatCard title="Highest / lowest" value={`${formatPercent(overview.highest_percentage)} / ${formatPercent(overview.lowest_percentage)}`} description="Best / lowest result" />
              </div>

              <h4 className="analytics-subhead">Pass / fail distribution</h4>
              <div
                className="distribution-bar"
                role="img"
                aria-label={`Passed ${overview.passed_count} (${passShare}%), failed ${overview.failed_count} (${failShare}%)`}
              >
                <div
                  className="distribution-pass"
                  style={{ width: `${totalOutcome ? (overview.passed_count / totalOutcome) * 100 : 0}%` }}
                />
                <div
                  className="distribution-fail"
                  style={{ width: `${totalOutcome ? (overview.failed_count / totalOutcome) * 100 : 0}%` }}
                />
              </div>
              <div className="distribution-legend">
                <span>
                  <strong>Passed:</strong> {overview.passed_count} ({passShare}%)
                </span>
                <span>
                  <strong>Failed:</strong> {overview.failed_count} ({failShare}%)
                </span>
              </div>
              <p className="progress-caption">
                Distribution is calculated from submitted attempts with total marks greater than zero.
              </p>
            </>
          ) : (
            <InlineAlert tone="info">
              Select filters and choose <strong>Apply filters</strong> to load performance analytics.
            </InlineAlert>
          )}
        </div>
      </div>

      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Exam-wise performance</h3>
          <span className="sheet-meta">
            {examPerformance ? `#${examPerformance.exam_id ?? examId}` : "AWAITING FILTERS"}
          </span>
        </div>
        <div className="sheet-body">
          {loading ? (
            <SkeletonRows rows={3} label="Loading exam performance" />
          ) : examPerformance ? (
            <>
              <p>
                <strong>{examPerformance.exam_name}</strong> ·{" "}
                {examPerformance.subject} ·{" "}
                {formatAnalyticsDate(examPerformance.exam_date)} ·{" "}
                {examPerformance.mode}
              </p>
              <div className="stats-grid">
                <StatCard title="Registered" value={examPerformance.total_registered} />
                <StatCard title="Submitted" value={examPerformance.submitted_count} />
                <StatCard title="Pending" value={examPerformance.pending_count} />
                <StatCard title="Passed" value={examPerformance.passed_count} />
                <StatCard title="Failed" value={examPerformance.failed_count} />
                <StatCard title="Average" value={formatPercent(examPerformance.average_percentage)} />
                <StatCard title="Highest" value={formatPercent(examPerformance.highest_percentage)} />
                <StatCard title="Lowest" value={formatPercent(examPerformance.lowest_percentage)} />
              </div>
              <DataTable
                caption="Student results for selected examination"
                rows={examPerformance.students || []}
                emptyMessage="No students are registered for this examination."
                columns={[
                  { key: "student_id", label: "Student ID" },
                  { key: "register_number", label: "Register number" },
                  { key: "student_name", label: "Student name" },
                  { key: "score", label: "Score" },
                  { key: "total_marks", label: "Total" },
                  {
                    key: "percentage",
                    label: "Percentage",
                    render: (row) => formatPercent(row.percentage),
                  },
                  { key: "status", label: "Attempt status" },
                  {
                    key: "result",
                    label: "Result",
                    render: (row) =>
                      row.result ? (
                        <span
                          className={`status-badge status-badge--${
                            String(row.result).toUpperCase().includes("PASS")
                              ? "success"
                              : "danger"
                          }`}
                        >
                          {row.result}
                        </span>
                      ) : (
                        "—"
                      ),
                  },
                ]}
              />
            </>
          ) : (
            <InlineAlert tone="info">
              Select an examination to view its performance breakdown.
            </InlineAlert>
          )}
        </div>
      </div>

      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Individual student performance</h3>
          <span className="sheet-meta">STUDENT HISTORY</span>
        </div>
        <div className="sheet-body">
          {loading ? (
            <SkeletonRows rows={3} label="Loading student performance" />
          ) : studentPerformance ? (
            <>
              <p>
                <strong>{studentPerformance.student_name}</strong> ·{" "}
                {studentPerformance.register_number} ·{" "}
                {studentPerformance.email}
              </p>
              <div className="stats-grid">
                <StatCard title="Examinations" value={studentPerformance.total_examinations} />
                <StatCard title="Submitted" value={studentPerformance.submitted_examinations} />
                <StatCard title="Pending" value={studentPerformance.pending_examinations} />
                <StatCard title="Average percentage" value={formatPercent(studentPerformance.average_percentage)} />
              </div>
              <DataTable
                caption="Examination history for selected student"
                rows={studentPerformance.examinations || []}
                emptyMessage="No examination registrations found for this student."
                columns={[
                  { key: "exam_name", label: "Exam" },
                  { key: "subject", label: "Subject" },
                  {
                    key: "exam_date",
                    label: "Date",
                    render: (row) => formatAnalyticsDate(row.exam_date),
                  },
                  { key: "mode", label: "Mode" },
                  { key: "score", label: "Score" },
                  { key: "total_marks", label: "Total" },
                  {
                    key: "percentage",
                    label: "Percentage",
                    render: (row) => formatPercent(row.percentage),
                  },
                  { key: "status", label: "Status" },
                ]}
              />
            </>
          ) : (
            <InlineAlert tone="info">
              Select a student to view their examination history and performance.
            </InlineAlert>
          )}
        </div>
      </div>
    </section>
  );
}
