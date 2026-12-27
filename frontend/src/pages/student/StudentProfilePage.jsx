import { useState, useEffect } from "react";
import { getMyProfile } from "../../api";
import { InlineAlert, SkeletonRows } from "../../components/common";

export function StudentProfilePage() {
  const [profile, setProfile] = useState(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState("");

  function handleRetry() {
    setLoadingProfile(true);
    setProfileError("");
    getMyProfile()
      .then((data) => setProfile(data))
      .catch((error) =>
        setProfileError(error.message || "Unable to load your profile.")
      )
      .finally(() => setLoadingProfile(false));
  }

  useEffect(() => {
    let cancelled = false;
    getMyProfile()
      .then((data) => {
        if (!cancelled) setProfile(data);
      })
      .catch((error) => {
        if (!cancelled)
          setProfileError(error.message || "Unable to load your profile.");
      })
      .finally(() => {
        if (!cancelled) setLoadingProfile(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loadingProfile) {
    return (
      <div className="ledger-sheet">
        <SkeletonRows rows={4} label="Loading profile" />
      </div>
    );
  }

  if (profileError) {
    return (
      <div className="ledger-sheet">
        <div className="sheet-body">
          <InlineAlert
            tone="error"
            action={
              <button
                type="button"
                className="secondary-button small-button"
                onClick={handleRetry}
              >
                Retry
              </button>
            }
          >
            {profileError}
          </InlineAlert>
        </div>
      </div>
    );
  }

  const student = profile?.student || {};
  const details = [
    ["Full name", student.full_name],
    ["Username", profile?.username],
    ["Student ID", student.student_id],
    ["Register number", student.register_number],
    ["Email address", student.email],
    ["Account role", profile?.role],
  ];

  return (
    <section>
      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>My profile</h3>
          <span className="sheet-meta">Student record</span>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <caption className="sr-only">Student profile details</caption>
            <tbody>
              {details.map(([label, value]) => (
                <tr key={label}>
                  <th scope="row" className="profile-label">
                    {label}
                  </th>
                  <td>
                    {value === null || value === undefined || value === ""
                      ? "Not provided"
                      : value}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
