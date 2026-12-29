import { useEffect, useState } from "react";
import { subscribeSlowServer } from "../api";

export function StatusBanners() {
  const [offline, setOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    const unsubSlow = subscribeSlowServer(setSlow);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      unsubSlow();
    };
  }, []);

  if (offline) {
    return (
      <div className="global-banner global-banner--error" role="alert">
        You are offline. Changes will wait until your connection returns.
      </div>
    );
  }

  if (slow) {
    return (
      <div className="global-banner" role="status">
        The server is waking up. This can take a few seconds.
      </div>
    );
  }

  return null;
}
