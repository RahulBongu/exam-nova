"""Four-set paper generation (2x2 neighbor invariant), printable ReportLab exam PDFs
with QR + repeated faint trace watermark (never exposing answer keys), and seating chart PDF.
"""

from __future__ import annotations

import io
import json
import secrets
from datetime import datetime, timezone

import qrcode
from reportlab.lib.colors import Color, HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.extensions import db
from app.models.exams import Exam
from app.models.offline import ExamHall, HallSeat, PaperTraceCode, PaperVersion, SeatAssignment
from app.services.exam_engine import (
    generate_deterministic_layout,
    get_or_create_exam_version,
    strip_answer_keys,
)

SET_LABELS = ("A", "B", "C", "D")


def seat_set_index(row_index: int, col_index: int) -> int:
    """Required 2x2 invariant giving different sets to horizontal, vertical, and diagonal neighbors."""
    return 2 * (row_index % 2) + (col_index % 2)


def seat_set_label(row_index: int, col_index: int) -> str:
    return SET_LABELS[seat_set_index(row_index, col_index)]


def ensure_four_paper_versions(exam: Exam, *, created_by_id: int | None = None) -> dict[str, PaperVersion]:
    exam_ver = get_or_create_exam_version(exam, created_by_id=created_by_id, set_label="CANONICAL-V1")
    snap = json.loads(exam_ver.snapshot_json)
    result: dict[str, PaperVersion] = {}
    for idx, label in enumerate(SET_LABELS):
        pv = PaperVersion.query.filter_by(
            exam_id=exam.id, exam_version_id=exam_ver.id, set_label=label
        ).first()
        if pv is None:
            layout = strip_answer_keys(
                generate_deterministic_layout(snap, seed=f"exam:{exam.id}:ver:{exam_ver.id}:set:{label}")
            )
            pv = PaperVersion(
                exam_id=exam.id,
                exam_version_id=exam_ver.id,
                set_label=label,
                set_index=idx,
                layout_json=json.dumps(layout),
            )
            db.session.add(pv)
            db.session.flush()
        result[label] = pv
    return result


def generate_trace_code(exam_id: int, set_label: str) -> str:
    raw = secrets.token_hex(6).upper()
    return f"EG-{exam_id}-{set_label}-{raw[:6]}-{raw[6:]}"


def get_or_create_trace_code(
    seat_assignment: SeatAssignment, paper_version: PaperVersion
) -> PaperTraceCode:
    existing = PaperTraceCode.query.filter_by(
        exam_id=seat_assignment.exam_id,
        hall_id=seat_assignment.hall_id,
        seat_id=seat_assignment.seat_id,
        student_user_id=seat_assignment.student_user_id,
        paper_version_id=paper_version.id,
    ).first()
    if existing:
        return existing
    code = generate_trace_code(seat_assignment.exam_id, paper_version.set_label)
    while PaperTraceCode.query.filter_by(trace_code=code).first() is not None:
        code = generate_trace_code(seat_assignment.exam_id, paper_version.set_label)
    rec = PaperTraceCode(
        trace_code=code,
        exam_id=seat_assignment.exam_id,
        hall_id=seat_assignment.hall_id,
        seat_id=seat_assignment.seat_id,
        student_user_id=seat_assignment.student_user_id,
        paper_version_id=paper_version.id,
        set_label=paper_version.set_label,
    )
    db.session.add(rec)
    db.session.flush()
    return rec


def _make_qr_reader(payload: str) -> ImageReader:
    img = qrcode.make(payload, box_size=4, border=1)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return ImageReader(buf)


def _draw_watermark_and_chrome(canvas, doc, trace_code: str, set_label: str, exam_title: str):
    canvas.saveState()
    width, height = A4
    # Faint repeated diagonal watermark across every page
    canvas.setFillColor(Color(0.18, 0.25, 0.36, alpha=0.065))
    canvas.setFont("Helvetica-Bold", 11)
    for y in range(60, int(height), 130):
        for x in range(-20, int(width) + 80, 210):
            canvas.saveState()
            canvas.translate(x, y)
            canvas.rotate(28)
            canvas.drawString(0, 0, trace_code)
            canvas.restoreState()

    # Header/footer
    canvas.setFillColor(HexColor("#475569"))
    canvas.setFont("Helvetica", 8)
    canvas.drawString(18 * mm, height - 11 * mm, f"Smart ExamGuard  |  {exam_title[:70]}  |  Set {set_label}")
    canvas.drawRightString(width - 18 * mm, height - 11 * mm, f"Trace: {trace_code}")
    canvas.setStrokeColor(HexColor("#CBD5E1"))
    canvas.line(18 * mm, 13 * mm, width - 18 * mm, 13 * mm)
    canvas.drawString(18 * mm, 8.5 * mm, "For authorized examination use only. Handle confidentially.")
    canvas.drawRightString(width - 18 * mm, 8.5 * mm, f"Page {canvas.getPageNumber()}")
    canvas.restoreState()


def render_paper_pdf(
    *,
    exam: Exam,
    hall: ExamHall | None,
    seat: HallSeat | None,
    student_name: str,
    student_roll: str,
    paper_version: PaperVersion,
    trace_code: str,
) -> bytes:
    """Renders a single seat's printable exam PDF WITHOUT any answer key."""
    layout = strip_answer_keys(json.loads(paper_version.layout_json))
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=20 * mm,
        bottomMargin=18 * mm,
        title=f"{exam.title} - Set {paper_version.set_label}",
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "ExamTitle", parent=styles["Heading1"], fontSize=16, textColor=HexColor("#0F172A"), spaceAfter=4
    )
    sub_style = ParagraphStyle(
        "ExamSub", parent=styles["Normal"], fontSize=9.5, textColor=HexColor("#334155"), spaceAfter=8
    )
    q_style = ParagraphStyle(
        "Question", parent=styles["Normal"], fontSize=10.5, textColor=HexColor("#0F172A"), spaceBefore=8, spaceAfter=4, leading=14
    )
    opt_style = ParagraphStyle(
        "Option", parent=styles["Normal"], fontSize=9.5, textColor=HexColor("#1E293B"), leftIndent=14, spaceAfter=2, leading=13
    )

    story = []
    qr_reader = _make_qr_reader(trace_code)
    from reportlab.platypus import Image as RLImage

    qr_buf = io.BytesIO()
    qrcode.make(trace_code, box_size=3, border=1).save(qr_buf, format="PNG")
    qr_buf.seek(0)
    qr_img = RLImage(qr_buf, width=22 * mm, height=22 * mm)

    header_info = [
        [
            Paragraph(f"<b>{exam.title}</b><br/><font size='9' color='#475569'>Code: {exam.code} | Subject: {exam.subject.name if exam.subject else '-'} | Duration: {exam.duration_minutes} mins</font>", title_style),
            qr_img,
        ]
    ]
    ht = Table(header_info, colWidths=[148 * mm, 26 * mm])
    ht.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("ALIGN", (1, 0), (1, 0), "RIGHT")]))
    story.append(ht)
    story.append(Spacer(1, 4))

    meta_rows = [
        ["Paper Set", f"SET {paper_version.set_label}", "Trace Code", trace_code],
        ["Student", f"{student_name} ({student_roll})", "Hall / Seat", f"{hall.code if hall else '-'} / {seat.seat_label if seat else '-'}"],
        ["Total Marks", f"{layout.get('total_marks', exam.max_marks)}", "Pass Marks", f"{exam.pass_marks}"],
    ]
    mt = Table(meta_rows, colWidths=[28 * mm, 64 * mm, 26 * mm, 56 * mm])
    mt.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), HexColor("#F1F5F9")),
                ("BACKGROUND", (2, 0), (2, -1), HexColor("#F1F5F9")),
                ("TEXTCOLOR", (0, 0), (-1, -1), HexColor("#0F172A")),
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.5, HexColor("#CBD5E1")),
                ("PADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(mt)
    story.append(Spacer(1, 8))

    if exam.instructions:
        story.append(Paragraph(f"<b>Instructions:</b> {exam.instructions}", sub_style))
    story.append(Paragraph("Answer all questions according to the mark allocation shown beside each prompt.", sub_style))
    story.append(Spacer(1, 4))

    letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    for q in layout.get("questions", []):
        neg_note = f", -{q['negative_marks']} neg" if q.get("negative_marks", 0) > 0 else ""
        story.append(
            Paragraph(
                f"<b>Q{q['position']}.</b> {q['prompt_text']} <font color='#475569'><i>({q['marks']} mark{'s' if q['marks'] != 1 else ''}{neg_note})</i></font>",
                q_style,
            )
        )
        qtype = q["question_type"]
        if qtype in ("mcq_single", "mcq_multi", "true_false"):
            for i, opt in enumerate(q.get("options", [])):
                ltr = letters[i] if i < len(letters) else str(i + 1)
                story.append(Paragraph(f"({ltr}) {opt['text']}", opt_style))
        else:
            lines = 3 if qtype == "short_answer" else 6
            story.append(Spacer(1, 4))
            for _ in range(lines):
                box = Table([[""]], colWidths=[168 * mm], rowHeights=[7 * mm])
                box.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.4, HexColor("#94A3B8"))]))
                story.append(box)

    def on_page(canvas, document):
        _draw_watermark_and_chrome(canvas, document, trace_code, paper_version.set_label, exam.title)

    doc.build(story, onFirstPage=on_page, onLaterPages=on_page)
    return buf.getvalue()


def render_seating_chart_pdf(exam: Exam, hall: ExamHall, assignments: list[SeatAssignment]) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4, leftMargin=14 * mm, rightMargin=14 * mm, topMargin=16 * mm, bottomMargin=14 * mm
    )
    styles = getSampleStyleSheet()
    story = [
        Paragraph(f"Seating Chart & Attendance Sheet — {exam.title}", styles["Heading2"]),
        Paragraph(
            f"Hall: {hall.name} ({hall.code})  |  Grid: {hall.rows}x{hall.cols}  |  Generated: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}",
            styles["Normal"],
        ),
        Spacer(1, 10),
    ]
    by_coord = {(a.seat.row_index, a.seat.col_index): a for a in assignments}
    grid_data = []
    for r in range(hall.rows):
        row_cells = []
        for c in range(hall.cols):
            set_lbl = seat_set_label(r, c)
            a = by_coord.get((r, c))
            if a:
                roll = a.student.student_profile.roll_number if a.student.student_profile else a.student.username
                row_cells.append(f"R{r+1}C{c+1} [Set {set_lbl}]\n{roll}\n{a.student.full_name[:18]}")
            else:
                row_cells.append(f"R{r+1}C{c+1} [Set {set_lbl}]\n(Empty)")
        grid_data.append(row_cells)

    col_w = 180 * mm / max(1, hall.cols)
    t = Table(grid_data, colWidths=[col_w] * hall.cols)
    t.setStyle(
        TableStyle(
            [
                ("GRID", (0, 0), (-1, -1), 0.6, HexColor("#64748B")),
                ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("BACKGROUND", (0, 0), (-1, -1), HexColor("#F8FAFC")),
                ("PADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(t)
    story.append(Spacer(1, 14))
    story.append(Paragraph("Attendance Roster", styles["Heading3"]))
    roster = [["Seat", "Set", "Roll No.", "Student Name", "Check-in Time", "Signature"]]
    for a in sorted(assignments, key=lambda x: (x.seat.row_index, x.seat.col_index)):
        roll = a.student.student_profile.roll_number if a.student.student_profile else a.student.username
        roster.append([a.seat.seat_label, a.paper_set_label, roll, a.student.full_name, "", ""])
    rt = Table(roster, colWidths=[18 * mm, 14 * mm, 28 * mm, 52 * mm, 34 * mm, 34 * mm])
    rt.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), HexColor("#0F172A")),
                ("TEXTCOLOR", (0, 0), (-1, 0), HexColor("#FFFFFF")),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("GRID", (0, 0), (-1, -1), 0.4, HexColor("#CBD5E1")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [HexColor("#FFFFFF"), HexColor("#F8FAFC")]),
                ("PADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(rt)
    doc.build(story)
    return buf.getvalue()
