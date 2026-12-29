import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getQrCodes } from "../../api";
import { queryKeys } from "../../lib/queryClient";
import {
  formatDate,
  getList,
  getStudentName,
  getExamName,
  getRecordId,
  getExamId,
  downloadQrCode,
  downloadAllQrCodesAsZip,
  printQrCodes,
} from "../../lib/utils";
import { ConfirmDialog, EmptyState, InlineAlert, StatusBadge } from "../../components/common";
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
  const queryClient = useQueryClient();
  const [exportError, setExportError] = useState("");
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);

  const selectedExam = exams.find(
    (exam) => Number(getExamId(exam)) === Number(selectedExamId)
  );

  const existingQuery = useQuery({
    queryKey: queryKeys.qrCodes(selectedExamId),
    queryFn: () => getQrCodes(Number(selectedExamId)),
    enabled: Boolean(selectedExamId),
  });
  const existingCodes = getList(existingQuery.data, ["qr_codes", "data"]);
  const loadingExisting = existingQuery.isLoading;

  function runExport(action) {
    setExportError("");
    try {
      const maybePromise = action();
      if (maybePromise && typeof maybePromise.catch === "function") {
        maybePromise.catch((error) => {
          setExportError(error.message || "Unable to complete this QR export.");
        });
      }
    } catch (error) {
      setExportError(error.message || "Unable to complete this QR export.");
    }
  }

  function handleGenerateClick() {
    if (!selectedExamId || generatingQr) return;
    if (existingCodes.length > 0) {
      setConfirmRotateOpen(true);
      return;
    }
    onGenerate();
  }

  const activeExistingCount = existingCodes.filter((c) => Boolean(c.is_active)).length;

  return (
    <section>
      <div className="ledger-sheet">
        <div className="sheet-header">
          <h3>Generate QR hall cards</h3>
          <span className="sheet-meta">Tokenized · no PII in payload</span>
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
              <strong>{getExamName(selectedExam)}</strong> —{" "}
              {formatDate(selectedExam.exam_date ?? selectedExam.date)}
              {!loadingExisting && existingCodes.length > 0 && (
                <>
                  {" "}
                  <StatusBadge tone="info" icon="qr">
                    {activeExistingCount} active issued
                  </StatusBadge>
                </>
              )}
            </p>
          )}

          <div className="button-row">
            <button
              type="button"
              className="primary-button"
              onClick={handleGenerateClick}
              disabled={!selectedExamId || generatingQr || exams.length === 0}
            >
              <Icon name="qr" size={16} />
              {generatingQr
                ? "Generating QR codes..."
                : existingCodes.length > 0
                  ? "Regenerate QR codes"
                  : "Generate QR codes"}
            </button>
          </div>

          {qrMessage && <InlineAlert tone="success">{qrMessage}</InlineAlert>}
          {qrError && <InlineAlert tone="error">{qrError}</InlineAlert>}
          {exportError && <InlineAlert tone="error">{exportError}</InlineAlert>}

          <InlineAlert tone="warning">
            Each QR card encodes a random single-purpose verification token (hashed on the
            server). Regenerating QR codes for an examination rotates its tokens, so
            previously printed cards for that examination will stop working.
          </InlineAlert>
        </div>
      </div>

      {qrCodes.length > 0 ? (
        <div className="ledger-sheet">
          <div className="sheet-header">
            <h3>Generated QR codes</h3>
            <span className="sheet-meta">{qrCodes.length} cards ready</span>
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

            <div className="qr-grid" style={{ marginTop: 14 }}>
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
                      {qr.full_name || getStudentName(student) || `Student ${qr.student_id}`}
                    </h4>
                    <p className="cell-subline">
                      {qr.register_number || student?.register_number || `Student #${qr.student_id}`}
                    </p>
                    {qr.image_base64 ? (
                      <img
                        src={`data:image/png;base64,${qr.image_base64}`}
                        alt={`QR code for ${qr.full_name || getStudentName(student) || `student ${qr.student_id}`}`}
                      />
                    ) : (
                      <EmptyState
                        icon="qr"
                        title="Image unavailable"
                        message="Regenerate QR codes for this examination."
                      />
                    )}
                    <div className="button-row" style={{ justifyContent: "center" }}>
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
      ) : (
        selectedExamId && !loadingExisting && existingCodes.length > 0 && (
          <div className="ledger-sheet">
            <div className="sheet-header">
              <h3>Issued credentials on file</h3>
              <span className="sheet-meta">
                {existingCodes.length} student{existingCodes.length === 1 ? "" : "s"}
              </span>
            </div>
            <div className="sheet-body">
              <p className="cell-subline" style={{ marginTop: 0 }}>
                Raw QR tokens are never stored after issuance. Regenerate cards only when you
                need fresh printable images and want to replace all previous cards for this exam.
              </p>
              <div className="table-wrap">
                <table className="data-table">
                  <caption className="sr-only">Students with issued QR credentials</caption>
                  <thead>
                    <tr>
                      <th scope="col">Student</th>
                      <th scope="col">Register no.</th>
                      <th scope="col">Credential status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {existingCodes.slice(0, 50).map((item) => (
                      <tr key={item.qr_id}>
                        <td><strong>{item.full_name || `Student ${item.student_id}`}</strong></td>
                        <td>{item.register_number || `#${item.student_id}`}</td>
                        <td>
                          <div className="cell-actions">
                            <StatusBadge tone={item.is_active ? "success" : "warning"}>
                              {item.is_active ? "Active" : "Inactive"}
                            </StatusBadge>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {existingCodes.length > 50 && (
                <p className="cell-subline" style={{ marginBottom: 0 }}>
                  Showing first 50 of {existingCodes.length} issued records.
                </p>
              )}
            </div>
          </div>
        )
      )}

      <ConfirmDialog
        open={confirmRotateOpen}
        title="Rotate existing QR codes?"
        message={`This examination already has ${existingCodes.length} issued QR credential${existingCodes.length === 1 ? "" : "s"}. Regenerating will create new tokens and immediately invalidate every previously printed card for this examination.`}
        confirmLabel="Regenerate and rotate"
        tone="danger"
        busy={generatingQr}
        onCancel={() => setConfirmRotateOpen(false)}
        onConfirm={async () => {
          setConfirmRotateOpen(false);
          await onGenerate();
          queryClient.invalidateQueries({ queryKey: queryKeys.qrCodes(selectedExamId) });
        }}
      />
    </section>
  );
}
