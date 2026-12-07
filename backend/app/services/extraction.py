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


def _read_pdf(data: bytes) -> tuple[str, int, list[list[str]]]:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    pages = [page.extract_text() or "" for page in reader.pages]
    return "\n\n".join(pages), len(reader.pages), []


def _cell_text(cell) -> str:
    return re.sub(r"\s+", " ", cell.text).strip()


def _read_docx(data: bytes) -> tuple[str, None, list[list[str]]]:
    from docx import Document
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    document = Document(io.BytesIO(data))
    parts: list[str] = []
    rows: list[list[str]] = []
    # Walk the body in order so table text stays next to the headings around it.
    for child in document.element.body.iterchildren():
        tag = child.tag.rsplit("}", 1)[-1]
        if tag == "p":
            parts.append(Paragraph(child, document).text)
        elif tag == "tbl":
            table = Table(child, document)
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
    return "\n".join(parts), None, rows[:500]


def extract_document(filename: str, data: bytes) -> Extraction:
    lower = filename.lower()
    if lower.endswith(".pdf"):
        file_format, reader = "pdf", _read_pdf
    elif lower.endswith(".docx"):
        file_format, reader = "docx", _read_docx
    else:
        raise ExtractionError("unsupported", "รองรับเฉพาะไฟล์ .pdf และ .docx")

    try:
        raw, page_count, rows = reader(data)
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
    )
