import { formatDate, getStudentName, getExamName, getRecordId, getExamId, downloadQrCode, downloadAllQrCodesAsZip, printQrCodes } from "../../lib/utils";

export function QrCodesPage({
  exams,
  students,
  selectedExamId,
  setSelectedExamId,
  qrCodes,
  generatingQr,
  qrMessage,
  qrError,
  onGenerate,
}) {
  const selectedExam = exams.find(
    (exam) => Number(getExamId(exam)) === Number(selectedExamId)
  );

  return (
    <section>
      <div className="table-container">
        <h2>Student QR Code Generation</h2>
        <p>
          Generate a unique QR code for each student registered for an
          examination.
        </p>

        <div style={{ marginTop: "20px", marginBottom: "16px" }}>
          <label
            htmlFor="qr-exam-select"
            style={{
              display: "block",
              marginBottom: "8px",
              fontWeight: "600",
            }}
          >
            Select Examination
          </label>

          <select
            id="qr-exam-select"
            value={selectedExamId}
            onChange={(event) => setSelectedExamId(event.target.value)}
            disabled={generatingQr}
            style={{
              padding: "10px",
              minWidth: "250px",
              maxWidth: "100%",
              borderRadius: "6px",
              border: "1px solid var(--rule-strong)",
            }}
          >
            <option value="">Choose an examination</option>
            {exams.map((exam) => (
              <option key={getExamId(exam)} value={getExamId(exam)}>
                {getExamName(exam)} (ID: {getExamId(exam)})
              </option>
            ))}
          </select>
        </div>

        {selectedExam && (
          <div style={{ marginBottom: "16px" }}>
            <p>
              <strong>Examination:</strong> {getExamName(selectedExam)}
            </p>
            <p>
              <strong>Exam Date:</strong>{" "}
              {formatDate(selectedExam.exam_date ?? selectedExam.date)}
            </p>
          </div>
        )}

        <button
          className="primary-button"
          onClick={onGenerate}
          disabled={!selectedExamId || generatingQr || exams.length === 0}
        >
          {generatingQr ? "Generating QR Codes..." : "Generate QR Codes"}
        </button>

        {qrMessage && (
          <p role="status" style={{ color: "green", marginTop: "16px" }}>
            {qrMessage}
          </p>
        )}

        {qrError && (
          <p role="alert" style={{ color: "var(--danger-text)", marginTop: "16px" }}>
            {qrError}
          </p>
        )}

        <p
          style={{
            marginTop: "18px",
            color: "var(--warning-text)",
            fontSize: "13px",
          }}
        >
          Important: Generating QR codes again for the same exam replaces the
          previous credentials. Previously issued QR codes may no longer work.
        </p>
      </div>

      {qrCodes.length > 0 && (
        <div className="table-container" style={{ marginTop: "24px" }}>
          <h2>Generated Student QR Codes</h2>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "10px",
              marginTop: "10px",
            }}
          >
            <button
              type="button"
              className="primary-button"
              onClick={() =>
                printQrCodes(qrCodes, students, selectedExamId)
              }
            >
              Print All QR Codes
            </button>

            <button
              type="button"
              className="primary-button"
              onClick={() =>
                downloadAllQrCodesAsZip(qrCodes, students, selectedExamId)
              }
            >
              Download All as ZIP
            </button>
          </div>

          <p>
            Total QR codes generated: <strong>{qrCodes.length}</strong>
          </p>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "20px",
              marginTop: "20px",
            }}
          >
            {qrCodes.map((qr, index) => {
              const student = students.find(
                (item) =>
                  Number(getRecordId(item)) === Number(qr.student_id)
              );

              return (
                <div
                  key={qr.qr_id ?? qr.student_id ?? index}
                  style={{
                    border: "1px solid var(--rule)",
                    borderRadius: "10px",
                    padding: "18px",
                    textAlign: "center",
                    background: "var(--sheet)",
                  }}
                >
                  <h3>
                    {getStudentName(student) ?? `Student ${qr.student_id}`}
                  </h3>
                  <p>
                    <strong>Student ID:</strong> {qr.student_id}
                  </p>
                  <p>
                    <strong>Exam ID:</strong> {selectedExamId}
                  </p>

                  {qr.image_base64 ? (
                    <img
                      src={`data:image/png;base64,${qr.image_base64}`}
                      alt={`QR code for student ${qr.student_id}`}
                      style={{
                        width: "180px",
                        height: "180px",
                        maxWidth: "100%",
                        objectFit: "contain",
                        marginTop: "10px",
                      }}
                    />
                  ) : (
                    <p>QR image is unavailable.</p>
                  )}

                  <p
                    style={{
                      fontSize: "12px",
                      color: "var(--muted)",
                      marginTop: "10px",
                    }}
                  >
                    Unique student examination QR code
                  </p>

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "center",
                      flexWrap: "wrap",
                      gap: "8px",
                      marginTop: "12px",
                    }}
                  >
                    <button
                      type="button"
                      className="primary-button"
                      onClick={() =>
                        printQrCodes([qr], students, selectedExamId)
                      }
                    >
                      Print QR Code
                    </button>

                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => downloadQrCode(qr, students)}
                    >
                      Download PNG
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
