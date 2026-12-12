import { useEffect, useState } from "react";
import { Armchair, FilePdf, Lightning, Trash } from "@phosphor-icons/react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  clearExamSeating,
  generateSeating,
  getSeatingAssignments,
} from "../../api";
import {
  Alert,
  Badge,
  ConfirmModal,
  DataTable,
  EmptyState,
  SkeletonRows,
} from "../../components/ui/UiKit";
import { getExamId, getExamMode, getExamName, getList } from "../../utils/format";

export default function SeatingPage({ exams, rooms, onToast }) {
  const offlineExams = exams.filter((e) => getExamMode(e) === "OFFLINE");
  const [selectedExamId, setSelectedExamId] = useState("");
  const activeExamId =
    selectedExamId || (offlineExams[0] ? String(getExamId(offlineExams[0])) : "");

  const [assignments, setAssignments] = useState([]);
  const [loadedExamId, setLoadedExamId] = useState("");
  const [busy, setBusy] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [error, setError] = useState("");

  const loading = Boolean(activeExamId) && loadedExamId !== activeExamId;

  async function refreshSeating(examId) {
    if (!examId) return;
    setError("");
    try {
      const res = await getSeatingAssignments(Number(examId));
      setAssignments(getList(res, ["assignments", "seating", "data"]));
    } catch (err) {
      setError(err.message || "Unable to load seating assignments.");
    } finally {
      setLoadedExamId(examId);
    }
  }

  useEffect(() => {
    if (!activeExamId) return;
    let cancelled = false;
    getSeatingAssignments(Number(activeExamId))
      .then((res) => {
        if (!cancelled) {
          setAssignments(getList(res, ["assignments", "seating", "data"]));
          setError("");
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Unable to load seating assignments.");
      })
      .finally(() => {
        if (!cancelled) setLoadedExamId(activeExamId);
      });
    return () => {
      cancelled = true;
    };
  }, [activeExamId]);

  async function handleGenerate() {
    if (!activeExamId) return;
    setBusy(true);
    setError("");
    try {
      const res = await generateSeating(Number(activeExamId));
      onToast?.(res?.message || "Seating generated.", "success");
      await refreshSeating(activeExamId);
    } catch (err) {
      setError(err.message || "Unable to generate seating.");
    } finally {
      setBusy(false);
    }
  }

  async function handleClearSeating() {
    if (!activeExamId) return;
    setBusy(true);
    try {
      const res = await clearExamSeating(Number(activeExamId));
      setClearOpen(false);
      onToast?.(res?.message || "Seating assignments cleared.", "success");
      await refreshSeating(activeExamId);
    } catch (err) {
      onToast?.(err.message || "Unable to clear seating.", "error");
    } finally {
      setBusy(false);
    }
  }

  function handleExportPdf() {
    if (assignments.length === 0) return;
    const exam = offlineExams.find(
      (e) => Number(getExamId(e)) === Number(activeExamId)
    );
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text("ExamNova — Offline Seating Plan", 14, 18);
    doc.setFontSize(11);
    doc.text(`Examination: ${getExamName(exam)} (ID: ${activeExamId})`, 14, 26);

    autoTable(doc, {
      startY: 34,
      head: [["Room", "Seat", "Register No.", "Student Name"]],
      body: assignments.map((a) => [
        a.room_name,
        a.seat_number,
        a.register_number,
        a.full_name,
      ]),
      styles: { fontSize: 9 },
      headStyles: { fillColor: [29, 78, 216] },
    });
    doc.save(`ExamNova_Seating_Exam_${activeExamId}.pdf`);
  }

  const byRoom = assignments.reduce((acc, item) => {
    const key = item.room_name || `Room ${item.room_id}`;
    if (!acc[key]) acc[key] = [];
    acc[key].push(item);
    return acc;
  }, {});

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>Offline Seating Plan</h1>
          <p>Allocate registered candidates across rooms and export hall seating charts.</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={assignments.length === 0}
            onClick={handleExportPdf}
          >
            <FilePdf size={16} /> Export PDF
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={!activeExamId || assignments.length === 0 || busy}
            onClick={() => setClearOpen(true)}
          >
            <Trash size={16} /> Clear Seating
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!activeExamId || busy}
            onClick={handleGenerate}
          >
            <Lightning size={16} weight="bold" />
            {busy ? "Allocating..." : "Generate Seating"}
          </button>
        </div>
      </div>

      <div className="surface-card">
        <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "end" }}>
          <div className="form-field" style={{ minWidth: "260px", flex: "1 1 280px", maxWidth: "420px" }}>
            <label htmlFor="seating-exam-select">Offline Examination</label>
            <select
              id="seating-exam-select"
              className="select"
              value={activeExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
            >
              {offlineExams.length === 0 && (
                <option value="">No offline examinations scheduled</option>
              )}
              {offlineExams.map((ex) => (
                <option key={getExamId(ex)} value={getExamId(ex)}>
                  {getExamName(ex)} ({ex.subject})
                </option>
              ))}
            </select>
          </div>
          <div style={{ display: "flex", gap: "8px", paddingBottom: "4px" }}>
            <Badge tone="accent">{assignments.length} Assigned</Badge>
            <Badge tone="neutral">{rooms.length} Rooms Configured</Badge>
          </div>
        </div>
        {error && (
          <div style={{ marginTop: "14px" }}>
            <Alert tone="danger">{error}</Alert>
          </div>
        )}
      </div>

      {loading ? (
        <div className="surface-card">
          <SkeletonRows count={5} />
        </div>
      ) : offlineExams.length === 0 ? (
        <div className="surface-card">
          <EmptyState
            icon={<Armchair size={24} />}
            title="No offline examinations"
            description="Schedule an OFFLINE examination first to allocate room seating."
          />
        </div>
      ) : assignments.length === 0 ? (
        <div className="surface-card">
          <EmptyState
            icon={<Armchair size={24} />}
            title="No seats assigned yet"
            description="Click Generate Seating above to allocate registered students into available rooms."
          />
        </div>
      ) : (
        <>
          <div className="rooms-grid" style={{ marginBottom: "20px" }}>
            {Object.entries(byRoom).map(([roomName, list]) => (
              <div className="room-box" key={roomName}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <h3 style={{ margin: 0, fontSize: "15.5px" }}>{roomName}</h3>
                  <Badge tone="accent">{list.length} Occupied</Badge>
                </div>
                <div className="seats-grid">
                  {list.map((item) => (
                    <div className="seat-tile assigned" key={item.assignment_id}>
                      <strong>{item.seat_number}</strong>
                      <span title={item.full_name}>{item.register_number}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="surface-card">
            <DataTable
              rows={assignments}
              rowKey={(row) => row.assignment_id}
              searchPlaceholder="Search student, register number, room, or seat..."
              searchKeys={["full_name", "register_number", "room_name", "seat_number"]}
              columns={[
                {
                  key: "room_name",
                  label: "Room",
                  render: (row) => <strong>{row.room_name}</strong>,
                },
                {
                  key: "seat_number",
                  label: "Seat",
                  render: (row) => <Badge tone="accent">{row.seat_number}</Badge>,
                },
                {
                  key: "register_number",
                  label: "Register No.",
                  render: (row) => <span className="mono">{row.register_number}</span>,
                },
                { key: "full_name", label: "Candidate Name" },
              ]}
            />
          </div>
        </>
      )}

      <ConfirmModal
        open={clearOpen}
        title="Clear Seating Assignments"
        message="Remove all seat allocations for this examination so seating can be regenerated?"
        confirmLabel="Clear Seating"
        danger
        busy={busy}
        onConfirm={handleClearSeating}
        onCancel={() => setClearOpen(false)}
      />
    </section>
  );
}
