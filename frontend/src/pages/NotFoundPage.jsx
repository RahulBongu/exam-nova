import { Link } from "react-router-dom";

export function NotFoundPage({ homePath = "/" }) {
  return (
    <section className="page-placeholder" aria-label="Page not found">
      <p className="font-display" style={{ fontSize: 64, lineHeight: 1, margin: 0, color: "var(--ink)" }}>
        404
      </p>
      <h2>Page not found</h2>
      <p>That address does not match any register or hall view in ExamNova.</p>
      <Link to={homePath} className="primary-button" style={{ marginTop: 8 }}>
        Return to home
      </Link>
    </section>
  );
}
