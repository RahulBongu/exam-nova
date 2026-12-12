import { useEffect, useState } from "react";
import JSZip from "jszip";
import { DownloadSimple, FileZip, Printer, QrCode } from "@phosphor-icons/react";
import { generateQrCodes, getQrStatus } from "../../api";
import {
  Alert,
  Badge,
  DataTable,
  EmptyState,
  SkeletonRows,
} from "../../components/ui/UiKit";
import { getExamId, getExamName, getList } from "../../utils/format";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => {
    const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return map[char] || char;
  });
}

function downloadSinglePng(qr) {
  if (!qr?.image_base64) return;
  const link = document.createElement("a");
  link.href = `data:image/png;base64,${qr.image_base64}`;
  link.download = `ExamNova_${qr.register_number || qr.student_id}_QR.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

async function downloadAllZip(qrCodes, examId, onToast) {
  const valid = qrCodes.filter((q) => Boolean(q?.image_base64));
  if (valid.length === 0) return;

  const zip = new JSZip();
  valid.forEach((qr) => {
    const label = String(qr.register_number || qr.student_id).replace(/[^a-zA-Z0-9_-]/g, "_");
    zip.file(`${label}_QR.png`, qr.image_base64, { base64: true });
  });

  const blob = await zip.generateAsync({ type: "blob" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `ExamNova_Exam_${examId}_QR_Passes.zip`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  onToast?.(`Downloaded ${valid.length} QR pass(es) as ZIP.`, "success");
}

function printQrSheet(qrCodes, examName) {
  if (!qrCodes.length) return;
  const win = window.open("", "_blank");
  if (!win) return;

  const cards = qrCodes
    .map(
      (qr) => `
      <div class="card">
        <h3>${escapeHtml(qr.full_name || `Student ${qr.student_id}`)}</h3>
        <p>${escapeHtml(qr.register_number || `ID: ${qr.student_id}`)}</p>
        <img src="data:image/png;base64,${escapeHtml(qr.image_base64)}" alt="QR" />
      </div>`
    )
    .join("");

  win.document.write(`<!doctype html><html><head><title>QR Passes</title>
  <style>
    body{font-family:system-ui,sans-serif;padding:24px;color:#0f172a}
    .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
    .card{border:1px solid #cbd5e1;border-radius:8px;padding:14px;text-align:center;page-break-inside:avoid}
    .card img{width:150px;height:150px}
    h3{margin:0 0 4px;font-size:15px} p{margin:0 0 8px;color:#475569;font-size:12px}
  </style></head><body>
  <h2>ExamNova — ${escapeHtml(examName)}</h2>
  <div class="grid">${cards}</div>
  <script>window.onload=()=>window.print()</script>
  </body></html>`);
  win.document.close();
}

export default function QrCodesPage({ exams, onToast }) {
  const [selectedExamId, setSelectedExamId] = useState("");
  const activeExamId =
    selectedExamId || (exams[0] ? String(getExamId(exams[0])) : "");

  const [statusList, setStatusList] = useState([]);
  const [loadedExamId, setLoadedExamId] = useState("");
  const [qrState, setQrState] = useState({ examId: "", codes: [] });
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");

  const loadingStatus = Boolean(activeExamId) && loadedExamId !== activeExamId;
  const qrCodes = qrState.examId === activeExamId ? qrState.codes : [];

  useEffect(() => {
    if (!activeExamId) return;
    let cancelled = false;
    getQrStatus(Number(activeExamId))
      .then((res) => {
        if (!cancelled) {
          setStatusList(getList(res, ["credentials"]));
          setError("");
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Unable to load QR status.");
      })
      .finally(() => {
        if (!cancelled) setLoadedExamId(activeExamId);
      });
    return () => {
      cancelled = true;
    };
  }, [activeExamId]);

  async function handleGenerate() {
    if (!activeExamId) return;
    setGenerating(true);
    setError("");
    try {
      const res = await generateQrCodes(Number(activeExamId));
      const generated = getList(res, ["qr_codes", "data"]);
      setQrState({ examId: activeExamId, codes: generated });
      onToast?.(`Generated ${generated.length} QR pass(es).`, "success");
      const statusRes = await getQrStatus(Number(activeExamId));
      setStatusList(getList(statusRes, ["credentials"]));
    } catch (err) {
      setError(err.message || "Unable to generate QR passes.");
    } finally {
      setGenerating(false);
    }
  }

  const selectedExam = exams.find(
    (e) => Number(getExamId(e)) === Number(activeExamId)
  );

  return (
    <section>
      <div className="page-title-row">
        <div>
          <h1>QR Entry Passes</h1>
          <p>Issue cryptographic QR check-in passes for registered candidates.</p>
        </div>
        <div className="page-actions">
          {qrCodes.length > 0 && (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => printQrSheet(qrCodes, getExamName(selectedExam))}
              >
                <Printer size={16} /> Print Sheet
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => downloadAllZip(qrCodes, activeExamId, onToast)}
              >
                <FileZip size={16} /> Download ZIP
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={!activeExamId || generating}
            onClick={handleGenerate}
          >
            <QrCode size={16} weight="bold" />
            {generating ? "Generating..." : "Generate / Rotate Passes"}
          </button>
        </div>
      </div>

      <div className="surface-card">
        <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "end" }}>
          <div className="form-field" style={{ minWidth: "260px", flex: "1 1 280px", maxWidth: "420px" }}>
            <label htmlFor="qr-exam-select">Examination</label>
            <select
              id="qr-exam-select"
              className="select"
              value={activeExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
            >
              {exams.map((ex) => (
                <option key={getExamId(ex)} value={getExamId(ex)}>
                  {getExamName(ex)} ({ex.mode})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ marginTop: "14px" }}>
          <Alert tone="warning">
            Generating passes rotates each student&apos;s cryptographic token. Previously printed passes for this exam will stop working.
          </Alert>
        </div>

        {error && <Alert tone="danger">{error}</Alert>}
      </div>

      {qrCodes.length > 0 && (
        <div className="surface-card">
          <div className="surface-header">
            <div>
              <h2>Generated QR Passes ({qrCodes.length})</h2>
              <p>Download or print passes immediately after generation.</p>
            </div>
          </div>

          <div className="qr-grid">
            {qrCodes.map((qr) => (
              <div className="qr-card" key={qr.qr_id ?? qr.student_id}>
                <strong style={{ fontSize: "14px" }}>{qr.full_name}</strong>
                <span className="mono" style={{ fontSize: "12px", color: "var(--ink-muted)" }}>
                  {qr.register_number || `ID #${qr.student_id}`}
                </span>
                <img
                  src={`data:image/png;base64,${qr.image_base64}`}
                  alt={`QR pass for ${qr.full_name}`}
                />
                <div style={{ display: "flex", gap: "8px", marginTop: "4px" }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => downloadSinglePng(qr)}
                  >
                    <DownloadSimple size={14} /> PNG
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => printQrSheet([qr], getExamName(selectedExam))}
                  >
                    <Printer size={14} /> Print
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="surface-card">
        <div className="surface-header">
          <div>
            <h2>Credential Issuance Status</h2>
            <p>Shows which registered students currently hold active QR credentials.</p>
          </div>
        </div>

        {loadingStatus ? (
          <SkeletonRows count={4} />
        ) : statusList.length === 0 ? (
          <EmptyState
            icon={<QrCode size={22} />}
            title="No registered students"
            description="Enroll students in this examination before issuing QR passes."
          />
        ) : (
          <DataTable
            rows={statusList}
            rowKey={(row) => row.student_id}
            searchPlaceholder="Search student or register number..."
            searchKeys={["full_name", "register_number"]}
            columns={[
              {
                key: "register_number",
                label: "Register No.",
                render: (row) => <span className="mono">{row.register_number}</span>,
              },
              { key: "full_name", label: "Candidate Name" },
              {
                key: "issued",
                label: "Credential Status",
                render: (row) => (
                  <Badge tone={row.issued && row.is_active ? "success" : "warning"}>
                    {row.issued && row.is_active ? "Active Pass Issued" : "Not Issued"}
                  </Badge>
                ),
              },
            ]}
          />
        )}
      </div>
    </section>
  );
}
