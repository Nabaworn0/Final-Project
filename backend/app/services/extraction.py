"""Read text and tables out of lesson-plan files (PDF, DOCX)."""

import io
import re
from dataclasses import dataclass, field

MAX_TEXT_CHARS = 120_000
MIN_TEXT_CHARS = 80


class ExtractionError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code  # "no-text" | "unreadable" | "unsupported"


@dataclass
class Extraction:
    file_format: str
    text: str
    page_count: int | None
    confidence: str
    warnings: list[str] = field(default_factory=list)
    table_rows: list[list[str]] = field(default_factory=list)
    # the department form's "แผนปฏิบัติการ" grid: [{"stage", "activity", "minutes": [...]}]
    stage_grid: list[dict] = field(default_factory=list)
    grid_minutes: int | None = None  # how many minute columns the grid has


def _normalize(value: str) -> str:
    value = value.replace("\r\n", "\n").replace("\r", "\n")
    value = re.sub(r"[\t ]+", " ", value)
    value = re.sub(r" {2,}", " ", value)
    value = re.sub(r"\n{3,}", "\n\n", value)
    return value.strip()


def _confidence(text: str) -> str:
    if len(text) >= 800:
        return "high"
    if len(text) >= 250:
        return "medium"
    return "low"


def _read_pdf(data: bytes) -> tuple[str, int, list[list[str]], tuple]:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    pages = [page.extract_text() or "" for page in reader.pages]
    return "\n\n".join(pages), len(reader.pages), [], _pdf_grid(data)


def _cell_text(cell) -> str:
    return re.sub(r"\s+", " ", cell.text).strip()


# --- the department form's minute grid ("แผนปฏิบัติการ") ---------------------------------
# Rows are the M-I-A-P stages (I and A split into activities), columns are minutes 1..n, and
# the student shades the cells of the minutes an activity takes.
THAI_MARKS = re.compile(r"[ัิ-ฺ็-๎\s]")


def _bare(value: str) -> str:
    """Text without Thai vowel/tone marks and spaces: PDF text can move or drop those marks."""
    return THAI_MARKS.sub("", value)


def _clean(value: str) -> str:
    return re.sub(r"[()]", "", _bare(value))


GRID_STAGE = (
    ("M", ("ขั้นสนใจปัญหา", "(M)")),
    ("I", ("ขั้นบอกกล่าว", "(I)")),
    ("A", ("ขั้นพยายาม", "(A)")),
    ("P", ("ขั้นสำเร็จผล", "(P)")),
)
GRID_ACTIVITY = {
    "บรรยาย": "I", "ถาม-ตอบ": "I", "สาธิต": "I", "ชี้ทาง": "I", "สรุป": "I",
    "แบบลอกเลียน": "A", "แบบฝึกหัด": "A", "แบบแก้ปัญหา": "A",
}
BARE_STAGE = [(code, [_bare(k) for k in keys]) for code, keys in GRID_STAGE]
BARE_ACTIVITY = {_bare(k): (k, code) for k, code in GRID_ACTIVITY.items()}
NO_FILL = {"", "AUTO", "FFFFFF", "FFFFFE"}

# A grid row is a list of cells: (text, start, end, shaded). start/end are grid columns for
# DOCX and x positions for PDF; a cell belongs to the minutes whose header cell it overlaps.
GridRow = list[tuple[str, float, float, bool]]


def _grid_from_rows(rows: list[GridRow]) -> tuple[list[dict], int | None]:
    header_at = next((i for i, row in enumerate(rows[:3]) if row and _bare(row[0][0]).lower().startswith(("เวลา", "time"))), None)
    if header_at is None:
        return [], None
    minute_cols: list[tuple[int, float, float]] = []  # (minute, start, end)
    for text, start, end, _ in rows[header_at]:
        # a column per minute ("7"), or one column for a span the student wrote in ("1-3")
        match = re.fullmatch(r"(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?", text.strip())
        if match:
            first = int(match.group(1))
            last = int(match.group(2) or first)
            for minute in range(first, min(last, first + 600) + 1):
                minute_cols.append((minute, start, end))
    if len({m for m, _, _ in minute_cols}) < 5:
        return [], None
    minute_cols.sort(key=lambda m: m[1])
    first_minute = minute_cols[0][1]
    last_minute = max(m for m, _, _ in minute_cols)

    activities: list[dict] = []
    stage: str | None = None
    for row in rows[header_at + 1:]:
        if not row:
            continue
        label = _bare(row[0][0])
        # PDF text can be cut short at the cell edge ("ขั้นสำเร็จผ"): the first letters are enough
        named = next((code for code, keys in BARE_STAGE
                      if any((k[:5] if k[0] != "(" else k) in label for k in keys)), None)
        # under a merged stage label a PDF row starts at the activity cell, so look at every
        # cell left of the minutes; stray brackets come from the rotated stage labels
        found = next((BARE_ACTIVITY[_clean(t)] for t, start, _, _ in row
                      if start < first_minute and _clean(t) in BARE_ACTIVITY), None)
        activity = found[0] if found else ""
        if named:
            code = found[1] if found else named
        elif found:  # an I or A activity row under a merged stage label
            code = found[1]
        elif stage:  # first row after the stages (activity level, teaching aids...)
            break
        else:  # rows above the stages, e.g. objectives
            continue
        stage = code
        marked: set[int] = set()
        for _, start, end, shaded in row:
            if shaded and start >= first_minute - 0.5:
                marked |= {m for m, a, b in minute_cols if a < end and start < b}
        activities.append({"stage": code, "activity": activity, "minutes": sorted(marked)})
    if not any(a["minutes"] for a in activities):
        return [], last_minute
    return activities, last_minute


def _docx_grid_row(tr) -> GridRow:
    from docx.oxml.ns import qn

    cells: GridRow = []
    column = 0
    for tc in tr.tc_lst:
        props = tc.tcPr
        span_el = props.find(qn("w:gridSpan")) if props is not None else None
        span = int(span_el.get(qn("w:val"))) if span_el is not None else 1
        shd = props.find(qn("w:shd")) if props is not None else None
        fill = (shd.get(qn("w:fill")) or "").upper() if shd is not None else ""
        text = re.sub(r"\s+", " ", "".join(t.text or "" for t in tc.iter(qn("w:t")))).strip()
        cells.append((text, column, column + span, fill not in NO_FILL))
        column += span
    return cells


def _read_miap_grid(table) -> tuple[list[dict], int | None]:
    return _grid_from_rows([_docx_grid_row(tr) for tr in table._tbl.tr_lst])


def _is_white(color) -> bool:
    if color is None:
        return True
    values = list(color) if isinstance(color, (list, tuple)) else [color]
    if not all(isinstance(v, (int, float)) for v in values):
        return False  # a pattern or named colour: treat as a fill
    if len(values) == 4:  # CMYK: white is no ink
        return all(v <= 0.03 for v in values)
    return all(v >= 0.97 for v in values)


def _pdf_grid(data: bytes) -> tuple[list[dict], int | None]:
    """The minute grid in a PDF exported from Word: table cells from the ruling lines, shading
    from the filled rectangles behind them. Scanned PDFs have neither."""
    try:
        import pdfplumber
    except ImportError:  # optional: without it a PDF gives the total time only
        return [], None
    try:
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            for page in pdf.pages:
                fills = [(r["x0"], r["top"], r["x1"], r["bottom"]) for r in page.rects
                         if r.get("fill") and not _is_white(r.get("non_stroking_color"))]
                for table in page.find_tables():
                    rows: list[GridRow] = []
                    for row in table.rows:
                        cells: GridRow = []
                        for bbox in row.cells:
                            if bbox is None:  # covered by a merged cell
                                continue
                            x0, top, x1, bottom = bbox
                            text = re.sub(r"\s+", " ", page.crop(bbox).extract_text() or "").strip()
                            area = max((x1 - x0) * (bottom - top), 1e-6)
                            covered = sum(
                                max(0, min(x1, f[2]) - max(x0, f[0])) * max(0, min(bottom, f[3]) - max(top, f[1]))
                                for f in fills
                            )
                            cells.append((text, x0, x1, covered / area >= 0.5))
                        rows.append(cells)
                    grid = _grid_from_rows(rows)
                    if grid[0]:
                        return grid
    except Exception:  # a layout pdfplumber cannot read: fall back to the total time
        return [], None
    return [], None


def _read_docx(data: bytes) -> tuple[str, None, list[list[str]], tuple]:
    from docx import Document
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    document = Document(io.BytesIO(data))
    parts: list[str] = []
    rows: list[list[str]] = []
    grid: tuple[list[dict], int | None] = ([], None)
    # Walk the body in order so table text stays next to the headings around it.
    for child in document.element.body.iterchildren():
        tag = child.tag.rsplit("}", 1)[-1]
        if tag == "p":
            parts.append(Paragraph(child, document).text)
        elif tag == "tbl":
            table = Table(child, document)
            if not grid[0]:
                grid = _read_miap_grid(table)
            for row in table.rows:
                cells: list[str] = []
                for cell in row.cells:
                    text = _cell_text(cell)
                    # merged cells repeat the same object; keep one copy
                    if not cells or cells[-1] != text:
                        cells.append(text)
                if any(cells):
                    rows.append(cells)
                    parts.append(" | ".join(cells))
            rows.append([])  # blank row marks the end of a table
            parts.append("")
    return "\n".join(parts), None, rows[:500], grid


def extract_document(filename: str, data: bytes) -> Extraction:
    lower = filename.lower()
    if lower.endswith(".pdf"):
        file_format, reader = "pdf", _read_pdf
    elif lower.endswith(".docx"):
        file_format, reader = "docx", _read_docx
    else:
        raise ExtractionError("unsupported", "รองรับเฉพาะไฟล์ .pdf และ .docx")

    try:
        raw, page_count, rows, grid = reader(data)
    except Exception as error:  # broken or encrypted files
        raise ExtractionError("unreadable", "อ่านไฟล์ไม่ได้ ไฟล์อาจเสียหายหรือมีรหัสผ่าน") from error

    text = _normalize(raw)
    warnings: list[str] = []
    if len(text) < MIN_TEXT_CHARS:
        raise ExtractionError("no-text", "ไม่พบข้อความในไฟล์ ถ้าเป็น PDF ที่สแกนจากกระดาษ ให้ส่งไฟล์ DOCX แทน")
    if len(text) > MAX_TEXT_CHARS:
        text = text[:MAX_TEXT_CHARS]
        warnings.append("ข้อความยาวเกินขีดจำกัด ระบบเก็บเฉพาะ 120,000 อักขระแรก")

    return Extraction(
        file_format=file_format,
        text=text,
        page_count=page_count,
        confidence=_confidence(text),
        warnings=warnings,
        table_rows=rows,
        stage_grid=grid[0],
        grid_minutes=grid[1],
    )
