import { useEffect, useRef } from "react";
import { Icon } from "../icons";

export function Drawer({ open, title, onClose, footer, children, width }) {
  const panelRef = useRef(null);
  const previousFocus = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    previousFocus.current = document.activeElement;
    const first = panelRef.current?.querySelector(
      "input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)"
    );
    first?.focus();

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose?.();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="drawer-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={panelRef}
        style={width ? { width } : undefined}
      >
        <div className="drawer-header">
          <h2>{title}</h2>
          <button
            type="button"
            className="ghost-button small-button"
            onClick={onClose}
            aria-label="Close panel"
          >
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-footer">{footer}</div>}
      </div>
    </div>
  );
}
