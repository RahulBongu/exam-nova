import { useState } from "react";
import { formatTime, formatDate, getStudentName, getRecordId, getExamName, getExamId, getExamMode } from "../../lib/utils";
import { DataTable, InlineAlert, StatusBadge } from "../../components/common";

export function OnlineExamPage({ exams, students, registrations }) {
  const onlineExams = exams.filter((exam) => getExamMode(exam) === "ONLINE");
  const [selectedExamId, setSelectedExamId] = useState("");

  const activeExamId = selectedExamId || (onlineExams[0] ? String(getExamId(onlineExams[0])) : "");
  const selectedExam = onlineExams.find(
    (exam) => String(getExamId(exam)) === activeExamId
  );

  const examRegistrations = registrations.filter(
    (registration) => String(registration.exam_id) === activeExamId
  );

  return (
    <section>
      <InlineAlert tone="info">
        Online attempts are started, answered and submitted from the registered
        student&apos;s own session in the Student Portal. This screen shows the
        examination schedule and eligible students; use{" "}
        <strong>Online Results</strong> to review attempts and publish results.
      </InlineAlert>

      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Online examinations</h3>
          <span className="sheet-meta">{onlineExams.length} scheduled</span>
        </div>
        <div className="sheet-body">
          {onlineExams.length === 0 ? (
            <InlineAlert tone="warning">
              No online examinations are currently available. Create one with
              mode ONLINE from the Exams page.
            </InlineAlert>
          ) : (
            <>
              <div className="form-group">
                <label htmlFor="online-exam-select">Inspect examinations</label>
                <select
                  id="online-exam-select"
                  className="filter-select"
                  value={activeExamId}
                  onChange={(event) => setSelectedExamId(event.target.value)}
                >
                  {onlineExams.map((exam) => (
                    <option key={getExamId(exam)} value={getExamId(exam)}>
                      {getExamName(exam)} (ID: {getExamId(exam)})
                    </option>
                  ))}
                </select>
              </div>

              {selectedExam && (
                <div className="stats-grid">
                  <div className="stat-card">
                    <p>Examination</p>
                    <h2 className="stat-value-sm">
                      {getExamName(selectedExam)}
                    </h2>
                    <small>
                      ID {getExamId(selectedExam)} — {selectedExam.subject || "—"}
                    </small>
                  </div>
                  <div className="stat-card">
                    <p>Date</p>
                    <h2 className="stat-value-md">
                      {formatDate(selectedExam.exam_date ?? selectedExam.date)}
                    </h2>
                    <small>Scheduled date</small>
                  </div>
                  <div className="stat-card">
                    <p>Window</p>
                    <h2 className="stat-value-sm">
                      {formatTime(selectedExam.start_time)} –{" "}
                      {formatTime(selectedExam.end_time)}
                    </h2>
                    <small>Server-enforced</small>
                  </div>
                  <div className="stat-card">
                    <p>Registered students</p>
                    <h2>{examRegistrations.length}</h2>
                    <small>Eligible candidates</small>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {selectedExam && (
        <div className="ledger-sheet">
          <div className="sheet-header">
            <h3>Eligible students</h3>
            <span className="sheet-meta">
              {examRegistrations.length} REGISTERED
            </span>
          </div>
          <DataTable
            caption="Students registered for the selected online examination"
            rows={examRegistrations}
            emptyMessage="No students are registered for this online examination yet."
            columns={[
              {
                key: "student_id",
                label: "Student ID",
                render: (item) => item.student_id ?? "—",
              },
              {
                key: "student_name",
                label: "Student name",
                render: (item) => {
                  const student = students.find(
                    (entry) =>
                      Number(getRecordId(entry)) === Number(item.student_id)
                  );
                  return (
                    getStudentName(student) ?? `Student ${item.student_id}`
                  );
                },
              },
              {
                key: "registration_id",
                label: "Registration",
                render: (item) => item.registration_id ?? "—",
              },
              {
                key: "mode",
                label: "Submission",
                render: () => (
                  <StatusBadge tone="neutral" icon="clock">
                    Student session
                  </StatusBadge>
                ),
              },
            ]}
          />
        </div>
      )}
    </section>
  );
}
