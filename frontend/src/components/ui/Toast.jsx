import { createContext, useCallback, useContext, useState } from "react";
import { Icon } from "../icons";

const ToastContext = createContext({ pushToast: () => {} });

let nextToastId = 1;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (message, tone = "info", duration = 3500) => {
      const id = nextToastId++;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      if (duration > 0) {
        window.setTimeout(() => dismiss(id), duration);
      }
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div className="toast-region" aria-live="polite" aria-atomic="false">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast--${toast.tone}`} role="status">
            <span>{toast.message}</span>
            <button
              type="button"
              className="ghost-button small-button"
              onClick={() => dismiss(toast.id)}
              aria-label="Dismiss notification"
              style={{ minHeight: 24, padding: "0 4px", color: "inherit" }}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast() {
  return useContext(ToastContext);
}
