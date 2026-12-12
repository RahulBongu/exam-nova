import { useEffect, useState } from "react";
import { ChartBar, CheckCircle, ClipboardText, Trophy } from "@phosphor-icons/react";
import {
  getMyRegistrations,
  getStudentAttendanceHistory,
  getStudentExamResult,
} from "../../api";
import {
  Alert,
  Badge,
  DataTable,
  EmptyState,
  SkeletonRows,
  StatCard,
} from "../../components/ui/UiKit";
import { formatDate, formatDateTime, getList } from "../../utils/format";

export default function StudentResultsPage({ currentUser }) {
  const [exams, setExams] = useState([]);
  const [selectedExamId, setSelectedExamId] = useState("");
  const [result, setResult] = useState(null);
  const [attendanceSummary, setAttendanceSummary] = useState(null);
  const [attendanceHistory, setAttendanceHistory] = useState([]);

  const [loadingExams, setLoadingExams] = useState(true);
  const [loadingResult, setLoadingResult] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function loadInitial() {
      setLoadingExams(true);
      try {
        const regRes = await getMyRegistrations();
        const regList = getList(regRes, ["registrations", "data"]);
        const onlineExams = regList.filter(
          (item) => String(item.mode || "").toUpperCase() === "ONLINE"
        );

        if (!cancelled) {
          setExams(onlineExams);
          if (onlineExams.length > 0) {
            setSelectedExamId(String(onlineExams[0].exam_id));
          }
        }

        if (currentUser?.student_id) {
          const attRes = await getStudentAttendanceHistory(currentUser.student_id);
          if (!cancelled) {
            setAttendanceSummary(attRes?.summary || null);
            setAttendanceHistory(attRes?.attendance_history || []);
          }
        }
      } catch (err) {
        if (!cancelled) setError(err.message || "Unable to load examination records.");
      } finally {
        if (!cancelled) setLoadingExams(false);
      }
    }
    loadInitial();
    return () => {
      cancelled = true;
    };
  }, [currentUser?.student_id]);

  async function handleViewResult(event) {
    event.preventDefault();
    if (!selectedExamId) return;

    setLoadingResult(true);
    setError("");
    setResult(null);
    try {
      const res = await getStudentExamResult(Number(selectedExamId));
      setResult(res);
    } catch (err) {
      setError(err.message || "Unable to retrieve result.");
    } finally {
      setLoadingResult(false);
    }
  }

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>My Results & Attendance</h1>
          <p>Check published online assessment scores and your verified attendance history.</p>
        </div>
      </div>

      <div className="surface-card">
        <div className="surface-header">
          <div>
            <h2>Online Examination Result</h2>
            <p>Select one of your registered online examinations to view published scores.</p>
          </div>
        </div>

        {loadingExams ? (
          <SkeletonRows count={2} />
        ) : exams.length === 0 ? (
          <EmptyState
            icon={<ClipboardText size={22} />}
            title="No online examinations registered"
            description="Online assessment results will appear here after you enroll and complete an exam."
          />
        ) : (
          <form
            onSubmit={handleViewResult}
            style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "end" }}
          >
            <div className="form-field" style={{ minWidth: "260px", flex: "1 1 280px", maxWidth: "420px" }}>
              <label htmlFor="student-result-select">Online Examination</label>
              <select
                id="student-result-select"
                className="select"
                value={selectedExamId}
                onChange={(e) => {
                  setSelectedExamId(e.target.value);
                  setResult(null);
                  setError("");
                }}
              >
                {exams.map((item) => (
                  <option key={item.exam_id} value={item.exam_id}>
                    {item.exam_name} ({formatDate(item.exam_date)})
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="btn btn-primary" disabled={loadingResult}>
              {loadingResult ? "Loading Result..." : "View Result"}
            </button>
          </form>
        )}

        {error && (
          <div style={{ marginTop: "16px" }}>
            <Alert tone="warning">{error}</Alert>
          </div>
        )}

        {result && (
          <div style={{ marginTop: "22px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px", flexWrap: "wrap", gap: "10px" }}>
              <div>
                <h3 style={{ margin: 0 }}>{result.exam_name}</h3>
                <span className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                  Attempt #{result.attempt_id ?? "—"} · Submitted {formatDateTime(result.submitted_at)}
                </span>
              </div>
              <Badge tone={result.status === "SUBMITTED" ? "success" : "neutral"}>
                {result.status}
              </Badge>
            </div>

            <div className="kpi-grid" style={{ marginBottom: 0 }}>
              <StatCard
                title="Marks Obtained"
                value={result.score ?? "—"}
                icon={<Trophy size={18} weight="duotone" />}
              />
              <StatCard
                title="Maximum Marks"
                value={result.total_marks ?? "—"}
                icon={<ClipboardText size={18} weight="duotone" />}
              />
              <StatCard
                title="Percentage"
                value={result.percentage != null ? `${result.percentage}%` : "—"}
                icon={<ChartBar size={18} weight="duotone" />}
              />
              <StatCard
                title="Status"
                value={result.status || "—"}
                icon={<CheckCircle size={18} weight="duotone" />}
              />
            </div>
          </div>
        )}
      </div>

      {attendanceSummary && (
        <div className="surface-card">
          <div className="surface-header">
            <div>
              <h2>Attendance Record</h2>
              <p>
                Overall attendance rate:{" "}
                <strong className="mono">{attendanceSummary.attendance_percentage}%</strong> (
                {attendanceSummary.present} Present / {attendanceSummary.total_examinations} Exams)
              </p>
            </div>
          </div>

          <DataTable
            rows={attendanceHistory}
            rowKey={(row) => row.registration_id ?? row.exam_id}
            searchPlaceholder="Filter exams..."
            searchKeys={["exam_name", "subject", "attendance_status"]}
            columns={[
              { key: "exam_name", label: "Examination" },
              { key: "subject", label: "Subject" },
              {
                key: "exam_date",
                label: "Date",
                render: (row) => <span className="mono">{formatDate(row.exam_date)}</span>,
              },
              {
                key: "mode",
                label: "Mode",
                render: (row) => <Badge tone="neutral">{row.mode}</Badge>,
              },
              {
                key: "attendance_status",
                label: "Status",
                render: (row) => (
                  <Badge tone={row.attendance_status === "PRESENT" ? "success" : "danger"}>
                    {row.attendance_status}
                  </Badge>
                ),
              },
              {
                key: "verification_method",
                label: "Method",
                render: (row) => <span className="mono">{row.verification_method || "—"}</span>,
              },
            ]}
          />
        </div>
      )}
    </section>
  );
}
