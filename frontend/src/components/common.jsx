export function StatCard({ title, value, description }) {
  return (
    <div className="stat-card">
      <p>{title}</p>
      <h2>{value}</h2>
      {description && <small>{description}</small>}
    </div>
  );
}

export function DataTable({ columns, rows, emptyMessage = "No records found." }) {
  if (!rows.length) {
    return (
      <div className="ledger-sheet">
        <div className="ledger-empty">{emptyMessage}</div>
      </div>
    );
  }

  return (
    <div className="ledger-sheet">
      <div className="data-table-container">
        <table className="data-table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key}>{column.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr
                key={
                  row.assignment_id ??
                  row.attendance_id ??
                  row.student_id ??
                  row.exam_id ??
                  row.room_id ??
                  row.id ??
                  index
                }
              >
                {columns.map((column) => (
                  <td key={column.key}>
                    {column.render
                      ? column.render(row)
                      : row[column.key] ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
