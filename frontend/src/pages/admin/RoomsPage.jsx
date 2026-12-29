import { useState } from "react";
import { createRoom, updateRoom, deleteRoom } from "../../api";
import { getRoomName, getRecordId } from "../../lib/utils";
import {
  ConfirmDialog,
  DataTable,
  InlineAlert,
} from "../../components/common";
import { Icon } from "../../components/icons";

export function RoomsPage({ rooms, onRoomsChanged }) {
  const [showForm, setShowForm] = useState(false);
  const [editingRoomId, setEditingRoomId] = useState(null);
  const [roomName, setRoomName] = useState("");
  const [capacity, setCapacity] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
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
    const roomData = { room_name: roomName.trim(), capacity: Number(capacity) };
    try {
      setSaving(true);
      const result = editingRoomId
        ? await updateRoom(editingRoomId, roomData)
        : await createRoom(roomData);
      await onRoomsChanged?.();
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

  async function performDelete() {
    const roomId = getRecordId(deleteTarget);
    if (!roomId) return;
    setError("");
    setMessage("");
    setDeleting(true);
    try {
      const result = await deleteRoom(roomId);
      if (Number(editingRoomId) === Number(roomId)) resetForm();
      await onRoomsChanged?.();
      setMessage(result?.message || "Room deleted successfully.");
      setDeleteTarget(null);
    } catch (requestError) {
      setError(requestError.message || "Unable to delete the room.");
    } finally {
      setDeleting(false);
    }
  }

  const totalCapacity = rooms.reduce(
    (sum, room) => sum + Number(room.capacity ?? room.total_seats ?? 0),
    0
  );

  return (
    <section>
      <div className="sheet-toolbar">
        <div>
          <h3>Examination rooms</h3>
          <p>
            {rooms.length} {rooms.length === 1 ? "room" : "rooms"} ·{" "}
            {totalCapacity} seats total
          </p>
        </div>
        <button
          type="button"
          className="primary-button"
          onClick={showForm ? resetForm : openCreate}
        >
          <Icon name={showForm ? "arrowLeft" : "plus"} size={15} />
          {showForm ? "Cancel" : "Add room"}
        </button>
      </div>

      {message && <InlineAlert tone="success">{message}</InlineAlert>}
      {error && <InlineAlert tone="error">{error}</InlineAlert>}

      {showForm && (
        <div className="ledger-sheet">
          <div className="sheet-header">
            <h3>{editingRoomId ? "Edit room" : "Add room"}</h3>
            <span className="sheet-meta">
              {editingRoomId ? `ID ${editingRoomId}` : "NEW RECORD"}
            </span>
          </div>
          <div className="sheet-body">
            <form onSubmit={handleSubmit}>
              <div className="field-row">
                <div className="form-group">
                  <label htmlFor="room-name">Room name</label>
                  <input
                    id="room-name"
                    type="text"
                    value={roomName}
                    onChange={(event) => setRoomName(event.target.value)}
                    placeholder="e.g. Room A"
                    maxLength={100}
                    required
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="room-capacity">Seat capacity</label>
                  <input
                    id="room-capacity"
                    type="number"
                    min="1"
                    max="10000"
                    value={capacity}
                    onChange={(event) => setCapacity(event.target.value)}
                    placeholder="Number of seats"
                    required
                  />
                </div>
              </div>
              <button type="submit" className="primary-button" disabled={saving}>
                <Icon name="check" size={15} />
                {saving ? "Saving..." : editingRoomId ? "Save changes" : "Add room"}
              </button>
            </form>
          </div>
        </div>
      )}

      <DataTable
        caption="Examination rooms and capacities"
        rows={rooms}
        emptyMessage="No rooms found. Add a room to enable seating allocation."
        columns={[
          {
            key: "room_id",
            label: "ID",
            render: (room) => getRecordId(room) ?? "—",
          },
          {
            key: "room_name",
            label: "Room",
            render: (room) => <strong>{getRoomName(room)}</strong>,
          },
          {
            key: "capacity",
            label: "Capacity",
            render: (room) => room.capacity ?? room.total_seats ?? "—",
          },
          {
            key: "actions",
            label: "Actions",
            render: (room) => (
              <div className="table-actions">
                <button
                  type="button"
                  className="secondary-button small-button"
                  onClick={() => openEdit(room)}
                  disabled={deleting}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="danger-button small-button"
                  onClick={() => setDeleteTarget(room)}
                  disabled={deleting}
                >
                  Delete
                </button>
              </div>
            ),
          },
        ]}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete room?"
        message={`Delete ${getRoomName(deleteTarget)} (ID: ${getRecordId(
          deleteTarget
        )})? Seats belonging to this room will also be removed. This cannot be undone.`}
        confirmLabel="Delete room"
        busy={deleting}
        onConfirm={performDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
