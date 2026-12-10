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


def simple_pdf(lines: list[str], drawing: str = "") -> bytes:
    """A one-page PDF with Latin text (built by hand, no extra library). `drawing` adds raw
    page operators, e.g. a table."""
    text_ops = "BT /F1 12 Tf 50 750 Td 16 TL " + " ".join(
        f"({line.replace('(', '[').replace(')', ']')}) Tj T*" for line in lines
    ) + " ET" + (" " + drawing if drawing else "")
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


def form_grid_docx() -> bytes:
    """A plan on the department form: the introduction in a paragraph, the minute grid
    ("แผนปฏิบัติการ") with shaded cells, and I/A/P in the attached sheets. Made-up content."""
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    document = Document()
    for line in ["แผนการสอน", "เรื่อง การใช้สูตรคำนวณ วิชา คอมพิวเตอร์เบื้องต้น", "เวลาในการสอน 10 นาที",
                 "วัตถุประสงค์เชิงพฤติกรรม", "1. บอกความหมายของสูตรคำนวณได้",
                 "การนำเข้าสู่บทเรียน", "ผู้สอนถามว่าเคยรวมคะแนนด้วยเครื่องคิดเลขไหม เพื่อกระตุ้นความสนใจ",
                 "รูปแบบการสอนที่เลือก 1-2-3-4", "แผนปฏิบัติการ"]:
        document.add_paragraph(line)
    # rows: label, activity, shaded minutes
    rows = [
        ("เวลา (นาที)", "", None), ("วัตถุประสงค์", "", []),
        ("ขั้นสนใจปัญหา (M)", "", [1, 2]),
        ("ขั้นบอกกล่าว (I)", "บรรยาย", [3, 4]), ("ขั้นบอกกล่าว (I)", "สาธิต", [5]),
        ("ขั้นพยายาม(A)", "แบบฝึกหัด", [6, 7, 8]),
        ("ขั้นสำเร็จผล (P)", "", [9, 10]),
        ("ระดับกิจกรรม / ผู้เรียน", "สูง", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
    ]
    table = document.add_table(rows=len(rows), cols=12)
    for (label, activity, shaded), row in zip(rows, table.rows):
        row.cells[0].text, row.cells[1].text = label, activity
        for minute in range(1, 11):
            cell = row.cells[minute + 1]
            if shaded is None:
                cell.text = str(minute)
            elif minute in shaded:
                shd = OxmlElement("w:shd")
                shd.set(qn("w:val"), "clear")
                shd.set(qn("w:fill"), "BFBFBF")
                cell._tc.get_or_add_tcPr().append(shd)
    for line in ["ใบรายการถาม-ตอบ", "1. สูตรคืออะไร แนวคำตอบ คำสั่งที่ขึ้นต้นด้วยเครื่องหมายเท่ากับ",
                 "ใบเนื้อหา หน้าที่", "สูตรคำนวณคือคำสั่งที่ใช้คำนวณค่าในเซลล์ เช่น SUM และ AVERAGE",
                 "ใบงาน", "ให้ผู้เรียนรวมคะแนนของเพื่อนห้าคนด้วยสูตร SUM แล้วหาค่าเฉลี่ย"]:
        document.add_paragraph(line)
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def grid_pdf() -> bytes:
    """A PDF like one exported from Word: the minute grid drawn as ruled cells, the planned
    minutes as grey-filled cells. Latin labels, because the hand-built PDF has no Thai font."""
    rows = [("Time (min)", None), ("(M)", [1, 2]), ("(I)", [3, 4, 5]), ("(A)", [6, 7, 8]),
            ("(P)", [9, 10]), ("Level", list(range(1, 11)))]
    left, label_w, cell_w, row_h, top = 50, 120, 30, 20, 560
    ops: list[str] = []
    for r, (label, shaded) in enumerate(rows):
        y = top - (r + 1) * row_h
        ops.append(f"0 G 0.5 w {left} {y} {label_w} {row_h} re S")
        ops.append(f"BT /F1 9 Tf {left + 4} {y + 6} Td ({label}) Tj ET")
        for minute in range(1, 11):
            x = left + label_w + (minute - 1) * cell_w
            if shaded and minute in shaded:
                ops.append(f"0.75 g {x} {y} {cell_w} {row_h} re f 0 g")
            ops.append(f"0 G 0.5 w {x} {y} {cell_w} {row_h} re S")
            if shaded is None:
                ops.append(f"BT /F1 9 Tf {x + 10} {y + 6} Td ({minute}) Tj ET")
    lines = ["Lesson plan: spreadsheet formulas for first-year vocational students.",
             "Motivation: ask how they add up test scores today, to raise interest.",
             "Teaching plan grid below."]
    return simple_pdf(lines, " ".join(ops))
