import { useState } from "react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { getStudentName, getExamName, getRecordId, getExamId } from "../../lib/utils";
import { StatCard, DataTable } from "../../components/common";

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
  const [selectedAttendanceStatus, setSelectedAttendanceStatus] =
    useState("all");

  function getLocalDateKey(value) {
    if (!value) return "";

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
  }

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
    const key = `${record.exam_id}:${record.student_id}`;
    uniqueRegistrations.set(key, record);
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
      String(record.attendance_status ?? "PRESENT").toUpperCase() ===
        "PRESENT"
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
          examRegistrations.set(
            `${record.exam_id}:${record.student_id}`,
            record
          );
        });

      const registered = examRegistrations.size;

      const present = [...examRegistrations.keys()].filter((key) => {
        const record = filteredExamAttendance.find(
          (item) => `${item.exam_id}:${item.student_id}` === key
        );

        return (
          record &&
          String(record.attendance_status ?? "PRESENT").toUpperCase() ===
            "PRESENT"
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
        (item) =>
          Number(getRecordId(item)) === Number(registration.student_id)
      );

      const key = `${registration.exam_id}:${registration.student_id}`;

      const attendanceRecord = filteredExamAttendance.find(
        (record) =>
          `${record.exam_id}:${record.student_id}` === key
      );

      const exam = exams.find(
        (item) =>
          Number(getExamId(item)) === Number(registration.exam_id)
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

  const searchedAttendanceStatusRows = attendanceStatusRows.filter(
    (record) => {
      const search = attendanceSearch.trim().toLowerCase();

      return (
        String(record.student_id).toLowerCase().includes(search) ||
        String(record.student_name).toLowerCase().includes(search)
      );
    }
  );

  const filteredAttendanceStatusRows = searchedAttendanceStatusRows.filter(
    (record) =>
      selectedAttendanceStatus === "all" ||
      record.status.toLowerCase() === selectedAttendanceStatus
  );

  const searchedAttendanceRecords = filteredAttendance.filter((record) => {
    const student = students.find(
      (item) =>
        Number(getRecordId(item)) === Number(record.student_id)
    );

    const studentName =
      getStudentName(student) ?? `Student ${record.student_id}`;

    const search = attendanceSearch.trim().toLowerCase();

    return (
      String(record.student_id).toLowerCase().includes(search) ||
      String(studentName).toLowerCase().includes(search)
    );
  });

  function formatCheckInTime(value) {
    if (!value) return "—";

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);

    return date.toLocaleString("en-IN");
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

    const escapeCSV = (value) => {
      const text = String(value ?? "");
      return `"${text.replace(/"/g, '""')}"`;
    };

    const rows = filteredAttendanceStatusRows.map((record) => [
      record.student_id ?? "",
      record.student_name ?? "",
      record.exam_name ?? "",
      record.status ?? "",
      record.checked_in_at
        ? formatCheckInTime(record.checked_in_at)
        : "—",
      record.verification_method ?? "—",
    ]);

    const csvContent = [headers, ...rows]
      .map((row) => row.map(escapeCSV).join(","))
      .join("\r\n");

    const blob = new Blob(["\uFEFF" + csvContent], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;

    const examPart =
      selectedExamId === "all" ? "All" : `Exam_${selectedExamId}`;
    const statusPart = selectedAttendanceStatus.toUpperCase();
    const datePart = selectedAttendanceDate || "All_Dates";

    link.download = `ExamNova_Attendance_${examPart}_${statusPart}_${datePart}.csv`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(url);
  }

  function handleDownloadPDF() {
    const doc = new jsPDF();
    const reportRows = filteredAttendanceStatusRows;
    const registeredCount = reportRows.length;

    const presentCount = reportRows.filter(
      (record) => record.status === "Present"
    ).length;

    const absentCount = reportRows.filter(
      (record) => record.status === "Absent"
    ).length;

    const percentage =
      registeredCount > 0
        ? ((presentCount / registeredCount) * 100).toFixed(1)
        : "0.0";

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
    doc.text(
      `Attendance Date: ${selectedAttendanceDate || "All Dates"}`,
      14,
      48
    );
    doc.text(`Generated: ${new Date().toLocaleString("en-IN")}`, 14, 54);

    doc.setFontSize(11);
    doc.text(`Students in Report: ${registeredCount}`, 14, 66);
    doc.text(`Present: ${presentCount}`, 14, 73);
    doc.text(`Absent: ${absentCount}`, 14, 80);
    doc.text(`Attendance Percentage: ${percentage}%`, 14, 87);

    const tableRows = reportRows.map((record) => [
      record.student_id ?? "—",
      record.student_name ?? "—",
      record.exam_name ?? "—",
      record.status ?? "—",
      record.checked_in_at
        ? formatCheckInTime(record.checked_in_at)
        : "—",
      record.verification_method ?? "—",
    ]);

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
      body: tableRows,
      theme: "grid",
      styles: {
        fontSize: 8,
        cellPadding: 2,
      },
      headStyles: {
        fillColor: [37, 99, 235],
      },
    });

    const examPart =
      selectedExamId === "all" ? "All" : `Exam_${selectedExamId}`;
    const statusPart = selectedAttendanceStatus.toUpperCase();
    const datePart = selectedAttendanceDate || "All_Dates";

    doc.save(
      `ExamNova_Attendance_${examPart}_${statusPart}_${datePart}.pdf`
    );
  }

  return (
    <section>
      <div className="table-container">
        <h2>Examination Attendance</h2>
        <p>View student attendance recorded through QR verification.</p>

        {manualAttendanceMessage && (
          <p role="status" style={{ color: "var(--accent)", marginTop: "12px" }}>
            {manualAttendanceMessage}
          </p>
        )}

        {manualAttendanceError && (
          <p role="alert" style={{ color: "var(--danger-text)", marginTop: "12px" }}>
            {manualAttendanceError}
          </p>
        )}

        {attendanceCorrectionMessage && (
          <p role="status" style={{ color: "var(--accent)", marginTop: "12px" }}>
            {attendanceCorrectionMessage}
          </p>
        )}

        {attendanceCorrectionError && (
          <p role="alert" style={{ color: "var(--danger-text)", marginTop: "12px" }}>
            {attendanceCorrectionError}
          </p>
        )}

        <div style={{ margin: "20px 0" }}>
          <label
            htmlFor="attendance-exam"
            style={{
              display: "block",
              marginBottom: "8px",
              fontWeight: "600",
            }}
          >
            Filter by Examination
          </label>

          <select
            id="attendance-exam"
            value={selectedExamId}
            onChange={(event) => setSelectedExamId(event.target.value)}
            style={{
              padding: "10px",
              minWidth: "250px",
              maxWidth: "100%",
              borderRadius: "6px",
              border: "1px solid var(--rule-strong)",
            }}
          >
            <option value="all">All Examinations</option>
            {exams.map((exam) => (
              <option key={getExamId(exam)} value={getExamId(exam)}>
                {getExamName(exam)}
              </option>
            ))}
          </select>
        </div>

        <div style={{ margin: "0 0 20px" }}>
          <label
            htmlFor="attendance-date"
            style={{
              display: "block",
              marginBottom: "8px",
              fontWeight: "600",
            }}
          >
            Filter by Attendance Date
          </label>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "10px",
            }}
          >
            <input
              id="attendance-date"
              type="date"
              value={selectedAttendanceDate}
              onChange={(event) =>
                setSelectedAttendanceDate(event.target.value)
              }
              style={{
                padding: "10px",
                borderRadius: "6px",
                border: "1px solid var(--rule-strong)",
              }}
            />

            <button
              type="button"
              className="primary-button"
              onClick={() => setSelectedAttendanceDate("")}
              disabled={!selectedAttendanceDate}
            >
              Clear Date Filter
            </button>
          </div>
        </div>

        <div style={{ margin: "0 0 20px" }}>
          <button
            type="button"
            className="primary-button"
            onClick={handleDownloadCSV}
            disabled={filteredAttendanceStatusRows.length === 0}
            style={{ marginRight: "10px", marginBottom: "10px" }}
          >
            Download Attendance CSV
          </button>

          <button
            type="button"
            className="primary-button"
            onClick={handleDownloadPDF}
            disabled={filteredAttendanceStatusRows.length === 0}
            style={{ marginBottom: "10px" }}
          >
            Download Attendance PDF
          </button>
        </div>

        <div className="stats-grid">
          <StatCard
            title="Total Registered"
            value={totalRegistered}
            icon="👥"
            description="Unique exam registrations"
          />
          <StatCard
            title="Present"
            value={totalPresent}
            icon="✅"
            description="Students checked in"
          />
          <StatCard
            title="Absent"
            value={totalAbsent}
            icon="⏳"
            description="Students not yet checked in"
          />
          <StatCard
            title="Attendance Percentage"
            value={`${attendancePercentage}%`}
            icon="📊"
            description="Present out of registered"
          />
        </div>

        <div className="table-container" style={{ marginTop: "20px" }}>
          <h3>Attendance Distribution</h3>

          {totalRegistered === 0 ? (
            <p>No registered students are available for this selection.</p>
          ) : (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "36px",
                flexWrap: "wrap",
                padding: "18px 8px",
              }}
            >
              <div
                role="img"
                aria-label={`Attendance distribution: ${totalPresent} present and ${totalAbsent} absent`}
                style={{
                  width: "190px",
                  height: "190px",
                  borderRadius: "50%",
                  background: `conic-gradient(var(--accent) 0% ${Number(attendancePercentage)}%, var(--danger-text) ${Number(attendancePercentage)}% 100%)`,
                  display: "grid",
                  placeItems: "center",
                  flexShrink: 0,
                }}
              >
                <div
                  style={{
                    width: "128px",
                    height: "128px",
                    borderRadius: "50%",
                    background: "var(--sheet)",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    boxShadow: "0 1px 5px rgba(0,0,0,0.08)",
                  }}
                >
                  <strong style={{ fontSize: "27px" }}>
                    {attendancePercentage}%
                  </strong>
                  <span
                    style={{
                      fontSize: "12px",
                      color: "var(--muted)",
                    }}
                  >
                    Present
                  </span>
                </div>
              </div>

              <div style={{ minWidth: "160px" }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    marginBottom: "16px",
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: "13px",
                      height: "13px",
                      borderRadius: "3px",
                      background: "var(--accent)",
                    }}
                  />
                  <span>
                    Present: <strong>{totalPresent}</strong>
                  </span>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <span
                    aria-hidden="true"
                    style={{
                      width: "13px",
                      height: "13px",
                      borderRadius: "3px",
                      background: "var(--danger-text)",
                    }}
                  />
                  <span>
                    Absent: <strong>{totalAbsent}</strong>
                  </span>
                </div>

                <p
                  style={{
                    marginTop: "16px",
                    fontSize: "13px",
                    color: "var(--muted)",
                  }}
                >
                  Based on {totalRegistered} unique registered student(s).
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="table-container" style={{ marginTop: "20px" }}>
          <h3>Exam-wise Attendance Analytics</h3>

          {examAnalytics.length === 0 ? (
            <p>No examination data available.</p>
          ) : (
            examAnalytics.map((exam) => (
              <div key={exam.exam_id} style={{ marginBottom: "24px" }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: "12px",
                    flexWrap: "wrap",
                    marginBottom: "8px",
                  }}
                >
                  <strong>{exam.exam_name}</strong>
                  <span>{exam.percentage.toFixed(1)}% Present</span>
                </div>

                <div
                  role="progressbar"
                  aria-label={`${exam.exam_name} attendance`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(exam.percentage)}
                  style={{
                    width: "100%",
                    height: "14px",
                    background: "var(--rule)",
                    borderRadius: "8px",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${exam.percentage}%`,
                      height: "100%",
                      background: "var(--accent)",
                      borderRadius: "8px",
                      transition: "width 0.3s ease",
                    }}
                  />
                </div>

                <p style={{ marginTop: "8px", fontSize: "13px" }}>
                  Registered: {exam.registered} | Present: {exam.present} |
                  Absent: {exam.absent}
                </p>
              </div>
            ))
          )}
        </div>

        <div className="table-container" style={{ marginTop: "20px" }}>
          <h3>Student Attendance Status Report</h3>

          <div style={{ marginBottom: "16px" }}>
            <label
              htmlFor="attendance-status-filter"
              style={{
                display: "block",
                marginBottom: "8px",
                fontWeight: "600",
              }}
            >
              Filter by Attendance Status
            </label>

            <select
              id="attendance-status-filter"
              value={selectedAttendanceStatus}
              onChange={(event) =>
                setSelectedAttendanceStatus(event.target.value)
              }
              style={{
                padding: "10px",
                minWidth: "220px",
                maxWidth: "100%",
                borderRadius: "6px",
                border: "1px solid var(--rule-strong)",
              }}
            >
              <option value="all">All Students</option>
              <option value="present">Present Students</option>
              <option value="absent">Absent Students</option>
            </select>
          </div>

          <div style={{ marginBottom: "16px" }}>
            <input
              type="text"
              placeholder="Search by Student ID or Student Name..."
              value={attendanceSearch}
              onChange={(event) => setAttendanceSearch(event.target.value)}
              style={{
                width: "100%",
                maxWidth: "400px",
                padding: "12px",
                border: "1px solid var(--rule-strong)",
                borderRadius: "8px",
                fontSize: "14px",
              }}
            />
          </div>

          <p>
            Attendance status of every registered student for the selected
            examination.
          </p>

          <DataTable
            rows={filteredAttendanceStatusRows}
            emptyMessage="No registered students found."
            columns={[
              {
                key: "student_id",
                label: "Student ID",
                render: (item) => item.student_id,
              },
              {
                key: "student_name",
                label: "Student Name",
                render: (item) => item.student_name,
              },
              {
                key: "exam_name",
                label: "Examination",
                render: (item) => item.exam_name,
              },
              {
                key: "status",
                label: "Attendance Status",
                render: (item) => (
                  <strong
                    style={{
                      color:
                        item.status === "Present" ? "var(--accent)" : "var(--danger-text)",
                    }}
                  >
                    {item.status}
                  </strong>
                ),
              },
              {
                key: "checked_in_at",
                label: "Check-in Time",
                render: (item) =>
                  item.checked_in_at
                    ? formatCheckInTime(item.checked_in_at)
                    : "—",
              },
              {
                key: "verification_method",
                label: "Method",
                render: (item) => item.verification_method,
              },
              {
                key: "manual_action",
                label: "Action",
                render: (item) => {
                  const actionKey = `${item.exam_id}:${item.student_id}`;

                  const isUpdating =
                    markingAttendanceKey === actionKey ||
                    correctingAttendanceKey === actionKey;

                  if (item.status === "Absent") {
                    return (
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() => {
                          if (item.attendance_id) {
                            onCorrectAttendance(
                              item.attendance_id,
                              "PRESENT",
                              actionKey
                            );
                          } else {
                            onMarkManualAttendance(
                              item.exam_id,
                              item.student_id
                            );
                          }
                        }}
                        style={{
                          backgroundColor: "var(--accent)",
                          color: "var(--sheet)",
                          border: "none",
                          borderRadius: "6px",
                          padding: "10px 16px",
                          fontSize: "13px",
                          fontWeight: "600",
                          cursor: isUpdating ? "not-allowed" : "pointer",
                          whiteSpace: "nowrap",
                          opacity: isUpdating ? 0.6 : 1,
                        }}
                      >
                        {isUpdating ? "Updating..." : "Mark Present"}
                      </button>
                    );
                  }

                  return (
                    <button
                      type="button"
                      disabled={isUpdating || !item.attendance_id}
                      onClick={() =>
                        onCorrectAttendance(
                          item.attendance_id,
                          "ABSENT",
                          actionKey
                        )
                      }
                      style={{
                        backgroundColor: "var(--danger-text)",
                        color: "var(--sheet)",
                        border: "none",
                        borderRadius: "6px",
                        padding: "10px 16px",
                        fontSize: "13px",
                        fontWeight: "600",
                        cursor: isUpdating ? "not-allowed" : "pointer",
                        whiteSpace: "nowrap",
                        opacity: isUpdating ? 0.6 : 1,
                      }}
                    >
                      {isUpdating ? "Updating..." : "Mark Absent"}
                    </button>
                  );
                },
              },
            ]}
          />
        </div>

        <DataTable
          rows={searchedAttendanceRecords}
          emptyMessage="No attendance records found."
          columns={[
            {
              key: "attendance_id",
              label: "Attendance ID",
              render: (item) => item.attendance_id ?? "—",
            },
            {
              key: "student_id",
              label: "Student ID",
              render: (item) => item.student_id ?? "—",
            },
            {
              key: "student_name",
              label: "Student Name",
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
              key: "exam_id",
              label: "Exam ID",
              render: (item) => item.exam_id ?? "—",
            },
            {
              key: "checked_in_at",
              label: "Check-in Time",
              render: (item) => formatCheckInTime(item.checked_in_at),
            },
            {
              key: "verification_method",
              label: "Verification Method",
              render: (item) => item.verification_method ?? "—",
            },
          ]}
        />
      </div>
    </section>
  );
}
