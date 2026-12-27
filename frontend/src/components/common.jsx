import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";

const ALERT_ICONS = {
  success: "check",
  error: "seal",
  warning: "calendar",
  info: "book",
};

export function StatCard({ title, value, description, valueClassName = "" }) {
  return (
    <div className="stat-card">
      <p>{title}</p>
      <h2 className={valueClassName}>{value}</h2>
      {description && <small>{description}</small>}
    </div>
  );
}

export function InlineAlert({ tone = "info", children, action, role }) {
  const resolvedRole =
    role || (tone === "error" ? "alert" : "status");
  return (
    <div className={`inline-alert inline-alert--${tone}`} role={resolvedRole}>
      <span className="alert-icon">
        <Icon name={ALERT_ICONS[tone] || "book"} size={16} />
      </span>
      <span className="inline-alert-body">{children}</span>
      {action && <span className="inline-alert-actions">{action}</span>}
    </div>
  );
}

export function StatusBadge({ tone = "neutral", icon, children }) {
  return (
    <span className={`status-badge status-badge--${tone}`}>
      {icon && <Icon name={icon} size={12} weight="bold" />}
      {children}
    </span>
  );
}

export function EmptyState({ icon = "book", title, message, action }) {
  return (
    <div className="empty-ledger">
      <span className="empty-ledger-icon">
        <Icon name={icon} size={26} />
      </span>
      {title && <h3>{title}</h3>}
      {message && <p>{message}</p>}
      {action && <div className="button-row">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ rows = 3, label = "Loading records" }) {
  return (
    <div className="skeleton-block" role="status" aria-label={label}>
      {Array.from({ length: rows }).map((_, index) => (
        <span
          key={index}
          className={`skeleton-line${index % 2 === 1 ? " short" : ""}`}
        />
      ))}
    </div>
  );
}

export function DataTable({
  columns,
  rows,
  caption,
  loading = false,
  emptyMessage = "No records found.",
  emptyAction,
  className = "",
}) {
  if (loading) {
    return (
      <div className={`ledger-sheet ${className}`}>
        <SkeletonRows rows={4} label="Loading table" />
      </div>
    );
  }

  if (!rows.length) {
    return (
      <div className={`ledger-sheet ${className}`}>
        <EmptyState
          title="No records yet"
          message={emptyMessage}
          action={emptyAction}
        />
      </div>
    );
  }

  return (
    <div className={`ledger-sheet ${className}`}>
      <div className="table-wrap">
        <table className="data-table">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key} scope="col">
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const key = [
                row.assignment_id,
                row.attendance_id,
                row.registration_id,
                row.attempt_id,
                row.exam_id,
                row.student_id,
                row.room_id,
                row.user_id,
                row.admin_id,
                row.id,
              ]
                .filter((v) => v !== null && v !== undefined)
                .join("-");
              return (
              <tr key={key || `row-${index}`}>
                {columns.map((column) => (
                  <td key={column.key}>
                    {column.render
                      ? column.render(row)
                      : row[column.key] ?? "—"}
                  </td>
                ))}
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title = "Confirm action",
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
  busy = false,
  onConfirm,
  onCancel,
}) {
  const dialogRef = useRef(null);
  const previousFocus = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    previousFocus.current = document.activeElement;
    const first = dialogRef.current?.querySelector(
      "button:not(:disabled), input:not(:disabled)"
    );
    first?.focus();

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busy) onCancel();
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = Array.from(
        dialogRef.current?.querySelectorAll(
          'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
        ) || []
      );
      if (!focusables.length) return;
      const firstEl = focusables[0];
      const lastEl = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === firstEl) {
        event.preventDefault();
        lastEl.focus();
      } else if (!event.shiftKey && document.activeElement === lastEl) {
        event.preventDefault();
        firstEl.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus.current?.focus?.();
    };
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        ref={dialogRef}
      >
        <h2 id="confirm-dialog-title">{title}</h2>
        <p>{message}</p>
        <div className="dialog-footer">
          <button
            type="button"
            className="secondary-button"
            onClick={onCancel}
            disabled={busy}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={tone === "danger" ? "danger-button" : "primary-button"}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "Working..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function CredentialSheet({ label, value, onCopied }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(String(value));
      setCopied(true);
      onCopied?.();
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="credential-sheet">
      <div>
        <span className="credential-sheet-label">{label}</span>
        <span className="credential-sheet-value">{value}</span>
      </div>
      <div className="credential-actions">
        <button
          type="button"
          className="secondary-button small-button"
          onClick={handleCopy}
        >
          <Icon name={copied ? "check" : "clipboard"} size={14} />
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
