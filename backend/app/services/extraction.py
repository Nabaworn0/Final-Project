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
    return "\n\n".join(pages), len(reader.pages), [], ([], None)


def _cell_text(cell) -> str:
    return re.sub(r"\s+", " ", cell.text).strip()


# --- the department form's minute grid ("แผนปฏิบัติการ") ---------------------------------
# Rows are the M-I-A-P stages (I and A split into activities), columns are minutes 1..n, and
# the student shades the cells of the minutes an activity takes.
GRID_STAGE = (
    ("M", re.compile(r"ขั้นสนใจปัญหา|\(M\)")),
    ("I", re.compile(r"ขั้นบอกกล่าว|\(I\)")),
    ("A", re.compile(r"ขั้นพยายาม|\(A\)")),
    ("P", re.compile(r"ขั้นสำเร็จผล|\(P\)")),
)
GRID_ACTIVITY = {
    "บรรยาย": "I", "ถาม-ตอบ": "I", "สาธิต": "I", "ชี้ทาง": "I", "สรุป": "I",
    "แบบลอกเลียน": "A", "แบบฝึกหัด": "A", "แบบแก้ปัญหา": "A",
}
NO_FILL = {"", "auto", "FFFFFF", "FFFFFE"}


def _grid_cells(tr):
    """(text, first grid column, span, shaded, vertical-merge continuation) for each cell."""
    from docx.oxml.ns import qn

    column = 0
    for tc in tr.tc_lst:
        props = tc.tcPr
        span_el = props.find(qn("w:gridSpan")) if props is not None else None
        span = int(span_el.get(qn("w:val"))) if span_el is not None else 1
        shd = props.find(qn("w:shd")) if props is not None else None
        fill = (shd.get(qn("w:fill")) or "").upper() if shd is not None else ""
        vmerge = props.find(qn("w:vMerge")) if props is not None else None
        continued = vmerge is not None and vmerge.get(qn("w:val")) in (None, "continue")
        text = re.sub(r"\s+", " ", "".join(t.text or "" for t in tc.iter(qn("w:t")))).strip()
        yield text, column, span, fill not in NO_FILL, continued
        column += span


def _read_miap_grid(table) -> tuple[list[dict], int | None]:
    rows = table._tbl.tr_lst
    header = next((tr for tr in rows[:3] if re.match(r"เวลา", next(_grid_cells(tr))[0])), None)
    if header is None:
        return [], None
    minute_cols: list[tuple[int, int, int]] = []  # (minute, first column, end column)
    for text, column, span, _, _ in _grid_cells(header):
        # a column per minute ("7"), or one column for a span the student wrote in ("1-3")
        match = re.fullmatch(r"(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?", text)
        if match:
            first = int(match.group(1))
            last = int(match.group(2) or first)
            for minute in range(first, min(last, first + 600) + 1):
                minute_cols.append((minute, column, column + span))
    if len({m for m, _, _ in minute_cols}) < 5:
        return [], None
    minute_cols.sort(key=lambda m: m[1])

    first_minute_col = minute_cols[0][1]
    activities: list[dict] = []
    stage: str | None = None
    for tr in rows[rows.index(header) + 1:]:
        cells = list(_grid_cells(tr))
        label = cells[0][0]
        named = next((code for code, pattern in GRID_STAGE if pattern.search(label)), None)
        activity = next((t for t, col, _, _, _ in cells if t and 0 < col < first_minute_col), "")
        if activity == label:
            activity = ""
        if named:
            code = GRID_ACTIVITY.get(activity, named)
        elif activity in GRID_ACTIVITY:  # an I or A activity row under a merged stage label
            code = GRID_ACTIVITY[activity]
        elif stage:  # first row after the stages (activity level, teaching aids...)
            break
        else:  # rows above the stages, e.g. objectives
            continue
        stage = code
        marked: set[int] = set()
        for _, column, span, shaded, _ in cells:
            if shaded and column >= first_minute_col:
                marked |= {m for m, start, end in minute_cols if start < column + span and column < end}
        activities.append({"stage": code, "activity": activity, "minutes": sorted(marked)})
    if not any(a["minutes"] for a in activities):
        return [], max(m for m, _, _ in minute_cols)
    return activities, max(m for m, _, _ in minute_cols)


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
