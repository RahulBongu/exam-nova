import { useEffect, useState } from "react";

export function DelayedSkeleton({ rows = 4, delayMs = 150, label = "Loading content" }) {
  const [visible, setVisible] = useState(delayMs === 0);

  useEffect(() => {
    if (delayMs === 0) return undefined;
    const timer = window.setTimeout(() => setVisible(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs]);

  if (!visible) return null;

  return (
    <div className="ledger-sheet" role="status" aria-label={label}>
      <div className="skeleton-block">
        {Array.from({ length: rows }).map((_, index) => (
          <span
            key={index}
            className={`skeleton-line${index % 2 === 1 ? " short" : ""}`}
          />
        ))}
      </div>
    </div>
  );
}
