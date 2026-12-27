import { useEffect, useMemo, useRef, useState } from "react";
import { getExamId, getExamName, getRecordId, getRoomName, getStudentName } from "../../lib/utils";
import { EmptyState, InlineAlert, SeatGrid, StatusBadge } from "../../components/ui";

export function SeatingPage({
  offlineExams = [],
  selectedExamId = "",
  onSelectExam,
  selectedExam,
  assignments = [],
  rooms = [],
  students = [],
  attendance = [],
  onGenerateSeating,
  generatingSeating = false,
  seatingMessage = "",
  seatingError = "",
  onMarkManualAttendance,
  onCorrectAttendance,
  markingAttendanceKey = null,
  correctingAttendanceKey = null,
}) {
  const [selectedRoomId, setSelectedRoomId] = useState("");
  const [selectedSeatNum, setSelectedSeatNum] = useState(null);
  const prevPresentRef = useRef(new Set());
  const [arrivedKeys, setArrivedKeys] = useState(new Set());

  const activeRoom =
    rooms.find((r) => String(r.room_id ?? r.id) === String(selectedRoomId)) ||
    rooms.find((r) =>
      assignments.some((a) => Number(a.room_id) === Number(r.room_id ?? r.id))
    ) ||
    rooms[0] ||
    null;
  const activeRoomId = activeRoom ? Number(activeRoom.room_id ?? activeRoom.id) : null;
  const capacity = Number(activeRoom?.capacity ?? activeRoom?.total_seats ?? 0);

  const attendanceByStudent = useMemo(() => {
    const map = new Map();
    attendance.forEach((row) => {
      if (!selectedExamId || Number(row.exam_id) === Number(selectedExamId)) {
        map.set(Number(row.student_id), row);
      }
    });
    return map;
  }, [attendance, selectedExamId]);

  const seats = useMemo(() => {
    if (!activeRoom || capacity <= 0) return [];
    const roomAssignments = assignments.filter((a) => Number(a.room_id) === activeRoomId);
    const items = [];
    for (let i = 0; i < capacity; i++) {
      const seatNum = i + 1;
      const assignment = roomAssignments.find((item) => {
        const raw = item.seat_number ?? item.seat_label ?? item.seat_name;
        const parsed = raw != null ? Number(String(raw).match(/\d+$/)?.[0]) : NaN;
        return Number.isFinite(parsed) && parsed === seatNum;
      });
      const student = assignment
        ? students.find((s) => Number(getRecordId(s)) === Number(assignment.student_id))
        : null;
      const att = assignment ? attendanceByStudent.get(Number(assignment.student_id)) : null;
      const isPresent = String(att?.attendance_status || "").toUpperCase() === "PRESENT";
      const state = isPresent ? "present" : assignment ? "assigned" : "empty";
      const key = `${activeRoomId}-${seatNum}`;
      items.push({
        key,
        seatNum,
        label: String(seatNum),
        state,
        selected: selectedSeatNum === seatNum,
        justArrived: arrivedKeys.has(key),
        assignment,
        student,
        att,
        ariaLabel: assignment
          ? `Seat ${seatNum}, ${getStudentName(student) || `Student ${assignment.student_id}`}, ${state}`
          : `Seat ${seatNum}, empty`,
      });
    }
    return items;
  }, [activeRoom, activeRoomId, capacity, assignments, students, attendanceByStudent, selectedSeatNum, arrivedKeys]);

  // Pulse seats newly marked present via 5s live polling.
  useEffect(() => {
    const present = new Set(seats.filter((s) => s.state === "present").map((s) => s.key));
    const prev = prevPresentRef.current;
    if (prev.size > 0) {
      const fresh = new Set();
      present.forEach((k) => {
        if (!prev.has(k)) fresh.add(k);
      });
      if (fresh.size > 0) {
        const t1 = window.setTimeout(() => setArrivedKeys(fresh), 0);
        const t2 = window.setTimeout(() => setArrivedKeys(new Set()), 950);
        prevPresentRef.current = present;
        return () => {
          window.clearTimeout(t1);
          window.clearTimeout(t2);
        };
      }
    }
    prevPresentRef.current = present;
    return undefined;
  }, [seats]);

  const presentCount = seats.filter((s) => s.state === "present").length;
  const assignedCount = seats.filter((s) => s.state === "assigned").length;
  const emptyCount = Math.max(0, capacity - presentCount - assignedCount);
  const progressRatio = capacity > 0 ? Math.min(1, presentCount / capacity) : 0;

  const selectedSeat =
    seats.find((s) => s.seatNum === selectedSeatNum) ||
    seats.find((s) => s.assignment) ||
    null;

  return (
    <section>
      <div className="sheet-toolbar">
        <div className="toolbar-group">
          <label htmlFor="seating-exam-select" className="sr-only">
            Select offline examination
          </label>
          <select
            id="seating-exam-select"
            className="filter-select"
            value={selectedExamId}
            onChange={(e) => {
              onSelectExam?.(e.target.value);
              setSelectedSeatNum(null);
            }}
            disabled={offlineExams.length === 0}
          >
            {offlineExams.length === 0 ? (
              <option value="">No offline examinations</option>
            ) : (
              offlineExams.map((exam) => {
                const id = String(getExamId(exam));
                return (
                  <option key={id} value={id}>
                    {getExamName(exam)}
                  </option>
                );
              })
            )}
          </select>

          {rooms.length > 1 && (
            <div className="chip-row" role="group" aria-label="Choose room">
              {rooms.map((room) => {
                const id = String(room.room_id ?? room.id);
                const active = activeRoomId === Number(id);
                return (
                  <button
                    key={id}
                    type="button"
                    className={`chip${active ? " active" : ""}`}
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedRoomId(id);
                      setSelectedSeatNum(null);
                    }}
                  >
                    {getRoomName(room)}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          className="primary-button"
          onClick={onGenerateSeating}
          disabled={generatingSeating || !selectedExam}
        >
          {generatingSeating ? "Generating..." : "Generate seating"}
        </button>
      </div>

      {seatingError && <InlineAlert tone="error">{seatingError}</InlineAlert>}
      {!seatingError && seatingMessage && <span className="sr-only" role="status">{seatingMessage}</span>}

      {activeRoom && capacity > 0 && (
        <div style={{ marginBottom: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
            <span className="sheet-meta">Live attendance in {getRoomName(activeRoom)}</span>
            <strong className="font-display" style={{ fontSize: 22 }}>
              {presentCount} of {capacity} present
            </strong>
          </div>
          <div className="hall-progress-track" role="progressbar" aria-valuenow={presentCount} aria-valuemin={0} aria-valuemax={capacity}>
            <div className="hall-progress-fill" style={{ transform: `scaleX(${progressRatio})` }} />
          </div>
        </div>
      )}

      {!activeRoom ? (
        <div className="ledger-sheet">
          <EmptyState
            icon="rooms"
            title="No rooms available"
            message="Add an examination room first to allocate seats."
          />
        </div>
      ) : (
        <div className="hall-workspace">
          <div className="hall-canvas">
            <SeatGrid
              seats={seats}
              columns={Math.min(6, Math.max(4, Math.ceil(Math.sqrt(capacity))))}
              showDesk
              onSelectSeat={(seat) => setSelectedSeatNum(seat.seatNum)}
              ariaLabel={`${getRoomName(activeRoom)} seat grid`}
            />
            <div className="hall-legend" aria-label="Seat legend">
              <span className="legend-item">
                <span className="legend-swatch legend-swatch--present" aria-hidden="true" />
                Present
              </span>
              <span className="legend-item">
                <span className="legend-swatch legend-swatch--assigned" aria-hidden="true" />
                Assigned
              </span>
              <span className="legend-item">
                <span className="legend-swatch" aria-hidden="true" />
                Empty
              </span>
            </div>
          </div>

          <aside className="hall-side" aria-label="Selected seat details">
            {selectedSeat ? (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                  <h3 className="font-display" style={{ fontSize: 30 }}>
                    Seat {selectedSeat.seatNum}
                  </h3>
                  <StatusBadge
                    tone={
                      selectedSeat.state === "present"
                        ? "success"
                        : selectedSeat.state === "assigned"
                          ? "neutral"
                          : "info"
                    }
                  >
                    {selectedSeat.state === "present"
                      ? "Present"
                      : selectedSeat.state === "assigned"
                        ? "Assigned"
                        : "Empty"}
                  </StatusBadge>
                </div>

                {selectedSeat.assignment ? (
                  <>
                    <div className="hall-detail-list">
                      <div className="hall-detail-row">
                        <span>Student</span>
                        <strong>{getStudentName(selectedSeat.student) || `Student ${selectedSeat.assignment.student_id}`}</strong>
                      </div>
                      <div className="hall-detail-row">
                        <span>Register no.</span>
                        <strong>{selectedSeat.student?.register_number || "—"}</strong>
                      </div>
                      <div className="hall-detail-row">
                        <span>Check-in</span>
                        <strong>
                          {selectedSeat.att?.verification_method
                            ? `Via ${selectedSeat.att.verification_method}`
                            : "Not checked in"}
                        </strong>
                      </div>
                    </div>

                    {selectedExam && (
                      <div style={{ marginTop: 14 }}>
                        {selectedSeat.att?.attendance_id ? (
                          <button
                            type="button"
                            className="secondary-button"
                            style={{ width: "100%" }}
                            disabled={correctingAttendanceKey !== null}
                            onClick={() =>
                              onCorrectAttendance?.(
                                selectedSeat.att.attendance_id,
                                selectedSeat.state === "present" ? "ABSENT" : "PRESENT",
                                `seat-${selectedSeat.att.attendance_id}`
                              )
                            }
                          >
                            {selectedSeat.state === "present" ? "Mark as absent" : "Mark as present"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="primary-button"
                            style={{ width: "100%" }}
                            disabled={markingAttendanceKey !== null}
                            onClick={() =>
                              onMarkManualAttendance?.(
                                Number(getExamId(selectedExam)),
                                Number(selectedSeat.assignment.student_id)
                              )
                            }
                          >
                            Mark present
                          </button>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="sheet-meta">This seat is currently unassigned.</p>
                )}
              </>
            ) : (
              <p className="sheet-meta">Select any seat to inspect its candidate.</p>
            )}

            <div style={{ marginTop: 26, paddingTop: 18, borderTop: "1px solid var(--rule)" }}>
              <h4 className="font-display" style={{ fontSize: 22, marginBottom: 8 }}>
                Room attendance tally
              </h4>
              <div className="hall-detail-list">
                <div className="hall-detail-row">
                  <span>Present</span>
                  <strong className="font-display" style={{ fontSize: 22 }}>{presentCount}</strong>
                </div>
                <div className="hall-detail-row">
                  <span>Assigned</span>
                  <strong className="font-display" style={{ fontSize: 22 }}>{assignedCount}</strong>
                </div>
                <div className="hall-detail-row">
                  <span>Empty</span>
                  <strong className="font-display" style={{ fontSize: 22 }}>{emptyCount}</strong>
                </div>
                <div className="hall-detail-row">
                  <span>Total capacity</span>
                  <strong className="font-display" style={{ fontSize: 22 }}>{capacity}</strong>
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
