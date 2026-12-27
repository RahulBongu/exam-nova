import { useState } from "react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { getExamProctoringEvents, getExamResults, updateResultPublication } from "../../api";
import { getExamName, getExamId, getExamMode } from "../../lib/utils";
import {
  ConfirmDialog,
  DataTable,
  InlineAlert,
  StatCard,
  StatusBadge,
} from "../../components/common";
import { Icon } from "../../components/icons";

function formatResultDate(value) {
  return value ? new Date(value).toLocaleString() : "—";
}

export function OnlineResultsPage({ exams, registrations = [] }) {
  const onlineExams = (exams || []).filter(
    (exam) => getExamMode(exam) === "ONLINE"
  );

  const [selectedExamIdState, setSelectedExamId] = useState("");
  const [resultsData, setResultsData] = useState(null);
  const [proctoringByStudent, setProctoringByStudent] = useState({});
  const [loadingResults, setLoadingResults] = useState(false);
  const [resultsError, setResultsError] = useState("");
  const [publicationMessage, setPublicationMessage] = useState("");
  const [publicationError, setPublicationError] = useState("");
  const [exportError, setExportError] = useState("");
  const [updatingPublication, setUpdatingPublication] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(null);

  const selectedExamId =
    selectedExamIdState ||
    (onlineExams.length > 0 ? String(getExamId(onlineExams[0])) : "");

  async function loadResults() {
    if (!selectedExamId) {
      setResultsError("Select an online examination.");
      return;
    }
    try {
      setLoadingResults(true);
      setResultsError("");
      setPublicationMessage("");
      setPublicationError("");
      setExportError("");
      const [res, proc] = await Promise.all([
        getExamResults(Number(selectedExamId)),
        getExamProctoringEvents(Number(selectedExamId)).catch(() => ({ summaries: [] })),
      ]);
      setResultsData(res);
      const map = {};
      (proc?.summaries || []).forEach((s) => {
        map[Number(s.student_id)] = s;
      });
      setProctoringByStudent(map);
    } catch (error) {
      setResultsData(null);
      setProctoringByStudent({});
      setResultsError(error.message || "Unable to load examination results.");
    } finally {
      setLoadingResults(false);
    }
  }

  async function performPublicationChange() {
    const published = confirmPublish;
    if (!selectedExamId || published == null) return;
    const action = published ? "publish" : "unpublish";
    setUpdatingPublication(true);
    setPublicationMessage("");
    setPublicationError("");
    setConfirmPublish(null);
    try {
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
      setResultsData(await getExamResults(Number(selectedExamId)));
    } catch (error) {
      setPublicationError(
        error.message || `Unable to ${action} examination results.`
      );
    } finally {
      setUpdatingPublication(false);
    }
  }

  const results = Array.isArray(resultsData?.results) ? resultsData.results : [];
  const resultsPublished = Boolean(resultsData?.results_published);
  const registeredStudentIds = new Set(
    registrations
      .filter((r) => Number(r.exam_id) === Number(selectedExamId))
      .map((r) => Number(r.student_id))
      .filter((id) => Number.isFinite(id) && id > 0)
  );
  const submittedCount = results.filter((r) => {
    const status = String(r.status ?? "").trim().toUpperCase();
    return (
      (status === "SUBMITTED" || Boolean(r.submitted_at)) &&
      registeredStudentIds.has(Number(r.student_id))
    );
  }).length;
  const totalRegistered = registeredStudentIds.size;
  const pendingCount = Math.max(0, totalRegistered - submittedCount);
  const submissionRate =
    totalRegistered > 0
      ? ((submittedCount / totalRegistered) * 100).toFixed(1)
      : "0.0";

  function handleExport(action) {
    setExportError("");
    try {
      if (!resultsData || results.length === 0) {
        throw new Error("No results available to export.");
      }
      action();
    } catch (error) {
      setExportError(error.message || "Unable to export results.");
    }
  }

  function downloadResultsCSV() {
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
    const escapeCSV = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const csvContent = [headers, ...rows]
      .map((row) => row.map(escapeCSV).join(","))
      .join("\r\n");
    const url = URL.createObjectURL(
      new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" })
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `ExamNova_Results_Exam_${selectedExamId}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function downloadResultsPDF() {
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
      headStyles: { fillColor: [15, 19, 21] },
      margin: { left: 10, right: 10 },
    });
    doc.save(`ExamNova_Results_Exam_${selectedExamId}.pdf`);
  }

  return (
    <section>
      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Online examination results</h3>
          <span className="sheet-meta">Review and publication</span>
        </div>
        <div className="sheet-body">
          <div className="form-group">
            <label htmlFor="online-results-exam">Examination</label>
            <select
              id="online-results-exam"
              value={selectedExamId}
              onChange={(event) => {
                setSelectedExamId(event.target.value);
                setResultsData(null);
                setResultsError("");
                setPublicationMessage("");
                setPublicationError("");
                setExportError("");
              }}
            >
              <option value="">Select an examination</option>
              {onlineExams.map((exam) => (
                <option key={getExamId(exam)} value={getExamId(exam)}>
                  {getExamName(exam)} (ID: {getExamId(exam)})
                </option>
              ))}
            </select>
          </div>
          <div className="button-row">
            <button
              type="button"
              className="primary-button"
              onClick={loadResults}
              disabled={!selectedExamId || loadingResults || updatingPublication}
            >
              <Icon name="results" size={15} />
              {loadingResults ? "Loading results..." : "Load results"}
            </button>
          </div>
          {onlineExams.length === 0 && (
            <InlineAlert tone="info">
              No online examinations are currently available.
            </InlineAlert>
          )}
          {resultsError && <InlineAlert tone="error">{resultsError}</InlineAlert>}
        </div>
      </div>

      {publicationMessage && (
        <InlineAlert tone="success">{publicationMessage}</InlineAlert>
      )}
      {publicationError && (
        <InlineAlert tone="error">{publicationError}</InlineAlert>
      )}
      {exportError && <InlineAlert tone="error">{exportError}</InlineAlert>}

      {resultsData && (
        <>
          <div className="ledger-sheet">
            <div className="sheet-header">
              <h3>Result publication</h3>
              <StatusBadge tone={resultsPublished ? "success" : "warning"}>
                {resultsPublished ? "Published" : "Unpublished"}
              </StatusBadge>
            </div>
            <div className="sheet-body">
              <p>
                {resultsPublished
                  ? "Students can view their submitted results for this examination."
                  : "Results are hidden from students until you publish them."}
              </p>
              <button
                type="button"
                className={resultsPublished ? "secondary-button" : "primary-button"}
                onClick={() => setConfirmPublish(!resultsPublished)}
                disabled={updatingPublication || loadingResults}
              >
                <Icon name={resultsPublished ? "arrowLeft" : "check"} size={15} />
                {updatingPublication
                  ? "Updating publication..."
                  : resultsPublished
                    ? "Unpublish results"
                    : "Publish results"}
              </button>
            </div>
          </div>

          <div className="stats-grid" aria-label="Submission summary">
            <StatCard title="Total registered" value={totalRegistered} />
            <StatCard title="Submitted" value={submittedCount} />
            <StatCard title="Pending" value={pendingCount} />
            <StatCard title="Submission rate" value={`${submissionRate}%`} />
          </div>

          <div className="ledger-sheet">
            <div className="sheet-header">
              <h3>{resultsData.exam_name} — student results</h3>
              <span className="sheet-meta">{results.length} records</span>
            </div>
            <div className="sheet-body">
              <div className="button-row">
                <button
                  type="button"
                  className="secondary-button small-button"
                  onClick={() => handleExport(downloadResultsCSV)}
                  disabled={results.length === 0}
                >
                  <Icon name="clipboard" size={14} />
                  Download CSV
                </button>
                <button
                  type="button"
                  className="secondary-button small-button"
                  onClick={() => handleExport(downloadResultsPDF)}
                  disabled={results.length === 0}
                >
                  <Icon name="clipboard" size={14} />
                  Download PDF
                </button>
              </div>
              <DataTable
                caption="Student results for selected online examination"
                rows={results}
                emptyMessage="No student results are available for this examination."
                columns={[
                  { key: "student_id", label: "Student ID" },
                  { key: "register_number", label: "Register no." },
                  { key: "student_name", label: "Student name" },
                  { key: "attempt_id", label: "Attempt ID" },
                  { key: "score", label: "Score" },
                  { key: "total_marks", label: "Total" },
                  {
                    key: "percentage",
                    label: "Percentage",
                    render: (row) =>
                      row.percentage == null ? "—" : `${row.percentage}%`,
                  },
                  {
                    key: "status",
                    label: "Status",
                    render: (row) => (
                      <StatusBadge
                        tone={
                          String(row.status ?? "").toUpperCase() === "SUBMITTED"
                            ? "success"
                            : "neutral"
                        }
                      >
                        {row.status ?? "—"}
                      </StatusBadge>
                    ),
                  },
                  {
                    key: "camera_checks",
                    label: "Camera flags",
                    render: (row) => {
                      const summary = proctoringByStudent[Number(row.student_id)];
                      if (!summary || (summary.total_warnings === 0 && summary.camera_issue_count === 0)) {
                        return "None";
                      }
                      const total = Number(summary.total_warnings || 0);
                      const issues = Number(summary.camera_issue_count || 0);
                      const detail = [
                        summary.looking_away_count ? `${summary.looking_away_count} away` : null,
                        summary.no_face_count ? `${summary.no_face_count} no face` : null,
                        summary.multiple_faces_count ? `${summary.multiple_faces_count} multi` : null,
                        issues ? `${issues} camera` : null,
                      ]
                        .filter(Boolean)
                        .join(", ");
                      return (
                        <StatusBadge tone={total > 0 ? "warning" : "neutral"}>
                          {total > 0 ? `${total} flag${total === 1 ? "" : "s"}` : `${issues} camera`}{detail ? ` (${detail})` : ""}
                        </StatusBadge>
                      );
                    },
                  },
                  {
                    key: "started_at",
                    label: "Started at",
                    render: (row) => formatResultDate(row.started_at),
                  },
                  {
                    key: "submitted_at",
                    label: "Submitted at",
                    render: (row) => formatResultDate(row.submitted_at),
                  },
                ]}
              />
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmPublish !== null}
        title={confirmPublish ? "Publish results?" : "Unpublish results?"}
        message={
          confirmPublish
            ? "Students will be able to view their results for this examination. Make sure all attempts and marks are final."
            : "Students will no longer be able to view their results until you publish them again."
        }
        confirmLabel={confirmPublish ? "Publish results" : "Unpublish results"}
        tone="primary"
        busy={updatingPublication}
        onConfirm={performPublicationChange}
        onCancel={() => setConfirmPublish(null)}
      />
    </section>
  );
}
