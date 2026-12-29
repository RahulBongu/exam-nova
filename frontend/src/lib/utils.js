export const EMPTY_DATA = {
  students: [],
  exams: [],
  rooms: [],
  registrations: [],
  assignments: [],
  attendance: [],
};

// ------------------------------------------
// HELPER FUNCTIONS
// ------------------------------------------

export function getList(data, keys = []) {
  if (Array.isArray(data)) return data;

  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key];
  }

  return [];
}

export function formatTime(value) {
  if (value === null || value === undefined || value === "") return "—";

  if (typeof value === "string" && value.includes(":")) {
    return value.slice(0, 5);
  }

  const seconds = Number(value);
  if (!Number.isFinite(seconds)) return String(value);

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function formatDate(value) {
  if (!value) return "—";

  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);

  if (Number.isNaN(date.getTime())) return String(value);

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function getStudentName(student) {
  return (
    student?.student_name ??
    student?.name ??
    student?.full_name ??
    student?.username ??
    null
  );
}

export function getRoomName(room) {
  return (
    room?.room_name ??
    room?.name ??
    room?.room ??
    `Room ${room?.room_id ?? room?.id ?? ""}`
  );
}

export function getExamName(exam) {
  return (
    exam?.exam_name ??
    exam?.name ??
    exam?.title ??
    `Exam ${exam?.exam_id ?? exam?.id ?? ""}`
  );
}

export function getRecordId(record) {
  return record?.student_id ?? record?.room_id ?? record?.registration_id ?? record?.id;
}

export function getRoomId(room) {
  return room?.room_id ?? room?.id;
}

export function getExamId(exam) {
  return exam?.exam_id ?? exam?.id;
}

export function getExamMode(exam) {
  return String(exam?.mode ?? exam?.exam_mode ?? "").trim().toUpperCase();
}

// ------------------------------------------
// QR CODE DOWNLOAD AND PRINT HELPERS
// ------------------------------------------

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

export function downloadQrCode(qr, students) {
  if (!qr?.image_base64) {
    throw new Error("QR code image is unavailable.");
  }

  const student = students.find(
    (item) => Number(getRecordId(item)) === Number(qr.student_id)
  );

  const studentName = getStudentName(student) || `Student_${qr.student_id}`;
  const safeName = String(studentName).replace(/[^a-z0-9_-]/gi, "_");

  const link = document.createElement("a");
  link.href = `data:image/png;base64,${qr.image_base64}`;
  link.download = `ExamNova_${safeName}_QR.png`;

  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function downloadAllQrCodesAsZip(qrCodes, students, examId) {
  const availableQrCodes = (qrCodes ?? []).filter((qr) => qr?.image_base64);

  if (availableQrCodes.length === 0) {
    throw new Error("There are no QR code images available to download.");
  }

  try {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();

    availableQrCodes.forEach((qr) => {
      const student = students.find(
        (item) => Number(getRecordId(item)) === Number(qr.student_id)
      );

      const studentName = getStudentName(student) || `Student_${qr.student_id}`;
      const safeName = String(studentName).replace(/[^a-z0-9_-]/gi, "_");

      const base64 = String(qr.image_base64)
        .replace(/^data:image\/png;base64,/, "")
        .replace(/\s/g, "");

      const imageBytes = Uint8Array.from(atob(base64), (character) =>
        character.charCodeAt(0)
      );

      zip.file(
        `ExamNova_${safeName}_ID_${qr.student_id}_Exam_${examId}.png`,
        imageBytes
      );
    });

    const zipBlob = await zip.generateAsync({ type: "blob" });
    const downloadUrl = URL.createObjectURL(zipBlob);

    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = `ExamNova_Exam_${examId}_Student_QR_Codes.zip`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(downloadUrl);
  } catch (error) {
    console.error("Unable to create QR code ZIP file:", error);
    throw new Error("Could not create the ZIP file. Please try again.", {
      cause: error,
    });
  }
}

export function printQrCodes(qrCodes, students, examId) {
  if (!qrCodes?.length) {
    throw new Error("There are no QR codes to print.");
  }

  const printWindow = window.open("", "_blank");

  if (!printWindow) {
    throw new Error("Please allow pop-ups in your browser to print QR codes.");
  }

  const cards = qrCodes.map((qr) => {
    const student = students.find(
      (item) => Number(getRecordId(item)) === Number(qr.student_id)
    );

    const studentName = escapeHtml(
      getStudentName(student) || `Student ${qr.student_id}`
    );

    const image = qr.image_base64
      ? `<img src="data:image/png;base64,${qr.image_base64}" alt="QR code for ${studentName}" />`
      : "<p>QR image unavailable</p>";

    return `
      <article class="qr-card">
        <h2>${studentName}</h2>
        <p>Student ID: ${escapeHtml(qr.student_id)}</p>
        <p>Exam ID: ${escapeHtml(examId)}</p>
        ${image}
      </article>
    `;
  }).join("");

  printWindow.document.open();
  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>ExamNova Student QR Codes</title>
        <style>
          body { font-family: "Archivo", sans-serif; padding: 20px; color: #16221e; }
          h1 { text-align: center; letter-spacing: -0.025em; }
          .qr-container { display: grid; grid-template-columns: repeat(2, 1fr); gap: 18px; }
          .qr-card { text-align: center; border: 1px solid #dce1da; border-radius: 8px; padding: 14px; break-inside: avoid; }
          .qr-card img { width: 170px; height: 170px; object-fit: contain; }
          @page { margin: 10mm; }
          @media print {
            body { padding: 0; }
            .qr-container { grid-template-columns: repeat(2, 1fr); }
          }
          @media (max-width: 440px) {
            .qr-container { grid-template-columns: 1fr; }
          }
        </style>
      </head>
      <body>
        <h1>ExamNova · Student QR Codes</h1>
        <div class="qr-container">${cards}</div>
      </body>
    </html>
  `);
  printWindow.document.close();
  setTimeout(() => {
    printWindow.focus();
    printWindow.print();
  }, 150);
}

// ------------------------------------------
// STAT CARD
// ------------------------------------------
