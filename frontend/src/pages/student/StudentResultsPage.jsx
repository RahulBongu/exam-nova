import { useState } from "react";
import { getStudentExamResult } from "../../api";
import { StatCard } from "../../components/common";

export function StudentResultsPage() {
  const [examId, setExamId] = useState("3");
  const [result, setResult] = useState(null);
  const [loadingResult, setLoadingResult] = useState(false);
  const [resultError, setResultError] = useState("");

  async function loadStudentResult(event) {
    event.preventDefault();

    const numericExamId = Number(examId);
    if (!Number.isInteger(numericExamId) || numericExamId <= 0) {
      setResultError("Enter a valid examination ID.");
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
          ? "Your examination result has not been published by the administrator yet. Please check again later."
          : message
      );
    } finally {
      setLoadingResult(false);
    }
  }

  function formatStudentResultDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? String(value)
      : date.toLocaleString("en-IN");
  }

  return (
    <section>
      <div className="table-container">
        <h2>My Examination Results</h2>
        <p>Enter the examination ID to view your own online examination result.</p>

        <form
          onSubmit={loadStudentResult}
          style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginTop: "18px" }}
        >
          <label htmlFor="student-result-exam-id" style={{ width: "100%", fontWeight: "600" }}>
            Examination ID
          </label>
          <input
            id="student-result-exam-id"
            type="number"
            min="1"
            value={examId}
            onChange={(event) => setExamId(event.target.value)}
            required
            style={{ padding: "10px", border: "1px solid var(--rule-strong)", borderRadius: "6px", maxWidth: "220px" }}
          />
          <button type="submit" className="primary-button" disabled={loadingResult}>
            {loadingResult ? "Loading Result..." : "View My Result"}
          </button>
        </form>

        {resultError && (
          <p role="alert" style={{ color: "var(--danger-text)", marginTop: "16px" }}>
            {resultError}
          </p>
        )}
      </div>

      {result && (
        <div className="table-container" style={{ marginTop: "20px" }}>
          <h2>{result.exam_name || `Examination ${result.exam_id}`}</h2>
          <p><strong>Exam ID:</strong> {result.exam_id}</p>
          <p><strong>Student ID:</strong> {result.student_id}</p>

          <div className="stats-grid" style={{ marginTop: "18px" }}>
            <StatCard title="Marks Obtained" value={result.score ?? "—"} icon="🏆" description="Your score" />
            <StatCard title="Total Marks" value={result.total_marks ?? "—"} icon="📝" description="Maximum marks" />
            <StatCard title="Percentage" value={result.percentage == null ? "—" : `${result.percentage}%`} icon="📊" description="Your result" />
            <StatCard title="Status" value={result.status || "—"} icon="📋" description="Attempt status" />
          </div>

          <div style={{ marginTop: "18px" }}>
            <p><strong>Started At:</strong> {formatStudentResultDate(result.started_at)}</p>
            <p><strong>Submitted At:</strong> {formatStudentResultDate(result.submitted_at)}</p>
            <p role="status" style={{ marginTop: "12px" }}>{result.message}</p>
          </div>
        </div>
      )}
    </section>
  );
}
