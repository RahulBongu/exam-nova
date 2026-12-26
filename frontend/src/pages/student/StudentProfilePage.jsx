import { useState, useEffect } from "react";
import { getMyProfile } from "../../api";

export function StudentProfilePage() {
  const [profile, setProfile] = useState(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadProfile() {
      try {
        setLoadingProfile(true);
        setProfileError("");
        const response = await getMyProfile();
        if (!cancelled) {
          setProfile(response);
        }
      } catch (error) {
        if (!cancelled) {
          setProfileError(error.message || "Unable to load your profile.");
        }
      } finally {
        if (!cancelled) {
          setLoadingProfile(false);
        }
      }
    }

    loadProfile();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loadingProfile) {
    return <div className="table-container"><p>Loading your profile...</p></div>;
  }

  if (profileError) {
    return (
      <div className="table-container">
        <h2>My Profile</h2>
        <p role="alert" style={{ color: "var(--danger-text)" }}>{profileError}</p>
      </div>
    );
  }

  const student = profile?.student || {};
  const details = [
    ["Full Name", student.full_name],
    ["Username", profile?.username],
    ["Student ID", student.student_id],
    ["Register Number", student.register_number],
    ["Email Address", student.email],
    ["Account Role", profile?.role],
  ];

  return (
    <section>
      <div className="table-container">
        <h2>My Profile</h2>
        <p>View your personal and student account information.</p>
        <div className="data-table-container" style={{ marginTop: "18px", overflowX: "auto" }}>
          <table className="data-table">
            <tbody>
              {details.map(([label, value]) => (
                <tr key={label}>
                  <th style={{ textAlign: "left", width: "220px" }}>{label}</th>
                  <td>{value === null || value === undefined || value === "" ? "Not provided" : value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
