"""Build small lesson-plan files in memory for the tests."""

import io

from docx import Document


def miap_docx() -> bytes:
    """A Thai MIAP plan: headings in paragraphs, activities and minutes in a stage table."""
    document = Document()
    document.add_paragraph("ชื่อแผนการสอน: การเขียนโปรแกรมด้วยภาษา Python เบื้องต้น")
    document.add_paragraph("รายวิชา: การเขียนโปรแกรมคอมพิวเตอร์")
    document.add_paragraph("ระดับชั้น: มัธยมศึกษาปีที่ 4")
    document.add_paragraph("ระยะเวลา 50 นาที")
    document.add_paragraph("วัตถุประสงค์")
    document.add_paragraph("1. นักเรียนสามารถอธิบายความหมายของตัวแปรได้ถูกต้อง")
    document.add_paragraph("2. นักเรียนสามารถเขียนโปรแกรมรับค่าและแสดงผลได้")
    table = document.add_table(rows=5, cols=3)
    rows = [
        ("ขั้นการสอน", "กิจกรรม", "เวลา"),
        ("M", "ครูตั้งคำถามกระตุ้นความสนใจ ให้นักเรียนเล่าประสบการณ์เดิมเรื่องเครื่องคิดเลข", "5 นาที"),
        ("I", "ครูอธิบายและสาธิตการประกาศตัวแปร การรับค่าด้วย input และการแสดงผลด้วย print", "15 นาที"),
        ("A", "นักเรียนลงมือฝึกปฏิบัติเขียนโปรแกรมคำนวณพื้นที่สี่เหลี่ยมเป็นชิ้นงานรายบุคคล", "20 นาที"),
        ("P", "ครูตรวจสอบความก้าวหน้าด้วยแบบทดสอบสั้น สรุปบทเรียน และให้ข้อมูลย้อนกลับ", "10 นาที"),
    ]
    for row, values in zip(table.rows, rows):
        for cell, value in zip(row.cells, values):
            cell.text = value
    document.add_paragraph("การวัดและประเมินผล")
    document.add_paragraph("ประเมินชิ้นงานด้วยเกณฑ์รูบริก 4 ระดับ และแบบทดสอบหลังเรียน 5 ข้อ")
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def simple_pdf(lines: list[str]) -> bytes:
    """A one-page PDF with Latin text (built by hand, no extra library)."""
    text_ops = "BT /F1 12 Tf 50 750 Td 16 TL " + " ".join(
        f"({line.replace('(', '[').replace(')', ']')}) Tj T*" for line in lines
    ) + " ET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(text_ops)} >>\nstream\n{text_ops}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(out.tell())
        out.write(f"{number} 0 obj\n{body}\nendobj\n".encode("latin-1"))
    xref = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for offset in offsets:
        out.write(f"{offset:010d} 00000 n \n".encode())
    out.write(f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return out.getvalue()
