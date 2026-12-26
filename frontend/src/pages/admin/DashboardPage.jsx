import { formatDate, formatTime, getExamName, getExamId, getExamMode } from "../../lib/utils";
import { Icon } from "../../components/icons";

const WORKFLOW = [
  { label: "Student register", note: "Add and maintain student records", page: "Students" },
  { label: "Examination schedule", note: "Create offline and online papers", page: "Exams" },
  { label: "Room & seat inventory", note: "Set hall capacity", page: "Rooms" },
  { label: "Seating allocation", note: "Assign seats automatically", page: "Seating Assignments" },
  { label: "QR hall cards", note: "Issue and verify attendance codes", page: "QR Codes" },
  { label: "Attendance register", note: "Mark and correct attendance", page: "Attendance" },
];

export function DashboardPage({ data, onNavigate }) {
  const totalCapacity = data.rooms.reduce(
    (total, room) => total + Number(room.capacity ?? room.total_seats ?? 0),
    0
  );

  const offlineCount = data.exams.filter(
    (exam) => getExamMode(exam) === "OFFLINE"
  ).length;
  const onlineCount = data.exams.filter(
    (exam) => getExamMode(exam) === "ONLINE"
  ).length;

  const today = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })
    .format(new Date())
    .toUpperCase();

  return (
    <section>
      <div className="ledger-intro">
        <div>
          <h2>Examination register</h2>
          <p>Students, papers, rooms and seating across the examination office.</p>
        </div>
        <span className="ledger-date">{today}</span>
      </div>

      <div className="register-strip" aria-label="Register summary">
        <div className="register-cell">
          <span className="cell-label">Students</span>
          <strong className="cell-value">{data.students.length}</strong>
          <span className="cell-note">Enrolled records</span>
        </div>
        <div className="register-cell">
          <span className="cell-label">Examinations</span>
          <strong className="cell-value">{data.exams.length}</strong>
          <span className="cell-note">
            {offlineCount} offline · {onlineCount} online
          </span>
        </div>
        <div className="register-cell">
          <span className="cell-label">Rooms</span>
          <strong className="cell-value">{data.rooms.length}</strong>
          <span className="cell-note">{totalCapacity} seats total</span>
        </div>
        <div className="register-cell">
          <span className="cell-label">Seating assignments</span>
          <strong className="cell-value">{data.assignments.length}</strong>
          <span className="cell-note">Allocated seats</span>
        </div>
      </div>

      <div className="ledger-grid">
        <div className="ledger-sheet">
          <div className="sheet-header">
            <h3>Examinations</h3>
            <span className="sheet-meta">
              {data.exams.length} {data.exams.length === 1 ? "entry" : "entries"}
            </span>
          </div>

          {data.exams.length === 0 ? (
            <div className="ledger-empty">
              <p>No examinations are scheduled yet.</p>
              <button
                type="button"
                className="secondary-button small-button"
                onClick={() => onNavigate("Exams")}
              >
                Create an examination
              </button>
            </div>
          ) : (
            data.exams.map((exam, index) => {
              const mode = getExamMode(exam);
              const date = formatDate(exam.exam_date ?? exam.date);
              const time =
                exam.start_time || exam.end_time
                  ? `${formatTime(exam.start_time)} – ${formatTime(exam.end_time)}`
                  : "Time not set";

              return (
                <button
                  key={getExamId(exam) ?? index}
                  type="button"
                  className="ledger-row"
                  onClick={() =>
                    onNavigate(mode === "ONLINE" ? "Online Examination" : "Seating Assignments")
                  }
                >
                  <span className="ledger-row-index">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="ledger-row-main">
                    <strong>{getExamName(exam)}</strong>
                    <span>
                      #{getExamId(exam)} · {date} · {time}
                    </span>
                  </span>
                  <span className="ledger-row-end">
                    <span
                      className={`badge ${
                        mode === "ONLINE" ? "badge-online" : "badge-offline"
                      }`}
                    >
                      {mode || "Unspecified"}
                    </span>
                    <Icon name="chevron" size={15} />
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="ledger-sheet">
          <div className="sheet-header">
            <h3>Workflow</h3>
            <span className="sheet-meta">Frequent tasks</span>
          </div>

          <ol className="workflow-list">
            {WORKFLOW.map((step, index) => (
              <li key={step.label}>
                <button
                  type="button"
                  className="workflow-button"
                  onClick={() => onNavigate(step.page)}
                >
                  <span className="workflow-number">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="workflow-text">
                    <strong>{step.label}</strong>
                    <span>{step.note}</span>
                  </span>
                  <span className="workflow-arrow">
                    <Icon name="chevron" size={15} />
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
