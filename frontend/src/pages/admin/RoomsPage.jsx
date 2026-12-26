import { useState } from "react";
import { createRoom, updateRoom, deleteRoom } from "../../api";
import { getRoomName, getRecordId } from "../../lib/utils";
import { DataTable } from "../../components/common";

export function RoomsPage({ rooms, onRoomsChanged }) {
  const [showForm, setShowForm] = useState(false);
  const [editingRoomId, setEditingRoomId] = useState(null);
  const [roomName, setRoomName] = useState("");
  const [capacity, setCapacity] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingRoomId, setDeletingRoomId] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  function resetForm() {
    setRoomName("");
    setCapacity("");
    setEditingRoomId(null);
    setShowForm(false);
  }

  function openCreate() {
    setError("");
    setMessage("");
    resetForm();
    setShowForm(true);
  }

  function openEdit(room) {
    setError("");
    setMessage("");
    setEditingRoomId(getRecordId(room));
    setRoomName(room.room_name ?? getRoomName(room) ?? "");
    setCapacity(room.capacity != null ? String(room.capacity) : "");
    setShowForm(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setMessage("");

    const roomData = {
      room_name: roomName.trim(),
      capacity: Number(capacity),
    };

    try {
      setSaving(true);

      const result = editingRoomId
        ? await updateRoom(editingRoomId, roomData)
        : await createRoom(roomData);

      if (onRoomsChanged) {
        await onRoomsChanged();
      }

      setMessage(
        result?.message ||
          (editingRoomId ? "Room updated successfully." : "Room created successfully.")
      );
      resetForm();
    } catch (requestError) {
      setError(requestError.message || "Unable to save the room.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteRoom(room) {
    const roomId = getRecordId(room);
    if (!roomId) return;

    const name = getRoomName(room) ?? `Room ${roomId}`;
    const confirmed = window.confirm(
      `Delete ${name} (Room ID: ${roomId})? This cannot be undone.`
    );

    if (!confirmed) return;

    setError("");
    setMessage("");
    setDeletingRoomId(roomId);

    try {
      const result = await deleteRoom(roomId);

      if (Number(editingRoomId) === Number(roomId)) {
        resetForm();
      }

      if (onRoomsChanged) {
        await onRoomsChanged();
      }

      setMessage(result?.message || "Room deleted successfully.");
    } catch (requestError) {
      setError(requestError.message || "Unable to delete the room.");
    } finally {
      setDeletingRoomId(null);
    }
  }

  return (
    <section>
      <div className="page-heading-row">
        <div>
          <h2>Examination Rooms</h2>
          <p>View room capacities and availability.</p>
        </div>

        <button
          type="button"
          className="primary-button"
          onClick={() => (showForm ? resetForm() : openCreate())}
        >
          {showForm ? "Cancel" : "+ Add Room"}
        </button>
      </div>

      {message && (
        <p role="status" className="success-message">
          {message}
        </p>
      )}

      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}

      {showForm && (
        <div className="table-container" style={{ marginBottom: "24px" }}>
          <h3>{editingRoomId ? "Edit Room" : "Add New Room"}</h3>

          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="room-name">Room Name *</label>
              <input
                id="room-name"
                type="text"
                value={roomName}
                onChange={(event) => setRoomName(event.target.value)}
                placeholder="Enter room name"
                maxLength={100}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="room-capacity">Capacity *</label>
              <input
                id="room-capacity"
                type="number"
                min="1"
                max="10000"
                value={capacity}
                onChange={(event) => setCapacity(event.target.value)}
                placeholder="Enter capacity"
                required
              />
            </div>

            <button type="submit" className="primary-button" disabled={saving}>
              {saving
                ? "Saving Room..."
                : editingRoomId
                  ? "Save Changes"
                  : "Add Room"}
            </button>
          </form>
        </div>
      )}

      <DataTable
        rows={rooms}
        emptyMessage="No rooms found."
        columns={[
          {
            key: "room_id",
            label: "Room ID",
            render: (room) => getRecordId(room) ?? "—",
          },
          {
            key: "room_name",
            label: "Room Name",
            render: (room) => getRoomName(room),
          },
          {
            key: "capacity",
            label: "Capacity",
            render: (room) => room.capacity ?? room.total_seats ?? "—",
          },
          {
            key: "available_seats",
            label: "Seats in System",
            render: (room) => room.available_seats ?? "—",
          },
          {
            key: "actions",
            label: "Actions",
            render: (room) => {
              const roomId = getRecordId(room);
              const isDeleting = Number(deletingRoomId) === Number(roomId);

              return (
                <div className="button-row">
                  <button
                    type="button"
                    className="secondary-button small-button"
                    onClick={() => openEdit(room)}
                    disabled={deletingRoomId !== null}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="danger-button small-button"
                    onClick={() => handleDeleteRoom(room)}
                    disabled={deletingRoomId !== null}
                  >
                    {isDeleting ? "Deleting..." : "Delete"}
                  </button>
                </div>
              );
            },
          },
        ]}
      />
    </section>
  );
}
