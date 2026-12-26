from __future__ import annotations

import csv
import io
from typing import Iterable


def sanitize_csv_cell(value: object) -> str:
    """Neutralizes spreadsheet formula injection (CSV/Excel)."""
    s = "" if value is None else str(value)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


def make_csv_bytes(headers: Iterable[str], rows: Iterable[Iterable[object]]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([sanitize_csv_cell(h) for h in headers])
    for row in rows:
        writer.writerow([sanitize_csv_cell(c) for c in row])
    return buf.getvalue().encode("utf-8-sig")


def parse_csv_upload(raw_bytes: bytes, max_rows: int = 5000) -> tuple[list[str], list[dict[str, str]]]:
    text = raw_bytes.decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ValueError("CSV file is missing a header row.")
    headers = [h.strip() for h in reader.fieldnames if h]
    rows: list[dict[str, str]] = []
    for idx, row in enumerate(reader, start=1):
        if idx > max_rows:
            raise ValueError(f"CSV exceeds maximum supported rows ({max_rows}).")
        cleaned = {k.strip(): (v.strip() if isinstance(v, str) else "") for k, v in row.items() if k}
        if any(cleaned.values()):
            rows.append(cleaned)
    return headers, rows
