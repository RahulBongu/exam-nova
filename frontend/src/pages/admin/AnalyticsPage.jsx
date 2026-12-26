import { useState } from "react";
import { getAnalyticsOverview, getExamPerformance, getStudentPerformance } from "../../api";
import { getExamName, getExamMode } from "../../lib/utils";

export function AnalyticsPage({ exams = [], students = [] }) {
  const [overview, setOverview] = useState(null);
  const [examIdState, setExamId] = useState("");
  const [examPerformance, setExamPerformance] = useState(null);
  const [studentId, setStudentId] = useState("");
  const [studentPerformance, setStudentPerformance] = useState(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [loadingExam, setLoadingExam] = useState(false);
  const [loadingStudent, setLoadingStudent] = useState(false);
  const [error, setError] = useState("");
  const [passingPercentage, setPassingPercentage] = useState("40");

  // Default to the first online exam (or the first exam) until the user
  // picks one. Derived during render instead of syncing state in an effect.
  // Keep the filters independent from the displayed results until Apply is clicked.
  const defaultExam = exams.find((exam) => getExamMode(exam) === "ONLINE") || exams[0];
  const examId = examIdState || (defaultExam ? String(defaultExam.exam_id ?? defaultExam.id ?? "") : "");

  async function handleApplyAnalytics() {
    const threshold = Number(passingPercentage);
    if (passingPercentage.trim() === "" || !Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
      setError("Enter a passing percentage between 0 and 100.");
      return;
    }
    if (!examId || !studentId) {
      setError("Please select an examination and a student before applying the filters.");
      return;
    }

    setError("");
    setLoadingOverview(true);
    setLoadingExam(true);
    setLoadingStudent(true);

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
      setError(loadError.message || "Unable to load performance analytics. Please try again.");
    } finally {
      setLoadingOverview(false);
      setLoadingExam(false);
      setLoadingStudent(false);
    }
  }

  const cardStyle = {
    background: "var(--sheet)", border: "1px solid var(--rule)",
    borderRadius: "10px", padding: "16px", minWidth: 0,
  };
  const metricGridStyle = {
    display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(165px, 1fr))",
    gap: "14px", marginTop: "16px",
  };
  const metric = (label, value, detail) => (
    <div style={cardStyle} key={label}>
      <p style={{ margin: 0, color: "var(--muted)", fontSize: "13px" }}>{label}</p>
      <strong style={{ display: "block", fontSize: "25px", marginTop: "8px" }}>{value ?? "—"}</strong>
      {detail && <small style={{ color: "var(--muted)" }}>{detail}</small>}
    </div>
  );
  const formatPercent = (value) => `${Number(value ?? 0).toFixed(2)}%`;
  const formatAnalyticsDate = (value) => {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString("en-IN");
  };

  return (
    <section>
      <div className="table-container">
        <h2>Student Performance Analytics</h2>
        <p>Review overall online examination performance, exam-wise results and individual student progress.</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "14px", alignItems: "end", marginTop: "16px" }}>
          <label style={{ display: "grid", gap: "6px", fontWeight: 600 }}>
            Passing Percentage
            <input type="number" min="0" max="100" step="1" value={passingPercentage}
              onChange={(event) => setPassingPercentage(event.target.value)}
              style={{ padding: "10px", border: "1px solid var(--rule-strong)", borderRadius: "6px", width: "150px" }} />
          </label>
          <label style={{ display: "grid", gap: "6px", fontWeight: 600 }}>
            Select Examination
            <select value={examId} onChange={(event) => setExamId(event.target.value)}
              style={{ padding: "10px", border: "1px solid var(--rule-strong)", borderRadius: "6px", minWidth: "220px" }}>
              <option value="">Choose an examination</option>
              {exams.map((exam) => <option key={exam.exam_id ?? exam.id} value={exam.exam_id ?? exam.id}>
                {getExamName(exam)} (ID: {exam.exam_id ?? exam.id})
              </option>)}
            </select>
          </label>
          <label style={{ display: "grid", gap: "6px", fontWeight: 600 }}>
            Select Student
            <select value={studentId} onChange={(event) => setStudentId(event.target.value)}
              style={{ padding: "10px", border: "1px solid var(--rule-strong)", borderRadius: "6px", minWidth: "220px" }}>
              <option value="">Choose a student</option>
              {students.map((student) => <option key={student.student_id ?? student.id} value={student.student_id ?? student.id}>
                {student.full_name ?? student.student_name ?? student.name ?? `Student ${student.student_id ?? student.id}`} (ID: {student.student_id ?? student.id})
              </option>)}
            </select>
          </label>
        </div>
        <button
          type="button"
          className="primary-button"
          onClick={handleApplyAnalytics}
          disabled={loadingOverview || loadingExam || loadingStudent || !examId || !studentId}
          style={{ marginTop: "16px", padding: "10px 20px", cursor: "pointer" }}
        >
          {loadingOverview || loadingExam || loadingStudent ? "Applying Filters..." : "Apply Filters"}
        </button>
        {error && <p role="alert" style={{ color: "var(--danger-text)", marginTop: "14px" }}>{error}</p>}
      </div>

      <div className="table-container" style={{ marginTop: "20px" }}>
        <h3>Overall Online Examination Overview</h3>
        {loadingOverview ? <p>Loading overall analytics...</p> : overview ? (
          <>
            <div style={metricGridStyle}>
              {metric("Total Registered", overview.total_registered, "Online exam registrations")}
              {metric("Submitted", overview.submitted_count, "Submitted attempts")}
              {metric("Pending", overview.pending_count, "Not submitted")}
              {metric("Submission Rate", formatPercent(overview.submission_rate), "Submitted / registered")}
              {metric("Passed", overview.passed_count, `Pass mark: ${overview.passing_percentage}%`)}
              {metric("Failed", overview.failed_count, "Among valid submitted results")}
              {metric("Average Percentage", formatPercent(overview.average_percentage), "Across submitted valid results")}
              {metric("Highest Percentage", formatPercent(overview.highest_percentage), "Best submitted result")}
              {metric("Lowest Percentage", formatPercent(overview.lowest_percentage), "Lowest submitted result")}
            </div>
            <div style={{ marginTop: "20px", padding: "16px", border: "1px solid var(--rule)", borderRadius: "10px" }}>
              <h4 style={{ marginTop: 0 }}>Pass / Fail Distribution</h4>
              <div style={{ display: "flex", height: "18px", overflow: "hidden", borderRadius: "20px", background: "var(--rule)" }}>
                <div title={`Passed: ${overview.passed_count}`} style={{ width: `${overview.passed_count + overview.failed_count ? overview.passed_count / (overview.passed_count + overview.failed_count) * 100 : 0}%`, background: "var(--accent)" }} />
                <div title={`Failed: ${overview.failed_count}`} style={{ width: `${overview.passed_count + overview.failed_count ? overview.failed_count / (overview.passed_count + overview.failed_count) * 100 : 0}%`, background: "var(--danger-text)" }} />
              </div>
              <p style={{ fontSize: "13px", color: "var(--muted)" }}>Distribution is calculated from submitted attempts with total marks greater than zero.</p>
            </div>
          </>
        ) : <p>No overview data is available.</p>}
      </div>

      <div className="table-container" style={{ marginTop: "20px" }}>
        <h3>Exam-wise Performance</h3>
        {loadingExam ? <p>Loading examination performance...</p> : examPerformance ? (
          <>
            <p><strong>{examPerformance.exam_name}</strong> · {examPerformance.subject} · {formatAnalyticsDate(examPerformance.exam_date)} · {examPerformance.mode}</p>
            <div style={metricGridStyle}>
              {metric("Registered", examPerformance.total_registered)}
              {metric("Submitted", examPerformance.submitted_count)}
              {metric("Pending", examPerformance.pending_count)}
              {metric("Passed", examPerformance.passed_count)}
              {metric("Failed", examPerformance.failed_count)}
              {metric("Average", formatPercent(examPerformance.average_percentage))}
              {metric("Highest", formatPercent(examPerformance.highest_percentage))}
              {metric("Lowest", formatPercent(examPerformance.lowest_percentage))}
            </div>
            <div style={{ overflowX: "auto", marginTop: "20px" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: "760px" }}>
                <thead><tr>{["Student ID", "Register Number", "Student Name", "Score", "Total", "Percentage", "Attempt Status", "Result"].map((heading) => <th key={heading} style={{ textAlign: "left", padding: "11px", borderBottom: "1px solid var(--rule)" }}>{heading}</th>)}</tr></thead>
                <tbody>
                  {(examPerformance.students || []).map((student) => <tr key={student.student_id}>
                    {[student.student_id, student.register_number, student.student_name, student.score, student.total_marks, formatPercent(student.percentage), student.status, student.result].map((value, index) => <td key={index} style={{ padding: "11px", borderBottom: "1px solid var(--rule)" }}>{value ?? "—"}</td>)}
                  </tr>)}
                  {(!examPerformance.students || examPerformance.students.length === 0) && <tr><td colSpan="8" style={{ padding: "14px" }}>No students are registered for this examination.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        ) : <p>Select an examination to view its performance.</p>}
      </div>

      <div className="table-container" style={{ marginTop: "20px" }}>
        <h3>Individual Student Performance</h3>
        {loadingStudent ? <p>Loading student performance...</p> : studentPerformance ? (
          <>
            <p><strong>{studentPerformance.student_name}</strong> · {studentPerformance.register_number} · {studentPerformance.email}</p>
            <div style={metricGridStyle}>
              {metric("Examinations", studentPerformance.total_examinations)}
              {metric("Submitted", studentPerformance.submitted_examinations)}
              {metric("Pending", studentPerformance.pending_examinations)}
              {metric("Average Percentage", formatPercent(studentPerformance.average_percentage))}
            </div>
            <div style={{ overflowX: "auto", marginTop: "20px" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: "680px" }}>
                <thead><tr>{["Exam", "Subject", "Date", "Mode", "Score", "Total", "Percentage", "Status"].map((heading) => <th key={heading} style={{ textAlign: "left", padding: "11px", borderBottom: "1px solid var(--rule)" }}>{heading}</th>)}</tr></thead>
                <tbody>
                  {(studentPerformance.examinations || []).map((exam) => <tr key={exam.exam_id}>
                    {[exam.exam_name, exam.subject, formatAnalyticsDate(exam.exam_date), exam.mode, exam.score, exam.total_marks, formatPercent(exam.percentage), exam.status].map((value, index) => <td key={index} style={{ padding: "11px", borderBottom: "1px solid var(--rule)" }}>{value ?? "—"}</td>)}
                  </tr>)}
                  {(!studentPerformance.examinations || studentPerformance.examinations.length === 0) && <tr><td colSpan="8" style={{ padding: "14px" }}>No examination registrations found for this student.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        ) : <p>Select a student to view their examination history and performance.</p>}
      </div>
    </section>
  );
}
