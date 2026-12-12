import { useState } from "react";
import { Buildings, PencilSimple, Plus, Trash } from "@phosphor-icons/react";
import { createRoom, deleteRoom, updateRoom } from "../../api";
import {
  Alert,
  Badge,
  ConfirmModal,
  DataTable,
  Modal,
  StatCard,
} from "../../components/ui/UiKit";

export default function RoomsPage({ rooms, onRefresh, onToast }) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState(null);
  const [roomName, setRoomName] = useState("");
  const [capacity, setCapacity] = useState("30");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const totalCapacity = rooms.reduce((sum, r) => sum + Number(r.capacity ?? 0), 0);

  function openCreate() {
    setEditingRoom(null);
    setRoomName("");
    setCapacity("30");
    setFormError("");
    setFormOpen(true);
  }

  function openEdit(room) {
    setEditingRoom(room);
    setRoomName(room.room_name || "");
    setCapacity(String(room.capacity ?? 30));
    setFormError("");
    setFormOpen(true);
  }

  async function handleSave(event) {
    event.preventDefault();
    setFormError("");
    const capNum = Number(capacity);
    if (!Number.isInteger(capNum) || capNum < 1 || capNum > 500) {
      setFormError("Capacity must be an integer between 1 and 500.");
      return;
    }

    setSaving(true);
    try {
      const payload = { room_name: roomName.trim(), capacity: capNum };
      if (editingRoom) {
        await updateRoom(editingRoom.room_id, payload);
        onToast?.("Room updated successfully.", "success");
      } else {
        await createRoom(payload);
        onToast?.("Room created with generated seats.", "success");
      }
      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(err.message || "Unable to save room.");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteRoom(deleteTarget.room_id);
      setDeleteTarget(null);
      onToast?.("Room deleted.", "success");
      await onRefresh();
    } catch (err) {
      onToast?.(err.message || "Unable to delete room.", "error");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>Examination Halls & Rooms</h1>
          <p>Configure physical examination rooms and automatically provision seat slots.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <Plus size={16} weight="bold" /> Add Room
          </button>
        </div>
      </div>

      <div className="two-col-grid" style={{ marginBottom: "20px" }}>
        <StatCard
          title="Configured Rooms"
          value={rooms.length}
          icon={<Buildings size={18} weight="duotone" />}
        />
        <StatCard
          title="Total Seat Capacity"
          value={totalCapacity}
          meta="Auto-provisioned"
        />
      </div>

      <div className="surface-card">
        <DataTable
          rows={rooms}
          rowKey={(row) => row.room_id}
          searchPlaceholder="Search rooms..."
          searchKeys={["room_name"]}
          emptyTitle="No examination rooms configured"
          emptyDescription="Add a room with its seat capacity so offline exam seating allocation can assign candidates."
          columns={[
            {
              key: "room_id",
              label: "Room ID",
              render: (row) => <span className="mono">#{row.room_id}</span>,
            },
            {
              key: "room_name",
              label: "Hall / Room Name",
              render: (row) => <strong>{row.room_name}</strong>,
            },
            {
              key: "capacity",
              label: "Capacity",
              render: (row) => <span className="mono">{row.capacity} seats</span>,
            },
            {
              key: "available_seats",
              label: "Provisioned Seats",
              render: (row) => (
                <Badge tone={Number(row.available_seats) >= Number(row.capacity) ? "success" : "warning"}>
                  {row.available_seats ?? 0} seats ready
                </Badge>
              ),
            },
            {
              key: "actions",
              label: "Actions",
              render: (row) => (
                <div style={{ display: "flex", gap: "6px" }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => openEdit(row)}
                  >
                    <PencilSimple size={14} /> Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => setDeleteTarget(row)}
                  >
                    <Trash size={14} />
                  </button>
                </div>
              ),
            },
          ]}
        />
      </div>

      <Modal
        open={formOpen}
        title={editingRoom ? "Edit Room & Capacity" : "Add Examination Room"}
        onClose={() => setFormOpen(false)}
      >
        {formError && <Alert tone="danger">{formError}</Alert>}
        <form onSubmit={handleSave} style={{ display: "grid", gap: "14px" }}>
          <div className="form-field">
            <label htmlFor="rm-name">Room / Hall Name *</label>
            <input
              id="rm-name"
              className="input"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              placeholder="e.g. Hall A-102"
              maxLength={100}
              required
            />
          </div>
          <div className="form-field">
            <label htmlFor="rm-cap">Seat Capacity *</label>
            <input
              id="rm-cap"
              className="input mono"
              type="number"
              min="1"
              max="500"
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              required
            />
            <span className="field-hint">
              Seats S01–S{String(Math.max(1, Number(capacity) || 1)).padStart(2, "0")} are automatically synced.
            </span>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "6px" }}>
            <button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Saving..." : editingRoom ? "Save Room" : "Create Room"}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Room"
        message={`Delete "${deleteTarget?.room_name}" and all its seats? Rooms with existing seating assignments cannot be deleted.`}
        confirmLabel="Delete Room"
        danger
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
