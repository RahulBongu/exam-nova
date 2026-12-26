import { useState } from "react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { getExamResults, updateResultPublication } from "../../api";
import { getExamName, getExamId, getExamMode } from "../../lib/utils";

export function OnlineResultsPage({ exams, registrations = [] }) {
  const onlineExams = (exams || []).filter(
    (exam) => getExamMode(exam) === "ONLINE"
  );

  const [selectedExamIdState, setSelectedExamId] = useState("");
  const [resultsData, setResultsData] = useState(null);
  const [loadingResults, setLoadingResults] = useState(false);
  const [resultsError, setResultsError] = useState("");
  const [publicationMessage, setPublicationMessage] = useState("");
  const [publicationError, setPublicationError] = useState("");
  const [updatingPublication, setUpdatingPublication] = useState(false);

  // Default to the first online exam until the user picks one. Derived
  // during render instead of syncing state in an effect.
  const selectedExamId =
    selectedExamIdState ||
    (onlineExams.length > 0 ? String(getExamId(onlineExams[0])) : "");

  async function loadResults() {
    if (!selectedExamId) {
      setResultsError("Please select an online examination.");
      return;
    }

    try {
      setLoadingResults(true);
      setResultsError("");
      setPublicationMessage("");
      setPublicationError("");

      const response = await getExamResults(Number(selectedExamId));
      setResultsData(response);
    } catch (error) {
      setResultsData(null);
      setResultsError(error.message || "Unable to load examination results.");
    } finally {
      setLoadingResults(false);
    }
  }

  async function handlePublicationChange(published) {
    if (!selectedExamId) return;

    const action = published ? "publish" : "unpublish";
    const confirmed = window.confirm(
      `Are you sure you want to ${action} the results for this examination?`
    );

    if (!confirmed) return;

    try {
      setUpdatingPublication(true);
      setPublicationMessage("");
      setPublicationError("");

      const response = await updateResultPublication(
        Number(selectedExamId),
        published
      );

      setPublicationMessage(
        response.message ||
          (published
            ? "Examination results published successfully."
            : "Examination results unpublished successfully.")
      );

      // Refresh from the backend so the displayed status reflects the database.
      const refreshedResults = await getExamResults(Number(selectedExamId));
      setResultsData(refreshedResults);
    } catch (error) {
      setPublicationError(
        error.message || `Unable to ${action} examination results.`
      );
    } finally {
      setUpdatingPublication(false);
    }
  }

  const results = Array.isArray(resultsData?.results)
    ? resultsData.results
    : [];
  const resultsPublished = Boolean(resultsData?.results_published);

  // Calculate these cards from the registration list and returned attempts.
  // This avoids depending on summary-property names that may differ in the API.
  const examRegistrationRows = (Array.isArray(registrations) ? registrations : [])
    .filter(
      (registration) =>
        Number(registration.exam_id) === Number(selectedExamId)
    );

  const registeredStudentIds = new Set(
    examRegistrationRows
      .map((registration) => Number(registration.student_id))
      .filter((studentId) => Number.isFinite(studentId) && studentId > 0)
  );

  const submittedStudentIds = new Set(
    results
      .filter((result) => {
        const status = String(result.status ?? "").trim().toUpperCase();
        return status === "SUBMITTED" || Boolean(result.submitted_at);
      })
      .map((result) => Number(result.student_id))
      .filter((studentId) => Number.isFinite(studentId) && studentId > 0)
  );

  const totalRegistered = registeredStudentIds.size;
  const submittedCount = [...submittedStudentIds].filter((studentId) =>
    registeredStudentIds.has(studentId)
  ).length;
  const pendingCount = Math.max(0, totalRegistered - submittedCount);

  const submissionRate =
    totalRegistered > 0
      ? ((submittedCount / totalRegistered) * 100).toFixed(1)
      : "0.0";

  function formatResultDate(value) {
    if (!value) return "—";

    return new Date(value).toLocaleString();
  }

  function downloadResultsCSV() {
    if (!resultsData || results.length === 0) {
      alert("No results available to export.");
      return;
    }

    const headers = [
      "Student ID",
      "Register Number",
      "Student Name",
      "Attempt ID",
      "Score",
      "Total Marks",
      "Percentage",
      "Status",
      "Started At",
      "Submitted At",
    ];

    const rows = results.map((result) => [
      result.student_id,
      result.register_number,
      result.student_name,
      result.attempt_id,
      result.score,
      result.total_marks,
      `${result.percentage}%`,
      result.status,
      formatResultDate(result.started_at),
      formatResultDate(result.submitted_at),
    ]);

    const escapeCSV = (value) =>
      `"${String(value ?? "").replace(/"/g, '""')}"`;

    const csvContent = [
      headers.map(escapeCSV).join(","),
      ...rows.map((row) => row.map(escapeCSV).join(",")),
    ].join("\n");

    const blob = new Blob(["\uFEFF" + csvContent], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `ExamNova_Results_Exam_${selectedExamId}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function downloadResultsPDF() {
    if (!resultsData || results.length === 0) {
      alert("No results available to export.");
      return;
    }

    const doc = new jsPDF({ orientation: "landscape" });
    doc.setFontSize(18);
    doc.text("ExamNova - Online Examination Results", 14, 18);
    doc.setFontSize(11);
    doc.text(`Examination: ${resultsData.exam_name}`, 14, 27);
    doc.text(
      `Publication Status: ${resultsPublished ? "Published" : "Unpublished"}`,
      14,
      34
    );
    doc.text(
      `Registered: ${totalRegistered}   Submitted: ${submittedCount}   Pending: ${pendingCount}   Submission Rate: ${submissionRate}%`,
      14,
      41
    );

    autoTable(doc, {
      startY: 49,
      head: [[
        "Student ID",
        "Register No.",
        "Student Name",
        "Attempt ID",
        "Score",
        "Total",
        "Percentage",
        "Status",
        "Started At",
        "Submitted At",
      ]],
      body: results.map((result) => [
        result.student_id,
        result.register_number,
        result.student_name,
        result.attempt_id,
        result.score,
        result.total_marks,
        `${result.percentage}%`,
        result.status,
        formatResultDate(result.started_at),
        formatResultDate(result.submitted_at),
      ]),
      styles: { fontSize: 7, cellPadding: 2 },
      headStyles: { fillColor: [37, 99, 235] },
      margin: { left: 10, right: 10 },
    });

    doc.save(`ExamNova_Results_Exam_${selectedExamId}.pdf`);
  }

  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <h2>Online Examination Results</h2>
          <p>View student-wise online examination performance.</p>
        </div>
      </div>

      <div className="card">
        <h3>Select Examination</h3>

        <div className="form-group">
          <label htmlFor="online-results-exam">
            Online Examination
          </label>

          <select
            id="online-results-exam"
            value={selectedExamId}
            onChange={(e) => {
              setSelectedExamId(e.target.value);
              setResultsData(null);
              setResultsError("");
              setPublicationMessage("");
              setPublicationError("");
            }}
          >
            <option value="">Select an examination</option>

            {onlineExams.map((exam) => (
              <option
                key={getExamId(exam)}
                value={getExamId(exam)}
              >
                {getExamName(exam)} (ID: {getExamId(exam)})
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={loadResults}
          disabled={!selectedExamId || loadingResults || updatingPublication}
        >
          {loadingResults ? "Loading Results..." : "Load Results"}
        </button>
      </div>

      {resultsError && (
        <div className="error-message" role="alert">{resultsError}</div>
      )}

      {publicationMessage && (
        <p role="status" style={{ color: "var(--accent)", marginTop: "14px" }}>
          {publicationMessage}
        </p>
      )}

      {publicationError && (
        <p role="alert" style={{ color: "var(--danger-text)", marginTop: "14px" }}>
          {publicationError}
        </p>
      )}

      {resultsData && (
        <>
          <div className="card" style={{ marginTop: "18px" }}>
            <h3>Result Publication Management</h3>
            <p>
              <strong>Publication Status: </strong>
              <span
                style={{
                  display: "inline-block",
                  padding: "5px 10px",
                  borderRadius: "6px",
                  fontWeight: "600",
                  color: resultsPublished ? "var(--accent)" : "var(--warning-text)",
                  background: resultsPublished ? "var(--accent-soft)" : "var(--warning-bg)",
                }}
              >
                {resultsPublished ? "PUBLISHED" : "UNPUBLISHED"}
              </span>
            </p>
            <p>
              {resultsPublished
                ? "Students can view their submitted results."
                : "Students cannot view their scores until you publish the results."}
            </p>
            <button
              type="button"
              className="primary-button"
              onClick={() => handlePublicationChange(!resultsPublished)}
              disabled={updatingPublication || loadingResults}
            >
              {updatingPublication
                ? "Updating Publication..."
                : resultsPublished
                  ? "Unpublish Results"
                  : "Publish Results"}
            </button>
          </div>

          <div className="stats-grid">
            <div className="stat-card">
              <h3>Total Registered</h3>
              <h2>{totalRegistered}</h2>
            </div>

            <div className="stat-card">
              <h3>Submitted</h3>
              <h2>{submittedCount}</h2>
            </div>

            <div className="stat-card">
              <h3>Pending</h3>
              <h2>{pendingCount}</h2>
            </div>

            <div className="stat-card">
              <h3>Submission Rate</h3>
              <h2>{submissionRate}%</h2>
            </div>
          </div>

          <div className="card">
            <h3>{resultsData.exam_name} — Student Results</h3>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", margin: "12px 0" }}>
              <button type="button" onClick={downloadResultsCSV} disabled={results.length === 0}>
                Download CSV
              </button>
              <button type="button" onClick={downloadResultsPDF} disabled={results.length === 0}>
                Download PDF
              </button>
            </div>

            {results.length === 0 ? (
              <p>No student results are available.</p>
            ) : (
              <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>Student ID</th>
                      <th>Register Number</th>
                      <th>Student Name</th>
                      <th>Attempt ID</th>
                      <th>Score</th>
                      <th>Total Marks</th>
                      <th>Percentage</th>
                      <th>Status</th>
                      <th>Started At</th>
                      <th>Submitted At</th>
                    </tr>
                  </thead>

                  <tbody>
                    {results.map((result) => (
                      <tr key={result.attempt_id}>
                        <td>{result.student_id}</td>
                        <td>{result.register_number}</td>
                        <td>{result.student_name}</td>
                        <td>{result.attempt_id}</td>
                        <td>{result.score}</td>
                        <td>{result.total_marks}</td>
                        <td>{result.percentage}%</td>
                        <td>{result.status}</td>
                        <td>{formatResultDate(result.started_at)}</td>
                        <td>{formatResultDate(result.submitted_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {onlineExams.length === 0 && (
        <div className="card">
          <p>No online examinations are currently available.</p>
        </div>
      )}
    </div>
  );
}
