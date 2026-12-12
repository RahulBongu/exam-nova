import { useEffect, useState } from "react";
import {
  ArrowsClockwise,
  CalendarBlank,
  CheckCircle,
  Desktop,
  Exam,
  MapPin,
  Play,
} from "@phosphor-icons/react";
import { getMyRegistrations } from "../../api";
import {
  Alert,
  Badge,
  DataTable,
  EmptyState,
  SkeletonRows,
  StatCard,
} from "../../components/ui/UiKit";
import { formatDate, formatTime, getList } from "../../utils/format";

export default function StudentExaminationsPage({ onStartExam }) {
  const [registrations, setRegistrations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadMyExams() {
    setLoading(true);
    setError("");
    try {
      const response = await getMyRegistrations();
      setRegistrations(getList(response, ["registrations", "data"]));
    } catch (err) {
      setError(err.message || "Unable to load your examinations.");
      setRegistrations([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    getMyRegistrations()
      .then((response) => {
        if (!cancelled) {
          setRegistrations(getList(response, ["registrations", "data"]));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message || "Unable to load your examinations.");
          setRegistrations([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const onlineCount = registrations.filter(
    (r) => String(r.mode || "").toUpperCase() === "ONLINE"
  ).length;
  const offlineCount = registrations.length - onlineCount;
  const completedCount = registrations.filter(
    (r) => String(r.attempt_status || "").toUpperCase() === "SUBMITTED"
  ).length;

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>My Examinations</h1>
          <p>View your registered online and offline examinations, hall seats, and attempt status.</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={loadMyExams}
            disabled={loading}
          >
            <ArrowsClockwise size={16} />
            Refresh
          </button>
        </div>
      </div>

      <div className="kpi-grid">
        <StatCard
          title="Registered Exams"
          value={registrations.length}
          icon={<CalendarBlank size={18} weight="duotone" />}
        />
        <StatCard
          title="Online Assessments"
          value={onlineCount}
          icon={<Desktop size={18} weight="duotone" />}
        />
        <StatCard
          title="Offline Hall Exams"
          value={offlineCount}
          icon={<MapPin size={18} weight="duotone" />}
        />
        <StatCard
          title="Completed Online"
          value={completedCount}
          icon={<CheckCircle size={18} weight="duotone" />}
        />
      </div>

      <div className="surface-card">
        <div className="surface-header">
          <div>
            <h2>Registered Examination Schedule</h2>
            <p>Online exams can be started or resumed during their scheduled window.</p>
          </div>
        </div>

        {error && <Alert tone="danger">{error}</Alert>}

        {loading ? (
          <SkeletonRows count={5} />
        ) : registrations.length === 0 ? (
          <EmptyState
            icon={<Exam size={24} />}
            title="No examinations registered"
            description="Your administrator has not enrolled you in any upcoming examinations yet."
          />
        ) : (
          <DataTable
            rows={registrations}
            rowKey={(row) => row.registration_id ?? row.exam_id}
            searchPlaceholder="Filter by exam name or subject..."
            searchKeys={["exam_name", "subject", "mode", "room_name"]}
            columns={[
              {
                key: "exam",
                label: "Examination",
                render: (row) => (
                  <div>
                    <strong style={{ display: "block" }}>{row.exam_name}</strong>
                    <span style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                      {row.subject || "General"} · <span className="mono">#{row.exam_id}</span>
                    </span>
                  </div>
                ),
              },
              {
                key: "schedule",
                label: "Date & Time",
                render: (row) => (
                  <div className="mono" style={{ fontSize: "12.5px" }}>
                    <div>{formatDate(row.exam_date)}</div>
                    <div style={{ color: "var(--ink-muted)" }}>
                      {formatTime(row.start_time)} – {formatTime(row.end_time)}
                    </div>
                  </div>
                ),
              },
              {
                key: "mode",
                label: "Mode",
                render: (row) => (
                  <Badge tone={row.mode === "ONLINE" ? "accent" : "neutral"}>
                    {row.mode}
                  </Badge>
                ),
              },
              {
                key: "seating",
                label: "Hall / Seat",
                render: (row) =>
                  row.mode === "OFFLINE" ? (
                    row.room_name ? (
                      <span className="mono" style={{ fontSize: "12.5px" }}>
                        {row.room_name} · <strong>{row.seat_number}</strong>
                      </span>
                    ) : (
                      <span style={{ color: "var(--ink-muted)", fontSize: "12.5px" }}>
                        Pending allocation
                      </span>
                    )
                  ) : (
                    <span style={{ color: "var(--ink-muted)", fontSize: "12.5px" }}>
                      Online Portal
                    </span>
                  ),
              },
              {
                key: "attendance",
                label: "Attendance",
                render: (row) => (
                  <Badge tone={row.attendance_status === "PRESENT" ? "success" : "neutral"}>
                    {row.attendance_status || "ABSENT"}
                  </Badge>
                ),
              },
              {
                key: "action",
                label: "Status / Action",
                render: (row) => {
                  if (row.mode !== "ONLINE") {
                    return <Badge tone="neutral">Offline Hall</Badge>;
                  }

                  const status = String(row.attempt_status || "NOT_STARTED").toUpperCase();
                  if (status === "SUBMITTED") {
                    return (
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <Badge tone="success">Submitted</Badge>
                        {row.results_published ? (
                          <span className="mono" style={{ fontSize: "12px", fontWeight: 600 }}>
                            {row.score ?? 0}/{row.total_marks ?? 0}
                          </span>
                        ) : null}
                      </div>
                    );
                  }

                  return (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onStartExam(row)}
                    >
                      <Play size={14} weight="fill" />
                      {status === "IN_PROGRESS" ? "Resume Exam" : "Start Exam"}
                    </button>
                  );
                },
              },
            ]}
          />
        )}
      </div>
    </section>
  );
}
