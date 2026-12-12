import { useMemo, useState } from "react";
import { Check, FileCsv, FilePdf, X } from "@phosphor-icons/react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { correctAttendance, markManualAttendance } from "../../api";
import { Badge, DataTable, StatCard } from "../../components/ui/UiKit";
import { downloadCSVFile, formatDateTime, getExamId, getExamName } from "../../utils/format";

export default function AttendancePage({
  attendance,
  exams,
  students,
  registrations,
  onRefresh,
  onToast,
}) {
  const [selectedExamId, setSelectedExamId] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [busyKey, setBusyKey] = useState(null);

  const studentMap = useMemo(
    () => new Map(students.map((s) => [Number(s.student_id), s])),
    [students]
  );
  const examMap = useMemo(
    () => new Map(exams.map((e) => [Number(getExamId(e)), e])),
    [exams]
  );
  const attendanceMap = useMemo(() => {
    const map = new Map();
    attendance.forEach((a) => {
      map.set(`${a.exam_id}:${a.student_id}`, a);
    });
    return map;
  }, [attendance]);

  const rows = useMemo(() => {
    return registrations
      .filter((reg) =>
        selectedExamId ? Number(reg.exam_id) === Number(selectedExamId) : true
      )
      .map((reg) => {
        const key = `${reg.exam_id}:${reg.student_id}`;
        const att = attendanceMap.get(key);
        const st = studentMap.get(Number(reg.student_id));
        const ex = examMap.get(Number(reg.exam_id));
        const status = att?.attendance_status || "ABSENT";

        return {
          key,
          attendance_id: att?.attendance_id ?? null,
          exam_id: reg.exam_id,
          exam_name: reg.exam_name || getExamName(ex),
          student_id: reg.student_id,
          register_number: reg.register_number || st?.register_number || "—",
          full_name: reg.full_name || st?.full_name || "—",
          attendance_status: status,
          verification_method: att?.verification_method || "—",
          checked_in_at: att?.checked_in_at || null,
        };
      })
      .filter((row) =>
        statusFilter === "ALL" ? true : row.attendance_status === statusFilter
      );
  }, [registrations, attendanceMap, studentMap, examMap, selectedExamId, statusFilter]);

  const presentCount = rows.filter((r) => r.attendance_status === "PRESENT").length;
  const absentCount = rows.length - presentCount;

  async function handleSetStatus(row, targetStatus) {
    setBusyKey(row.key);
    try {
      if (row.attendance_id) {
        await correctAttendance(row.attendance_id, targetStatus);
      } else if (targetStatus === "PRESENT") {
        await markManualAttendance({
          exam_id: Number(row.exam_id),
          student_id: Number(row.student_id),
        });
      }
      onToast?.(`Marked ${row.full_name} as ${targetStatus}.`, "success");
      await onRefresh();
    } catch (err) {
      onToast?.(err.message || "Unable to update attendance.", "error");
    } finally {
      setBusyKey(null);
    }
  }

  function exportCsv() {
    if (rows.length === 0) return;
    downloadCSVFile(
      `ExamNova_Attendance_${selectedExamId || "All"}.csv`,
      ["Register No.", "Student Name", "Exam", "Status", "Method", "Checked In At"],
      rows.map((r) => [
        r.register_number,
        r.full_name,
        r.exam_name,
        r.attendance_status,
        r.verification_method,
        formatDateTime(r.checked_in_at),
      ])
    );
  }

  function exportPdf() {
    if (rows.length === 0) return;
    const doc = new jsPDF({ orientation: "landscape" });
    doc.setFontSize(16);
    doc.text("ExamNova — Attendance Report", 14, 18);
    doc.setFontSize(10);
    doc.text(`Total: ${rows.length}   Present: ${presentCount}   Absent: ${absentCount}`, 14, 25);

    autoTable(doc, {
      startY: 32,
      head: [["Register No.", "Student Name", "Examination", "Status", "Method", "Checked In"]],
      body: rows.map((r) => [
        r.register_number,
        r.full_name,
        r.exam_name,
        r.attendance_status,
        r.verification_method,
        formatDateTime(r.checked_in_at),
      ]),
      styles: { fontSize: 8.5 },
      headStyles: { fillColor: [29, 78, 216] },
    });
    doc.save(`ExamNova_Attendance_${selectedExamId || "All"}.pdf`);
  }

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>Attendance Roster</h1>
          <p>Monitor QR check-ins, record manual attendance, and export attendance logs.</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={rows.length === 0}
            onClick={exportCsv}
          >
            <FileCsv size={16} /> Export CSV
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={rows.length === 0}
            onClick={exportPdf}
          >
            <FilePdf size={16} /> Export PDF
          </button>
        </div>
      </div>

      <div className="three-col-grid" style={{ marginBottom: "20px" }}>
        <StatCard title="Registered Entries" value={rows.length} />
        <StatCard title="Present" value={presentCount} />
        <StatCard title="Absent" value={absentCount} />
      </div>

      <div className="surface-card">
        <DataTable
          rows={rows}
          rowKey={(row) => row.key}
          searchPlaceholder="Search candidate, register number, or exam..."
          searchKeys={["full_name", "register_number", "exam_name"]}
          toolbarRight={
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <select
                className="select"
                style={{ width: "auto", minWidth: "200px" }}
                value={selectedExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
              >
                <option value="">All Examinations</option>
                {exams.map((ex) => (
                  <option key={getExamId(ex)} value={getExamId(ex)}>
                    {getExamName(ex)}
                  </option>
                ))}
              </select>
              <select
                className="select"
                style={{ width: "auto" }}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="ALL">All Statuses</option>
                <option value="PRESENT">Present Only</option>
                <option value="ABSENT">Absent Only</option>
              </select>
            </div>
          }
          columns={[
            {
              key: "register_number",
              label: "Register No.",
              render: (row) => <span className="mono">{row.register_number}</span>,
            },
            { key: "full_name", label: "Candidate" },
            { key: "exam_name", label: "Examination" },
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
              render: (row) => <span className="mono">{row.verification_method}</span>,
            },
            {
              key: "checked_in_at",
              label: "Checked In",
              render: (row) => (
                <span className="mono" style={{ fontSize: "12px" }}>
                  {formatDateTime(row.checked_in_at)}
                </span>
              ),
            },
            {
              key: "actions",
              label: "Action",
              render: (row) => {
                const isBusy = busyKey === row.key;
                return row.attendance_status === "PRESENT" ? (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={isBusy}
                    onClick={() => handleSetStatus(row, "ABSENT")}
                  >
                    <X size={14} /> Mark Absent
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={isBusy}
                    onClick={() => handleSetStatus(row, "PRESENT")}
                  >
                    <Check size={14} /> Mark Present
                  </button>
                );
              },
            },
          ]}
        />
      </div>
    </section>
  );
}
