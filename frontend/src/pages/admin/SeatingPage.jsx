import { getStudentName, getRoomName, getRecordId } from "../../lib/utils";
import { DataTable } from "../../components/common";

export function SeatingPage({ assignments, rooms, students, selectedExam }) {
  const totalCapacity = rooms.reduce(
    (total, room) =>
      total + Number(room.capacity ?? room.total_seats ?? 0),
    0
  );

  return (
    <section className="table-container">
      <h2>Visual Seating Chart</h2>
      <p>
        {selectedExam
          ? `Room-wise seating allocation for ${selectedExam.exam_name || `Examination #${selectedExam.exam_id}`}.`
          : "Room-wise seating allocation for your examination."}
      </p>

      <div className="legend-list" aria-label="Seat legend">
        <span className="legend-item">
          <span className="legend-mark legend-mark--assigned" aria-hidden="true">
            ✓
          </span>
          Assigned
        </span>
        <span className="legend-item">
          <span className="legend-mark" aria-hidden="true">
            ·
          </span>
          Empty
        </span>
      </div>

      <div className="rooms-grid">
        {rooms.map((room, index) => {
          const roomId = room.room_id ?? room.id;
          const roomName = getRoomName(room);
          const capacity = Number(room.capacity ?? room.total_seats ?? 0);

          const roomAssignments = assignments.filter(
            (assignment) =>
              Number(assignment.room_id) === Number(roomId)
          );

          const seatIdStart = rooms.slice(0, index).reduce(
            (total, previousRoom) =>
              total +
              Number(previousRoom.capacity ?? previousRoom.total_seats ?? 0),
            0
          );

          return (
            <div className="room-card" key={roomId ?? index}>
              <h3>{roomName}</h3>
              <p>
                Capacity: {capacity} | Assigned: {roomAssignments.length}
              </p>

              <div className="seats-grid">
                {Array.from({ length: capacity }, (_, seatIndex) => {
                  const seatNumber = seatIndex + 1;
                  const expectedSeatId = seatIdStart + seatNumber;

                  const assignment = roomAssignments.find((item) => {
                    const localSeatNumber =
                      item.seat_number ??
                      item.seat_label ??
                      item.seat_name;

                    if (
                      localSeatNumber !== null &&
                      localSeatNumber !== undefined
                    ) {
                      const parsed = Number(
                        String(localSeatNumber).match(/\d+$/)?.[0]
                      );

                      if (Number.isFinite(parsed)) {
                        return parsed === seatNumber;
                      }
                    }

                    return Number(item.seat_id) === expectedSeatId;
                  });

                  const student = assignment
                    ? students.find(
                        (entry) =>
                          Number(getRecordId(entry)) ===
                          Number(assignment.student_id)
                      )
                    : null;

                  return (
                    <div
                      key={seatNumber}
                      className={`seat ${
                        assignment ? "seat-assigned" : "seat-empty"
                      }`}
                      title={
                        assignment
                          ? `Student ID: ${assignment.student_id}`
                          : "This seat is empty"
                      }
                    >
                      <strong>
                        {roomName} - {seatNumber}
                      </strong>
                      <span className="seat-state">
                        {assignment ? "✓ Assigned" : "· Empty"}
                      </span>
                      <span>
                        {assignment
                          ? getStudentName(student) ??
                            `Student ${assignment.student_id}`
                          : "No student"}
                      </span>
                      {assignment && (
                        <small>ID: {assignment.student_id}</small>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {rooms.length === 0 && <p>No rooms available.</p>}

      <div className="sheet-toolbar">
        <div>
          <h3>Seating assignments</h3>
          <p>
            Total assigned: {assignments.length} · Total capacity: {totalCapacity} ·
            Empty seats: {Math.max(0, totalCapacity - assignments.length)}
          </p>
        </div>
        <span className="sheet-meta">ROOM-WISE ALLOCATION</span>
      </div>

      <DataTable
        rows={assignments}
        emptyMessage="No seating assignments found."
        columns={[
          {
            key: "assignment_id",
            label: "Assignment ID",
            render: (item) => item.assignment_id ?? item.id ?? "—",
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
                getStudentName(student) ??
                `Student ${item.student_id ?? ""}`
              );
            },
          },
          {
            key: "room_id",
            label: "Room ID",
            render: (item) => item.room_id ?? "—",
          },
          {
            key: "seat_id",
            label: "Seat ID",
            render: (item) => item.seat_id ?? "—",
          },
        ]}
      />
    </section>
  );
}
