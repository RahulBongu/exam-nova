import { useState } from "react";
import {
  formatDate,
  getStudentName,
  getExamName,
  getRecordId,
  getExamId,
  downloadQrCode,
  downloadAllQrCodesAsZip,
  printQrCodes,
} from "../../lib/utils";
import { EmptyState, InlineAlert } from "../../components/common";
import { Icon } from "../../components/icons";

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
  const [exportError, setExportError] = useState("");
  const selectedExam = exams.find(
    (exam) => Number(getExamId(exam)) === Number(selectedExamId)
  );

  function runExport(action) {
    setExportError("");
    try {
      action();
    } catch (error) {
      setExportError(error.message || "Unable to complete this QR export.");
    }
  }

  return (
    <section>
      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Student QR hall cards</h3>
          <span className="sheet-meta">ISSUE &amp; EXPORT</span>
        </div>
        <div className="sheet-body">
          <div className="form-group">
            <label htmlFor="qr-exam-select">Examination</label>
            <select
              id="qr-exam-select"
              className="filter-select"
              value={selectedExamId}
              onChange={(event) => setSelectedExamId(event.target.value)}
              disabled={generatingQr}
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
            <p className="cell-subline">
              <strong>{getExamName(selectedExam)}</strong> ·{" "}
              {formatDate(selectedExam.exam_date ?? selectedExam.date)}
            </p>
          )}

          <div className="button-row">
            <button
              type="button"
              className="primary-button"
              onClick={onGenerate}
              disabled={!selectedExamId || generatingQr || exams.length === 0}
            >
              <Icon name="qr" size={16} />
              {generatingQr ? "Generating QR codes..." : "Generate QR codes"}
            </button>
          </div>

          {qrMessage && <InlineAlert tone="success">{qrMessage}</InlineAlert>}
          {qrError && <InlineAlert tone="error">{qrError}</InlineAlert>}
          {exportError && <InlineAlert tone="error">{exportError}</InlineAlert>}

          <InlineAlert tone="warning">
            Regenerating QR codes for an examination rotates its tokens. Previously
            printed cards for that examination will stop working.
          </InlineAlert>
        </div>
      </div>

      {qrCodes.length > 0 && (
        <div className="ledger-sheet">
          <div className="sheet-header">
            <h3>Generated QR codes</h3>
            <span className="sheet-meta">{qrCodes.length} CARDS</span>
          </div>
          <div className="sheet-body">
            <div className="button-row">
              <button
                type="button"
                className="secondary-button"
                onClick={() =>
                  runExport(() => printQrCodes(qrCodes, students, selectedExamId))
                }
              >
                <Icon name="clipboard" size={15} />
                Print all
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() =>
                  runExport(() =>
                    downloadAllQrCodesAsZip(qrCodes, students, selectedExamId)
                  )
                }
              >
                <Icon name="clipboard" size={15} />
                Download ZIP
              </button>
            </div>

            <div className="qr-card-grid">
              {qrCodes.map((qr, index) => {
                const student = students.find(
                  (item) => Number(getRecordId(item)) === Number(qr.student_id)
                );
                return (
                  <article
                    key={qr.qr_id ?? qr.student_id ?? index}
                    className="qr-card"
                  >
                    <h4>
                      {getStudentName(student) ?? `Student ${qr.student_id}`}
                    </h4>
                    <p className="cell-subline">
                      Student #{qr.student_id} · Exam #{selectedExamId}
                    </p>
                    {qr.image_base64 ? (
                      <img
                        src={`data:image/png;base64,${qr.image_base64}`}
                        alt={`QR code for student ${qr.student_id}`}
                        className="qr-card-image"
                      />
                    ) : (
                      <EmptyState
                        icon="qr"
                        title="Image unavailable"
                        message="Regenerate QR codes for this examination."
                      />
                    )}
                    <div className="button-row qr-card-actions">
                      <button
                        type="button"
                        className="secondary-button small-button"
                        onClick={() =>
                          runExport(() =>
                            printQrCodes([qr], students, selectedExamId)
                          )
                        }
                      >
                        Print
                      </button>
                      <button
                        type="button"
                        className="secondary-button small-button"
                        onClick={() =>
                          runExport(() => downloadQrCode(qr, students))
                        }
                      >
                        PNG
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
