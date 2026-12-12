import { useEffect, useState } from "react";
import {
  Eye,
  EyeSlash,
  FileCsv,
  FilePdf,
  Trophy,
} from "@phosphor-icons/react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { getExamResults, updateResultPublication } from "../../api";
import {
  Alert,
  Badge,
  ConfirmModal,
  DataTable,
  EmptyState,
  SkeletonRows,
  StatCard,
} from "../../components/ui/UiKit";
import {
  downloadCSVFile,
  formatDateTime,
  getExamId,
  getExamMode,
  getExamName,
} from "../../utils/format";

export default function OnlineResultsPage({ exams, onToast }) {
  const onlineExams = exams.filter((e) => getExamMode(e) === "ONLINE");
  const [selectedExamId, setSelectedExamId] = useState("");
  const activeExamId =
    selectedExamId || (onlineExams[0] ? String(getExamId(onlineExams[0])) : "");

  const [resultsData, setResultsData] = useState(null);
  const [loadedExamId, setLoadedExamId] = useState("");
  const [error, setError] = useState("");
  const [pubConfirmOpen, setPubConfirmOpen] = useState(false);
  const [updatingPub, setUpdatingPub] = useState(false);

  const loading = Boolean(activeExamId) && loadedExamId !== activeExamId;

  async function refreshResults(examId) {
    if (!examId) return;
    setError("");
    try {
      const res = await getExamResults(Number(examId));
      setResultsData(res);
    } catch (err) {
      setResultsData(null);
      setError(err.message || "Unable to load examination results.");
    } finally {
      setLoadedExamId(examId);
    }
  }

  useEffect(() => {
    if (!activeExamId) return;
    let cancelled = false;
    getExamResults(Number(activeExamId))
      .then((res) => {
        if (!cancelled) {
          setResultsData(res);
          setError("");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setResultsData(null);
          setError(err.message || "Unable to load examination results.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadedExamId(activeExamId);
      });
    return () => {
      cancelled = true;
    };
  }, [activeExamId]);

  async function handleTogglePublication() {
    if (!resultsData || !activeExamId) return;
    const nextPublished = !resultsData.results_published;
    setUpdatingPub(true);
    try {
      const res = await updateResultPublication(Number(activeExamId), nextPublished);
      setPubConfirmOpen(false);
      onToast?.(res?.message || "Publication status updated.", "success");
      await refreshResults(activeExamId);
    } catch (err) {
      onToast?.(err.message || "Unable to update publication status.", "error");
    } finally {
      setUpdatingPub(false);
    }
  }

  const results = Array.isArray(resultsData?.results) ? resultsData.results : [];
  const published = Boolean(resultsData?.results_published);

  function exportCsv() {
    if (results.length === 0) return;
    downloadCSVFile(
      `ExamNova_Results_Exam_${activeExamId}.csv`,
      [
        "Student ID",
        "Register No.",
        "Student Name",
        "Score",
        "Total Marks",
        "Percentage",
        "Status",
        "Submitted At",
      ],
      results.map((r) => [
        r.student_id,
        r.register_number,
        r.student_name,
        r.score,
        r.total_marks,
        `${r.percentage}%`,
        r.status,
        formatDateTime(r.submitted_at),
      ])
    );
  }

  function exportPdf() {
    if (results.length === 0 || !resultsData) return;
    const doc = new jsPDF({ orientation: "landscape" });
    doc.setFontSize(16);
    doc.text("ExamNova — Online Examination Results", 14, 18);
    doc.setFontSize(10.5);
    doc.text(
      `Examination: ${resultsData.exam_name}   Status: ${
        published ? "Published" : "Unpublished"
      }   Submission Rate: ${resultsData.submission_rate}%`,
      14,
      26
    );

    autoTable(doc, {
      startY: 34,
      head: [
        [
          "Register No.",
          "Student Name",
          "Score",
          "Total",
          "Percentage",
          "Status",
          "Submitted At",
        ],
      ],
      body: results.map((r) => [
        r.register_number,
        r.student_name,
        r.score,
        r.total_marks,
        `${r.percentage}%`,
        r.status,
        formatDateTime(r.submitted_at),
      ]),
      styles: { fontSize: 8.5 },
      headStyles: { fillColor: [29, 78, 216] },
    });
    doc.save(`ExamNova_Results_Exam_${activeExamId}.pdf`);
  }

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>Online Examination Results</h1>
          <p>Review graded candidate attempts, publish results to students, and export reports.</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={results.length === 0}
            onClick={exportCsv}
          >
            <FileCsv size={16} /> Export CSV
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={results.length === 0}
            onClick={exportPdf}
          >
            <FilePdf size={16} /> Export PDF
          </button>
          {resultsData && (
            <button
              type="button"
              className={`btn ${published ? "btn-danger" : "btn-primary"}`}
              onClick={() => setPubConfirmOpen(true)}
            >
              {published ? <EyeSlash size={16} /> : <Eye size={16} />}
              {published ? "Unpublish Results" : "Publish Results"}
            </button>
          )}
        </div>
      </div>

      <div className="surface-card">
        <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "end", justifyContent: "space-between" }}>
          <div className="form-field" style={{ minWidth: "260px", flex: "1 1 280px", maxWidth: "420px" }}>
            <label htmlFor="results-exam-select">Online Examination</label>
            <select
              id="results-exam-select"
              className="select"
              value={activeExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
            >
              {onlineExams.length === 0 && (
                <option value="">No online examinations scheduled</option>
              )}
              {onlineExams.map((ex) => (
                <option key={getExamId(ex)} value={getExamId(ex)}>
                  {getExamName(ex)} ({ex.subject})
                </option>
              ))}
            </select>
          </div>

          {resultsData && (
            <div style={{ display: "flex", alignItems: "center", gap: "10px", paddingBottom: "4px" }}>
              <span style={{ fontSize: "13px", color: "var(--ink-secondary)" }}>
                Student Visibility:
              </span>
              <Badge tone={published ? "success" : "warning"}>
                {published ? "PUBLISHED" : "UNPUBLISHED"}
              </Badge>
            </div>
          )}
        </div>
      </div>

      {error && <Alert tone="danger">{error}</Alert>}

      {loading ? (
        <div className="surface-card">
          <SkeletonRows count={5} />
        </div>
      ) : onlineExams.length === 0 ? (
        <div className="surface-card">
          <EmptyState
            icon={<Trophy size={24} />}
            title="No online examinations"
            description="Schedule an ONLINE examination to inspect and publish candidate scores."
          />
        </div>
      ) : resultsData ? (
        <>
          <div className="kpi-grid">
            <StatCard title="Registered" value={resultsData.registered_students} />
            <StatCard title="Submitted" value={resultsData.submitted_students} />
            <StatCard title="Pending" value={resultsData.pending_students} />
            <StatCard title="Submission Rate" value={`${resultsData.submission_rate}%`} />
          </div>

          <div className="surface-card">
            <DataTable
              rows={results}
              rowKey={(row) => `${row.registration_id ?? row.student_id}`}
              searchPlaceholder="Search student name or register number..."
              searchKeys={["student_name", "register_number", "status"]}
              columns={[
                {
                  key: "register_number",
                  label: "Register No.",
                  render: (row) => <span className="mono">{row.register_number}</span>,
                },
                { key: "student_name", label: "Student Name" },
                {
                  key: "score",
                  label: "Score",
                  render: (row) => (
                    <span className="mono">
                      <strong>{row.score}</strong> / {row.total_marks}
                    </span>
                  ),
                },
                {
                  key: "percentage",
                  label: "Percentage",
                  render: (row) => <span className="mono">{row.percentage}%</span>,
                },
                {
                  key: "status",
                  label: "Status",
                  render: (row) => (
                    <Badge
                      tone={
                        row.status === "SUBMITTED"
                          ? "success"
                          : row.status === "IN_PROGRESS"
                            ? "warning"
                            : "neutral"
                      }
                    >
                      {row.status}
                    </Badge>
                  ),
                },
                {
                  key: "submitted_at",
                  label: "Submitted At",
                  render: (row) => (
                    <span className="mono" style={{ fontSize: "12px" }}>
                      {formatDateTime(row.submitted_at)}
                    </span>
                  ),
                },
              ]}
            />
          </div>
        </>
      ) : null}

      <ConfirmModal
        open={pubConfirmOpen}
        title={published ? "Unpublish Examination Results" : "Publish Examination Results"}
        message={
          published
            ? "Students will no longer be able to view their scores for this examination until republished."
            : "Students enrolled in this examination will immediately see their graded scores and percentages."
        }
        confirmLabel={published ? "Unpublish" : "Publish Results"}
        danger={published}
        busy={updatingPub}
        onConfirm={handleTogglePublication}
        onCancel={() => setPubConfirmOpen(false)}
      />
    </section>
  );
}
