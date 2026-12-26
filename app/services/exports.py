"""Real CSV, Excel (openpyxl), and PDF (ReportLab) export generators."""

from __future__ import annotations

import io
from datetime import datetime, timezone

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.services.csv_utils import make_csv_bytes, sanitize_csv_cell


def make_excel_bytes(title: str, headers: list[str], rows: list[list[object]]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = title[:31] or "Report"
    ws.append([sanitize_csv_cell(h) for h in headers])
    header_fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF")
    for cell in ws[1]:
        cell.fill = header_fill
        cell.font = header_font
    for row in rows:
        ws.append([sanitize_csv_cell(v) for v in row])
    for col_cells in ws.columns:
        max_len = max((len(str(c.value or "")) for c in col_cells), default=10)
        ws.column_dimensions[col_cells[0].column_letter].width = min(48, max(12, max_len + 3))
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def make_table_pdf_bytes(title: str, subtitle: str, headers: list[str], rows: list[list[object]], *, landscape_mode: bool = True) -> bytes:
    buf = io.BytesIO()
    pagesize = landscape(A4) if landscape_mode else A4
    doc = SimpleDocTemplate(
        buf, pagesize=pagesize, leftMargin=12 * mm, rightMargin=12 * mm, topMargin=14 * mm, bottomMargin=14 * mm
    )
    styles = getSampleStyleSheet()
    story = [
        Paragraph(title, styles["Heading2"]),
        Paragraph(
            f"{subtitle}  |  Generated: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}",
            styles["Normal"],
        ),
        Spacer(1, 10),
    ]
    data = [[str(h) for h in headers]]
    for r in rows:
        data.append([str(c if c is not None else "")[:80] for c in r])
    if len(data) == 1:
        data.append(["No records found."] + [""] * (len(headers) - 1))

    table = Table(data, repeatRows=1)
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), HexColor("#0F172A")),
                ("TEXTCOLOR", (0, 0), (-1, 0), HexColor("#FFFFFF")),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                ("GRID", (0, 0), (-1, -1), 0.35, HexColor("#CBD5E1")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [HexColor("#FFFFFF"), HexColor("#F8FAFC")]),
                ("PADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(table)
    doc.build(story)
    return buf.getvalue()


def export_payload(fmt: str, filename_stem: str, title: str, subtitle: str, headers: list[str], rows: list[list[object]]) -> tuple[bytes, str, str]:
    f = (fmt or "csv").lower()
    if f == "xlsx":
        return (
            make_excel_bytes(title, headers, rows),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            f"{filename_stem}.xlsx",
        )
    if f == "pdf":
        return (
            make_table_pdf_bytes(title, subtitle, headers, rows),
            "application/pdf",
            f"{filename_stem}.pdf",
        )
    return make_csv_bytes(headers, rows), "text/csv; charset=utf-8", f"{filename_stem}.csv"
