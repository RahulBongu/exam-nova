import { useMemo, useState } from "react";
import {
  CheckCircle,
  Info,
  MagnifyingGlass,
  WarningCircle,
  X,
} from "@phosphor-icons/react";

export function Badge({ children, tone = "neutral" }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function StatCard({ title, value, icon, meta }) {
  return (
    <div className="kpi-card">
      <div className="kpi-top">
        <span className="kpi-label">{title}</span>
        {icon && <div className="kpi-icon-box">{icon}</div>}
      </div>
      <div className="kpi-value-row">
        <span className="kpi-value">{value ?? "—"}</span>
        {meta ? <span className="kpi-meta">{meta}</span> : null}
      </div>
    </div>
  );
}

export function Alert({ tone = "info", children }) {
  const Icon =
    tone === "success"
      ? CheckCircle
      : tone === "warning" || tone === "danger"
        ? WarningCircle
        : Info;

  return (
    <div className={`alert alert-${tone}`} role={tone === "danger" ? "alert" : "status"}>
      <Icon size={18} weight="bold" style={{ flexShrink: 0, marginTop: "1px" }} />
      <div style={{ flex: 1 }}>{children}</div>
    </div>
  );
}

export function EmptyState({ icon, title, description, action }) {
  return (
    <div className="empty-state">
      {icon && <div className="empty-state-icon">{icon}</div>}
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action && <div style={{ marginTop: "8px" }}>{action}</div>}
    </div>
  );
}

export function SkeletonRows({ count = 4 }) {
  return (
    <div style={{ display: "grid", gap: "12px", padding: "8px 0" }}>
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="skeleton-line"
          style={{ width: `${index % 2 === 0 ? 100 : 86}%`, height: "16px" }}
        />
      ))}
    </div>
  );
}

export function Modal({ open, title, onClose, children, maxWidth = 540 }) {
  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-panel" style={{ maxWidth }} role="dialog" aria-modal="true">
        <div className="modal-header">
          <h3>{title}</h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidth={440}>
      <p style={{ margin: "0 0 20px", color: "var(--ink-secondary)", fontSize: "13.5px" }}>
        {message}
      </p>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
        <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className={`btn ${danger ? "btn-danger-solid" : "btn-primary"}`}
          onClick={onConfirm}
          disabled={busy}
        >
          {busy ? "Processing..." : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function DataTable({
  columns,
  rows,
  rowKey,
  searchPlaceholder = "Search records...",
  searchable = true,
  searchKeys = [],
  pageSize = 10,
  emptyTitle = "No records found",
  emptyDescription = "Records will appear here once created.",
  toolbarRight = null,
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  const filteredRows = useMemo(() => {
    const clean = query.trim().toLowerCase();
    if (!clean) return rows;

    return rows.filter((row) => {
      const values =
        searchKeys.length > 0
          ? searchKeys.map((key) => row?.[key])
          : Object.values(row || {});
      return values.some((val) => String(val ?? "").toLowerCase().includes(clean));
    });
  }, [rows, query, searchKeys]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const pagedRows = filteredRows.slice(startIndex, startIndex + pageSize);

  return (
    <div>
      {(searchable || toolbarRight) && (
        <div className="table-toolbar">
          {searchable ? (
            <div className="search-box">
              <MagnifyingGlass size={16} />
              <input
                type="search"
                className="input"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
                placeholder={searchPlaceholder}
              />
            </div>
          ) : (
            <div />
          )}
          {toolbarRight}
        </div>
      )}

      {pagedRows.length === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        <>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  {columns.map((column) => (
                    <th key={column.key}>{column.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pagedRows.map((row, index) => (
                  <tr
                    key={
                      rowKey
                        ? rowKey(row, startIndex + index)
                        : row.id ?? row.student_id ?? row.exam_id ?? startIndex + index
                    }
                  >
                    {columns.map((column) => (
                      <td key={column.key}>
                        {column.render ? column.render(row) : row[column.key] ?? "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {filteredRows.length > pageSize && (
            <div className="table-pagination">
              <span className="mono">
                Showing {startIndex + 1}–{Math.min(startIndex + pageSize, filteredRows.length)} of{" "}
                {filteredRows.length}
              </span>
              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
