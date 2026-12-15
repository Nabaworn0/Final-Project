"""Turn extracted lesson-plan text into StructuredPlan JSON (objectives + M-I-A-P stages).

Rule-based first pass, ported from the prototype (lib/analysis/document-miapping.ts).
An LLM pass for plans whose headings it cannot find comes in a later milestone.
"""

import re

from ..schemas import MiapStage, StructuredPlan

SECTIONS = ("objectives", "motivation", "information", "application", "progress", "assessment")
STAGES = (
    ("motivation", "M", "Motivation"),
    ("information", "I", "Information"),
    ("application", "A", "Application"),
    ("progress", "P", "Progress"),
)
NUM = r"^(?:\d+[.)]?\s*)?"
HEADINGS = {
    "objectives": re.compile(NUM + r"(?:วัตถุประสงค์|จุดประสงค์|ผลลัพธ์การเรียนรู้)", re.I),
    "motivation": re.compile(NUM + r"(?:m\s*[:.)-]?\s*)?(?:motivation|ขั้นนำ|(?:ขั้น)?(?:การ)?นำเข้าสู่บทเรียน|สร้างแรงจูงใจ)", re.I),
    "information": re.compile(NUM + r"(?:i\s*[:.)-]?\s*)?(?:information|ขั้นสอน|สาระการเรียนรู้|เนื้อหา)", re.I),
    "application": re.compile(NUM + r"(?:a\s*[:.)-]?\s*)?(?:application|ขั้นปฏิบัติ|ฝึกปฏิบัติ|กิจกรรมผู้เรียน)", re.I),
    "progress": re.compile(NUM + r"(?:p\s*[:.)-]?\s*)?(?:progress|ขั้นสรุป|ตรวจสอบความก้าวหน้า|สะท้อนผล)", re.I),
    "assessment": re.compile(NUM + r"(?:การวัดและประเมินผล|การประเมินผล|เครื่องมือประเมิน|เกณฑ์การประเมิน)", re.I),
}
# Many plans only write the introduction out in full and attach the rest as sheets: a content
# sheet is what the teacher presents (I), a worksheet is the students' practice (A), and a
# question list / quiz / answer key checks progress (P). Used only when the plan has no heading
# for that stage.
ATTACHMENTS = {
    "information": re.compile(r"^(?:ใบเนื้อหา|ใบความรู้)"),
    "application": re.compile(r"^(?:ใบงาน|ใบกิจกรรม|ใบปฏิบัติงาน)"),
    "progress": re.compile(r"^(?:ใบรายการถาม\s*-?\s*ตอบ|ใบถาม\s*-?\s*ตอบ|แบบทดสอบ|เฉลย)"),
}
SHEET_NOISE = re.compile(r"\d{1,3}|แผ่นที่\s*:?\s*\d+\s*/\s*\d+|หน้าที่\s*\d*")
ATTACHMENT_NAMES = {"information": "ใบเนื้อหา/ใบความรู้", "application": "ใบงาน", "progress": "ใบถาม-ตอบ/แบบทดสอบ"}
# Other plan sections: they end the section above them and are not part of any stage.
OTHER_HEADING = re.compile(NUM + r"(?:ความรู้พื้นฐาน|ความรู้เดิม|สื่อการสอน|สื่อและแหล่งการเรียนรู้|สื่อการเรียนรู้|แหล่งการเรียนรู้|บันทึกหลังสอน"
    r"|รูปแบบการสอน|แผนปฏิบัติการ|ปฏิบัติการ\s*$|โครงสร้างการสอน|สิ่งที่แนบมาด้วย"
    # the minute grid read as text: its header, and its "objectives" row of stage letters and
    # objective numbers ("วัตถุประสงค์ M 1 2 3 4 1-4"), which must not reopen the objectives
    r"|เวลา\s*\(?นาที\)?(?:\s+\d{1,3})+\s*$"
    r"|(?:วัตถุประสงค์|จุดประสงค์)(?:\s+(?:[MIAP]|\d{1,3}(?:\s*[-–]\s*\d{1,3})?))+\s*$)")
SIGNALS = {
    "objectives": ["สามารถ", "วัตถุประสงค์", "จุดประสงค์", "ผลลัพธ์การเรียนรู้"],
    "motivation": ["กระตุ้น", "แรงจูงใจ", "คำถาม", "ความรู้เดิม", "นำเข้าสู่"],
    "information": ["อธิบาย", "สาธิต", "เนื้อหา", "หลักการ", "ขั้นตอน"],
    "application": ["ปฏิบัติ", "ฝึก", "ลงมือ", "ชิ้นงาน", "กิจกรรมผู้เรียน"],
    "progress": ["ตรวจสอบ", "ความก้าวหน้า", "สะท้อน", "ข้อมูลย้อนกลับ", "สรุป"],
    "assessment": ["ประเมิน", "เกณฑ์", "รูบริก", "แบบทดสอบ", "คะแนน"],
}
SECTION_NAMES = {
    "objectives": "วัตถุประสงค์",
    "motivation": "Motivation",
    "information": "Information",
    "application": "Application",
    "progress": "Progress",
    "assessment": "การประเมินผล",
}
FALLBACK = "ไม่พบหลักฐานที่ชัดเจนในเอกสารต้นฉบับ"
DEFAULT_MINUTES = 60


def _signal_count(value: str, section: str) -> int:
    return sum(1 for signal in SIGNALS[section] if signal in value)


def _norm(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def _best_paragraph(paragraphs: list[str], section: str, used: str) -> str:
    """The paragraph with the most signal words for this section, skipping text another
    section already holds (one paragraph must not fill several stages)."""
    taken = {_norm(line) for line in used.split("\n") if line.strip()}

    def is_taken(paragraph: str) -> bool:
        lines = [_norm(line) for line in paragraph.split("\n") if line.strip()]
        return sum(line in taken for line in lines) * 2 > len(lines)

    free = [p for p in paragraphs if not is_taken(p)]
    ranked = sorted(free, key=lambda p: (_signal_count(p, section), len(p)), reverse=True)
    return ranked[0] if ranked and _signal_count(ranked[0], section) > 0 else ""


def _clean_heading(line: str, section: str) -> str:
    rest = HEADINGS[section].sub("", line, count=1)
    return re.sub(r"^\s*[:：.\-)]+\s*", "", rest).strip()


def _metadata(lines: list[str], labels: list[str]) -> str | None:
    pattern = re.compile(r"(?:" + "|".join(labels) + r")\s*[:：]?\s*(.{2,160})$", re.I)
    for line in lines[:80]:
        match = pattern.search(line)
        if match:
            return match.group(1).strip()
    return None


def _table_stage(value: str) -> str | None:
    compact = re.sub(r"\s+", " ", value).strip()
    if re.fullmatch(r"M|Motivation", compact, re.I) or re.search(r"ขั้นสนใจปัญหา|สร้างแรงจูงใจ|ขั้นนำ", compact):
        return "motivation"
    if re.fullmatch(r"I|Information", compact, re.I) or re.search(r"ขั้นบอกกล่าว|ให้ข้อมูล|ขั้นสอน", compact):
        return "information"
    if re.fullmatch(r"A|Application", compact, re.I) or re.search(r"ขั้นพยายาม|ขั้นปฏิบัติ|ประยุกต์", compact):
        return "application"
    if re.fullmatch(r"P|Progress", compact, re.I) or re.search(r"ขั้นสำเร็จผล|ตรวจสอบความก้าวหน้า|ขั้นสรุป", compact):
        return "progress"
    return None


def _table_data(rows: list[list[str]]):
    """Read a 'stage | activity | minutes' table, the usual layout of MIAP plans."""
    buckets: dict[str, list[str]] = {}
    minutes: dict[str, float] = {}
    found_stages: set[str] = set()
    total: float | None = None

    for index, row in enumerate(rows):
        first = row[0] if row else ""
        if re.search(r"เวลา\s*\(?(?:นาที)?\)?", first, re.I):
            values = [float(c) for c in row[1:] if re.fullmatch(r"\d+(?:\.\d+)?", c.strip() or "x")]
            values = [v for v in values if 0 < v <= 600]
            if len(values) >= 4:
                total = max(total or 0, *values)

        stage_col = next((i for i, c in enumerate(row) if re.search(r"ขั้นการสอน|ขั้นตอนการสอน|ขั้น MIAP", c, re.I)), -1)
        activity_col = next(
            (i for i, c in enumerate(row) if re.fullmatch(r"กิจกรรม|กิจกรรมการเรียนรู้|กิจกรรมครูและผู้เรียน", c.strip())),
            -1,
        )
        if stage_col < 0 or activity_col < 0:
            continue
        time_col = next((i for i, c in enumerate(row) if "เวลา" in c), -1)
        active: str | None = None
        for data_row in rows[index + 1 :]:
            if not data_row or any(re.search(r"ขั้นการสอน|ขั้นตอนการสอน", c) for c in data_row):
                break
            stage = _table_stage(data_row[stage_col] if stage_col < len(data_row) else "")
            active = stage or active
            if not active:
                continue
            activity = (data_row[activity_col] if activity_col < len(data_row) else "").strip()
            if len(activity) >= 8:
                buckets.setdefault(active, []).append(activity)
                found_stages.add(active)
                if active == "progress" and _signal_count(activity, "assessment"):
                    buckets.setdefault("assessment", []).append(activity)
            if 0 <= time_col < len(data_row):
                match = re.search(r"(\d+(?:\.\d+)?)\s*(?:นาที)?", data_row[time_col])
                if match:
                    minutes[active] = minutes.get(active, 0) + float(match.group(1))
    return buckets, minutes, len(found_stages), total


def _spans(minutes: list[int]) -> str:
    """[1, 2, 3, 7] -> "1–3, 7"."""
    parts: list[str] = []
    for minute in sorted(set(minutes)):
        if parts and parts[-1][1] == minute - 1:
            parts[-1][1] = minute
        else:
            parts.append([minute, minute])
    return ", ".join(f"{a}–{b}" if a != b else str(a) for a, b in parts)


def _grid_schedule(stage_grid: list[dict]) -> tuple[dict[str, float], dict[str, str]]:
    """Minutes per stage and a readable schedule line, from the form's shaded minute grid.

    A minute counts once, for the first stage (in M-I-A-P order) that marks it: forms shade the
    activity used inside a stage too (M taught by question and answer marks "ถาม-ตอบ" of I in the
    same minutes), and two activities of one stage can share a minute."""
    claimed: dict[str, set[int]] = {}
    schedule: dict[str, list[str]] = {}
    by_code = {code: key for key, code, _ in STAGES}
    order = [key for key, _, _ in STAGES]
    for row in sorted(stage_grid, key=lambda r: order.index(by_code[r["stage"]]) if r.get("stage") in by_code else 9):
        key = by_code.get(row.get("stage", ""))
        marked = row.get("minutes") or []
        if not key or not marked:
            continue
        taken = set().union(*(m for k, m in claimed.items() if k != key))
        claimed.setdefault(key, set()).update(set(marked) - taken)
        label = f"{row['activity']} " if row.get("activity") else ""
        schedule.setdefault(key, []).append(f"{label}นาทีที่ {_spans(marked)}")
    minutes = {k: float(len(m)) for k, m in claimed.items() if m}
    return minutes, {k: "ตามแผนปฏิบัติการ: " + ", ".join(v) for k, v in schedule.items()}


def structure_plan(text: str, filename: str, table_rows: list[list[str]],
                   stage_grid: list[dict] | None = None) -> StructuredPlan:
    lines = [line.strip() for line in text.split("\n") if line.strip()]
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if len(p.strip()) >= 20]
    buckets: dict[str, list[str]] = {section: [] for section in SECTIONS}
    attached: dict[str, list[str]] = {section: [] for section in ATTACHMENTS}
    detected = 0
    active: str | None = None
    sheet: str | None = None  # inside an attached sheet: its lines are not part of the plan body

    for line in lines:
        if " | " in line or line.endswith(" |"):  # a table row; tables are read separately below
            continue
        kind = next((k for k, pattern in ATTACHMENTS.items() if pattern.search(line)), None)
        if kind:
            sheet, active = kind, None
            continue
        if sheet:
            if not SHEET_NOISE.fullmatch(line):  # page numbers of the sheet
                attached[sheet].append(line)
            continue
        if OTHER_HEADING.search(line):
            active = None
            continue
        found = next((s for s in SECTIONS if HEADINGS[s].search(line)), None)
        if found:
            active = found
            detected += 1
            rest = _clean_heading(line, found)
            if rest:
                buckets[found].append(rest)
        elif active:
            buckets[active].append(line)

    table_buckets, stage_minutes, table_stages, table_total = _table_data(table_rows)
    for section, values in table_buckets.items():
        if section == "assessment":
            # keep the plan's own assessment section and add checks found in the P stage
            buckets[section] += [v for v in values if v not in buckets[section]]
        elif " ".join(values):
            buckets[section] = values
    detected += table_stages

    # the department form's minute grid is the most exact source of stage times
    grid_minutes, grid_lines = _grid_schedule(stage_grid or [])
    if grid_minutes:
        stage_minutes = grid_minutes
        detected += len(grid_minutes)
        if not table_total:
            table_total = max(m for row in stage_grid or [] for m in row.get("minutes") or [0])

    warnings: list[str] = []
    for key, _, name in STAGES:
        if len(" ".join(buckets[key])) < 20 and len(" ".join(attached.get(key, []))) >= 20:
            buckets[key] = attached[key]
            if not grid_minutes:  # the department form puts I/A/P in these sheets by design
                warnings.append(f"ขั้น {name} อ่านจากเอกสารแนบ ({ATTACHMENT_NAMES[key]}) เพราะแผนไม่มีหัวข้อขั้นนี้ กรุณาตรวจ")

    for section in SECTIONS:
        if len(" ".join(buckets[section])) < 20:
            used = "\n".join("\n".join(v) for k, v in buckets.items() if k != section)
            best = _best_paragraph(paragraphs, section, used)
            buckets[section] = [best] if best else []

    duration_match = re.search(r"(?:ระยะเวลา|เวลา(?:ที่ใช้)?)[^\d]{0,20}(\d{1,3})\s*(นาที|ชั่วโมง)", text)
    if duration_match:
        duration = int(duration_match.group(1)) * (60 if duration_match.group(2) == "ชั่วโมง" else 1)
    elif table_total:
        duration = int(table_total)
    else:
        duration = DEFAULT_MINUTES
        warnings.append(f"ไม่พบระยะเวลารวมที่ชัดเจน ระบบใช้ค่าเริ่มต้น {DEFAULT_MINUTES} นาที")

    if grid_minutes and len(grid_minutes) < 4:
        unmarked = [name for key, _, name in STAGES if key not in grid_minutes]
        warnings.append(f"ตารางแผนปฏิบัติการยังไม่ได้ระบายช่องนาทีของขั้น: {', '.join(unmarked)}")
    if len(stage_minutes) == 4:
        time_source = "stage-table"
    elif duration_match or table_total:
        time_source = "total-only"
        warnings.append("ไม่พบเวลาแยกครบทุกขั้น M–I–A–P")
    else:
        time_source = "default"

    missing = [SECTION_NAMES[s] for s in SECTIONS if len(" ".join(buckets[s])) < 20]
    if missing:
        warnings.insert(0, f"ไม่พบหัวข้อชัดเจน: {', '.join(missing)} กรุณาตรวจข้อมูลที่ระบบจับคู่ก่อนนำผลไปใช้")

    def joined(section: str, limit: int) -> str:
        return "\n".join(buckets[section])[:limit] or FALLBACK

    title = (
        _metadata(lines, ["ชื่อแผนการสอน", "ชื่อเรื่อง", "หน่วยการเรียนรู้", "เรื่อง"])
        or next((line for line in lines if 4 <= len(line) <= 160), None)
        or re.sub(r"\.(pdf|docx)$", "", filename, flags=re.I)
    )
    return StructuredPlan(
        title=title[:160],
        course=_metadata(lines, ["รายวิชา", "วิชา"]),
        learner_level=_metadata(lines, ["ระดับชั้น", "ระดับผู้เรียน", "ชั้นปี"]),
        duration_minutes=min(600, max(15, duration)),
        objectives=joined("objectives", 4000),
        stages=[
            MiapStage(
                code=code, name=name, minutes=stage_minutes.get(key),
                content=(grid_lines[key] + "\n" if key in grid_lines else "") + joined(key, 6000),
            )
            for key, code, name in STAGES
        ],
        assessment=joined("assessment", 4000),
        time_source=time_source,
        mapping_confidence="high" if detected >= 5 else "medium" if detected >= 3 else "low",
        warnings=warnings,
    )
