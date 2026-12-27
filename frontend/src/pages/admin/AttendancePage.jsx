import { useState } from "react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  getStudentName,
  getExamName,
  getRecordId,
  getExamId,
} from "../../lib/utils";
import {
  DataTable,
  InlineAlert,
  StatCard,
  StatusBadge,
} from "../../components/common";
import { Icon } from "../../components/icons";

function formatCheckInTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("en-IN");
}

function getLocalDateKey(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

export function AttendancePage({
  attendance,
  exams,
  students,
  registrations,
  onMarkManualAttendance,
  onCorrectAttendance,
  markingAttendanceKey,
  correctingAttendanceKey,
  manualAttendanceMessage,
  manualAttendanceError,
  attendanceCorrectionMessage,
  attendanceCorrectionError,
}) {
  const [selectedExamId, setSelectedExamId] = useState("all");
  const [attendanceSearch, setAttendanceSearch] = useState("");
  const [selectedAttendanceDate, setSelectedAttendanceDate] = useState("");
  const [selectedAttendanceStatus, setSelectedAttendanceStatus] = useState("all");

  const filteredExamAttendance = attendance.filter(
    (record) =>
      selectedExamId === "all" ||
      Number(record.exam_id) === Number(selectedExamId)
  );

  const filteredAttendance = filteredExamAttendance.filter(
    (record) =>
      !selectedAttendanceDate ||
      getLocalDateKey(record.checked_in_at) === selectedAttendanceDate
  );

  const filteredRegistrations =
    selectedExamId === "all"
      ? registrations
      : registrations.filter(
          (record) => Number(record.exam_id) === Number(selectedExamId)
        );

  const uniqueRegistrations = new Map();
  filteredRegistrations.forEach((record) => {
    uniqueRegistrations.set(`${record.exam_id}:${record.student_id}`, record);
  });

  const attendanceByKey = new Map(
    filteredExamAttendance.map((record) => [
      `${record.exam_id}:${record.student_id}`,
      record,
    ])
  );

  const totalRegistered = uniqueRegistrations.size;
  const totalPresent = [...uniqueRegistrations.keys()].filter((key) => {
    const record = attendanceByKey.get(key);
    return (
      record &&
      String(record.attendance_status ?? "PRESENT").toUpperCase() === "PRESENT"
    );
  }).length;
  const totalAbsent = Math.max(0, totalRegistered - totalPresent);
  const attendancePercentage =
    totalRegistered > 0
      ? ((totalPresent / totalRegistered) * 100).toFixed(1)
      : "0.0";

  const examAnalytics = exams
    .filter((exam) =>
      selectedExamId === "all"
        ? true
        : Number(getExamId(exam)) === Number(selectedExamId)
    )
    .map((exam) => {
      const examId = getExamId(exam);
      const examRegistrations = new Map();
      registrations
        .filter((record) => Number(record.exam_id) === Number(examId))
        .forEach((record) => {
          examRegistrations.set(`${record.exam_id}:${record.student_id}`, record);
        });
      const registered = examRegistrations.size;
      const present = [...examRegistrations.keys()].filter((key) => {
        const record = filteredExamAttendance.find(
          (item) => `${item.exam_id}:${item.student_id}` === key
        );
        return (
          record &&
          String(record.attendance_status ?? "PRESENT").toUpperCase() === "PRESENT"
        );
      }).length;
      return {
        exam_id: examId,
        exam_name: getExamName(exam),
        registered,
        present,
        absent: Math.max(0, registered - present),
        percentage: registered > 0 ? (present / registered) * 100 : 0,
      };
    });

  const attendanceStatusRows = [...uniqueRegistrations.values()].map(
    (registration) => {
      const student = students.find(
        (item) => Number(getRecordId(item)) === Number(registration.student_id)
      );
      const key = `${registration.exam_id}:${registration.student_id}`;
      const attendanceRecord = filteredExamAttendance.find(
        (record) => `${record.exam_id}:${record.student_id}` === key
      );
      const exam = exams.find(
        (item) => Number(getExamId(item)) === Number(registration.exam_id)
      );
      return {
        exam_id: registration.exam_id,
        student_id: registration.student_id,
        student_name:
          getStudentName(student) ?? `Student ${registration.student_id}`,
        exam_name: getExamName(exam),
        attendance_id: attendanceRecord?.attendance_id ?? null,
        status:
          String(
            attendanceRecord?.attendance_status ??
              (attendanceRecord ? "PRESENT" : "ABSENT")
          ).toUpperCase() === "PRESENT"
            ? "Present"
            : "Absent",
        checked_in_at: attendanceRecord?.checked_in_at ?? null,
        verification_method: attendanceRecord?.verification_method ?? "—",
      };
    }
  );

  // Apply all active filters (exam, date, status, search) consistently
  // to the status report and to CSV/PDF exports.
  const searchedAttendanceStatusRows = attendanceStatusRows.filter((record) => {
    const search = attendanceSearch.trim().toLowerCase();
    const dateMatch =
      !selectedAttendanceDate ||
      getLocalDateKey(record.checked_in_at) === selectedAttendanceDate;
    const statusMatch =
      selectedAttendanceStatus === "all" ||
      record.status.toLowerCase() === selectedAttendanceStatus;
    const textMatch =
      String(record.student_id).toLowerCase().includes(search) ||
      String(record.student_name).toLowerCase().includes(search);
    return dateMatch && statusMatch && textMatch;
  });

  const searchedAttendanceRecords = filteredAttendance.filter((record) => {
    const student = students.find(
      (item) => Number(getRecordId(item)) === Number(record.student_id)
    );
    const studentName = getStudentName(student) ?? `Student ${record.student_id}`;
    const search = attendanceSearch.trim().toLowerCase();
    return (
      String(record.student_id).toLowerCase().includes(search) ||
      String(studentName).toLowerCase().includes(search)
    );
  });

  function exportFilename(extension) {
    const examPart = selectedExamId === "all" ? "All" : `Exam_${selectedExamId}`;
    const statusPart = selectedAttendanceStatus.toUpperCase();
    const datePart = selectedAttendanceDate || "All_Dates";
    return `ExamNova_Attendance_${examPart}_${statusPart}_${datePart}.${extension}`;
  }

  function handleDownloadCSV() {
    const headers = [
      "Student ID",
      "Student Name",
      "Examination",
      "Attendance Status",
      "Check-in Time",
      "Verification Method",
    ];
    const rows = searchedAttendanceStatusRows.map((record) => [
      record.student_id ?? "",
      record.student_name ?? "",
      record.exam_name ?? "",
      record.status ?? "",
      record.checked_in_at ? formatCheckInTime(record.checked_in_at) : "—",
      record.verification_method ?? "—",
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
    link.download = exportFilename("csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function handleDownloadPDF() {
    const doc = new jsPDF();
    const reportRows = searchedAttendanceStatusRows;
    const registeredCount = reportRows.length;
    const presentCount = reportRows.filter((r) => r.status === "Present").length;
    const absentCount = registeredCount - presentCount;
    const percentage =
      registeredCount > 0 ? ((presentCount / registeredCount) * 100).toFixed(1) : "0.0";
    const selectedExam = exams.find(
      (exam) => Number(getExamId(exam)) === Number(selectedExamId)
    );
    const examLabel =
      selectedExamId === "all"
        ? "All Examinations"
        : getExamName(selectedExam) || `Exam ${selectedExamId}`;
    const statusLabel =
      selectedAttendanceStatus === "all"
        ? "All Students"
        : selectedAttendanceStatus === "present"
          ? "Present Students"
          : "Absent Students";

    doc.setFontSize(20);
    doc.text("ExamNova", 14, 18);
    doc.setFontSize(14);
    doc.text("Examination Attendance Report", 14, 27);
    doc.setFontSize(10);
    doc.text(`Examination: ${examLabel}`, 14, 36);
    doc.text(`Attendance Status: ${statusLabel}`, 14, 42);
    doc.text(`Attendance Date: ${selectedAttendanceDate || "All Dates"}`, 14, 48);
    doc.text(`Generated: ${new Date().toLocaleString("en-IN")}`, 14, 54);
    doc.setFontSize(11);
    doc.text(`Students in Report: ${registeredCount}`, 14, 66);
    doc.text(`Present: ${presentCount}`, 14, 73);
    doc.text(`Absent: ${absentCount}`, 14, 80);
    doc.text(`Attendance Percentage: ${percentage}%`, 14, 87);

    autoTable(doc, {
      startY: 96,
      head: [[
        "Student ID",
        "Student Name",
        "Examination",
        "Status",
        "Check-in Time",
        "Method",
      ]],
      body: reportRows.map((record) => [
        record.student_id ?? "—",
        record.student_name ?? "—",
        record.exam_name ?? "—",
        record.status ?? "—",
        record.checked_in_at ? formatCheckInTime(record.checked_in_at) : "—",
        record.verification_method ?? "—",
      ]),
      theme: "grid",
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [14, 90, 73] },
    });
    doc.save(exportFilename("pdf"));
  }

  return (
    <section>
      {manualAttendanceMessage && (
        <InlineAlert tone="success">{manualAttendanceMessage}</InlineAlert>
      )}
      {manualAttendanceError && (
        <InlineAlert tone="error">{manualAttendanceError}</InlineAlert>
      )}
      {attendanceCorrectionMessage && (
        <InlineAlert tone="success">{attendanceCorrectionMessage}</InlineAlert>
      )}
      {attendanceCorrectionError && (
        <InlineAlert tone="error">{attendanceCorrectionError}</InlineAlert>
      )}

      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Attendance filters</h3>
          <span className="sheet-meta">QR &amp; MANUAL CHECK-IN</span>
        </div>
        <div className="sheet-body">
          <div className="field-row">
            <div className="form-group">
              <label htmlFor="attendance-exam">Examination</label>
              <select
                id="attendance-exam"
                className="filter-select"
                value={selectedExamId}
                onChange={(event) => setSelectedExamId(event.target.value)}
              >
                <option value="all">All examinations</option>
                {exams.map((exam) => (
                  <option key={getExamId(exam)} value={getExamId(exam)}>
                    {getExamName(exam)}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="attendance-date">Check-in date</label>
              <div className="toolbar-group">
                <input
                  id="attendance-date"
                  type="date"
                  className="search-input"
                  value={selectedAttendanceDate}
                  onChange={(event) => setSelectedAttendanceDate(event.target.value)}
                />
                <button
                  type="button"
                  className="secondary-button small-button"
                  onClick={() => setSelectedAttendanceDate("")}
                  disabled={!selectedAttendanceDate}
                >
                  Clear
                </button>
              </div>
            </div>
          </div>
          <div className="button-row">
            <button
              type="button"
              className="secondary-button"
              onClick={handleDownloadCSV}
              disabled={searchedAttendanceStatusRows.length === 0}
            >
              <Icon name="clipboard" size={15} />
              Download CSV
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={handleDownloadPDF}
              disabled={searchedAttendanceStatusRows.length === 0}
            >
              <Icon name="exams" size={15} />
              Download PDF
            </button>
          </div>
        </div>
      </div>

      <div className="stats-grid" aria-label="Attendance summary">
        <StatCard title="Total registered" value={totalRegistered} description="Unique registrations" />
        <StatCard title="Present" value={totalPresent} description="Students checked in" />
        <StatCard title="Absent" value={totalAbsent} description="Not yet checked in" />
        <StatCard title="Attendance rate" value={`${attendancePercentage}%`} description="Present out of registered" />
      </div>

      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Attendance distribution</h3>
          <span className="sheet-meta">
            {totalPresent} PRESENT · {totalAbsent} ABSENT
          </span>
        </div>
        <div className="sheet-body">
          {totalRegistered === 0 ? (
            <InlineAlert tone="info">
              No registered students are available for this selection.
            </InlineAlert>
          ) : (
            <>
              {totalPresent > 0 && (
                <div
                  className="distribution-bar"
                  role="img"
                  aria-label={`Attendance distribution: ${totalPresent} present and ${totalAbsent} absent`}
                >
                  <div
                    className="distribution-pass"
                    style={{ width: `${attendancePercentage}%` }}
                  />
                  <div
                    className="distribution-fail"
                    style={{ width: `${100 - Number(attendancePercentage)}%` }}
                  />
                </div>
              )}
              {totalPresent === 0 && (
                <InlineAlert tone="info">
                  No check-ins recorded yet for this selection.
                </InlineAlert>
              )}
              <div className="distribution-legend">
                <span>
                  <strong>Present:</strong> {totalPresent} ({attendancePercentage}%)
                </span>
                <span>
                  <strong>Absent:</strong> {totalAbsent} (
                  {(100 - Number(attendancePercentage)).toFixed(1)}%)
                </span>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Exam-wise attendance</h3>
          <span className="sheet-meta">REGISTERED VS PRESENT</span>
        </div>
        <div className="sheet-body">
          {examAnalytics.length === 0 ? (
            <InlineAlert tone="info">No examination data available.</InlineAlert>
          ) : (
            examAnalytics.map((exam) => (
              <div key={exam.exam_id} className="attendance-exam-row">
                <div className="attendance-exam-head">
                  <strong>{exam.exam_name}</strong>
                  <span className="tabular-nums">
                    {exam.percentage.toFixed(1)}% present
                  </span>
                </div>
                <div
                  className="progress-track"
                  role="progressbar"
                  aria-label={`${exam.exam_name} attendance`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(exam.percentage)}
                >
                  <div
                    className="progress-fill"
                    style={{ width: `${exam.percentage}%` }}
                  />
                </div>
                <p className="cell-subline">
                  Registered: {exam.registered} · Present: {exam.present} · Absent:{" "}
                  {exam.absent}
                </p>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Student attendance status</h3>
          <span className="sheet-meta">
            {searchedAttendanceStatusRows.length} RECORDS
          </span>
        </div>
        <div className="sheet-body">
          <div className="toolbar-group filter-toolbar">
            <label className="sr-only" htmlFor="attendance-status-filter">
              Filter by attendance status
            </label>
            <select
              id="attendance-status-filter"
              className="filter-select"
              value={selectedAttendanceStatus}
              onChange={(event) => setSelectedAttendanceStatus(event.target.value)}
            >
              <option value="all">All statuses</option>
              <option value="present">Present</option>
              <option value="absent">Absent</option>
            </select>
            <label className="sr-only" htmlFor="attendance-search">
              Search by student ID or name
            </label>
            <input
              id="attendance-search"
              type="search"
              className="search-input"
              placeholder="Search student ID or name"
              value={attendanceSearch}
              onChange={(event) => setAttendanceSearch(event.target.value)}
            />
          </div>
          <DataTable
            caption="Student attendance status and correction actions"
            rows={searchedAttendanceStatusRows}
            emptyMessage="No registered students match the selected filters."
            columns={[
              { key: "student_id", label: "Student ID" },
              { key: "student_name", label: "Student name" },
              { key: "exam_name", label: "Examination" },
              {
                key: "status",
                label: "Status",
                render: (item) => (
                  <StatusBadge
                    tone={item.status === "Present" ? "success" : "danger"}
                    icon={item.status === "Present" ? "check" : "seal"}
                  >
                    {item.status}
                  </StatusBadge>
                ),
              },
              {
                key: "checked_in_at",
                label: "Check-in time",
                render: (item) => formatCheckInTime(item.checked_in_at),
              },
              { key: "verification_method", label: "Method" },
              {
                key: "manual_action",
                label: "Correction",
                render: (item) => {
                  const actionKey = `${item.exam_id}:${item.student_id}`;
                  const isUpdating =
                    markingAttendanceKey === actionKey ||
                    correctingAttendanceKey === actionKey;
                  return item.status === "Absent" ? (
                    <button
                      type="button"
                      className="secondary-button small-button"
                      disabled={isUpdating}
                      onClick={() => {
                        if (item.attendance_id) {
                          onCorrectAttendance(item.attendance_id, "PRESENT", actionKey);
                        } else {
                          onMarkManualAttendance(item.exam_id, item.student_id);
                        }
                      }}
                    >
                      <Icon name="check" size={14} />
                      {isUpdating ? "Updating..." : "Mark Present"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="danger-button small-button"
                      disabled={isUpdating || !item.attendance_id}
                      onClick={() =>
                        onCorrectAttendance(item.attendance_id, "ABSENT", actionKey)
                      }
                    >
                      <Icon name="seal" size={14} />
                      {isUpdating ? "Updating..." : "Mark Absent"}
                    </button>
                  );
                },
              },
            ]}
          />
        </div>
      </div>

      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Check-in log</h3>
          <span className="sheet-meta">
            {searchedAttendanceRecords.length} ENTRIES
          </span>
        </div>
        <DataTable
          caption="Raw attendance check-in records"
          rows={searchedAttendanceRecords}
          emptyMessage="No check-in records match the selected filters."
          columns={[
            {
              key: "attendance_id",
              label: "Attendance ID",
              render: (item) => item.attendance_id ?? "—",
            },
            { key: "student_id", label: "Student ID" },
            {
              key: "student_name",
              label: "Student name",
              render: (item) => {
                const student = students.find(
                  (entry) => Number(getRecordId(entry)) === Number(item.student_id)
                );
                return getStudentName(student) ?? `Student ${item.student_id}`;
              },
            },
            { key: "exam_id", label: "Exam ID" },
            {
              key: "checked_in_at",
              label: "Check-in time",
              render: (item) => formatCheckInTime(item.checked_in_at),
            },
            {
              key: "verification_method",
              label: "Verification method",
              render: (item) => item.verification_method ?? "—",
            },
          ]}
        />
      </div>
    </section>
  );
}
