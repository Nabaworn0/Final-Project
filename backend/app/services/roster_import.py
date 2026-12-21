"""Read the department's roster workbook (.xlsx).

Each roster sheet (e.g. "CED-2DERA") is one cohort: a header row that contains
"รหัสนักศึกษา" (or "เลขประจำตัว"), then one student per row. Attendance columns are ignored.
Two layouts are read:
- the department's sheet: ชื่อ and สกุล in two columns;
- the registration website's class list (repclasslist.xlsx): a page heading (semester, course
  code, section, teacher), then ลำดับ | เลขประจำตัว | ชื่อ - สกุล | กลุ่มเรียน | สัปดาห์ 1-16,
  the whole name with its title (นาย / นางสาว) in one cell.
A sheet named "แบ่งกลุ่ม <cohort>" splits that cohort into groups laid out side by side:
row 1 holds "กลุ่มที่ N" | "อาจารย์ - ห้อง" | room code, row 2 the headers, then students.
"""

import io
import re
from dataclasses import dataclass, field

from openpyxl import load_workbook

GROUP_PREFIX = "แบ่งกลุ่ม"
ID_HEADER = "รหัสนักศึกษา"
ID_HEADERS = (ID_HEADER, "เลขประจำตัว")
# titles the registration website puts before the first name; longest first
TITLES = re.compile(r"^(?:นางสาว|น\.ส\.|นาง|นาย|ว่าที่\s*ร\.?\s*ต\.?\s*(?:หญิง)?|ดร\.)\s*")
TERM = re.compile(r"ภาคการศึกษา\s*(\d)\s*/\s*(\d{4})")
COURSE_CODE = re.compile(r"วิชา\s+(\d{6,})")


class RosterError(ValueError):
    pass


@dataclass
class RosterStudent:
    student_number: str
    first_name: str
    last_name: str
    seq: int

    @property
    def full_name(self) -> str:
        return f"{self.first_name} {self.last_name}".strip()


@dataclass
class RosterGroup:
    number: int
    room: str | None
    student_numbers: list[str] = field(default_factory=list)


@dataclass
class RosterCohort:
    name: str
    students: list[RosterStudent] = field(default_factory=list)
    groups: list[RosterGroup] = field(default_factory=list)
    # from the page heading of the registration website's list, when there is one
    semester: int | None = None
    academic_year: int | None = None
    course_code: str | None = None


def split_name(value: object) -> tuple[str, str]:
    """'นายสมชาย  ใจดี' -> ('สมชาย', 'ใจดี'): drop the title, first word is the first name."""
    text = _text(value)
    bare = TITLES.sub("", text, count=1)
    parts = (bare or text).split(" ", 1)
    return parts[0], parts[1] if len(parts) > 1 else ""


def normalize_student_number(value: object) -> str | None:
    """'67-020416-1001-1' or '67-020416-10142' -> '6702041610011'; None if not 13 digits."""
    if value is None:
        return None
    digits = re.sub(r"\D", "", str(value).split(".")[0] if isinstance(value, float) else str(value))
    return digits if len(digits) == 13 else None


def _text(value: object) -> str:
    return "" if value is None else re.sub(r"\s+", " ", str(value)).strip()


def _read_roster(rows: list[tuple]) -> list[RosterStudent]:
    header_index = next((i for i, row in enumerate(rows) if any(_text(c) in ID_HEADERS for c in row)), None)
    if header_index is None:
        return []
    header = [_text(c) for c in rows[header_index]]
    id_col = next(i for i, h in enumerate(header) if h in ID_HEADERS)
    name_col = next((i for i, h in enumerate(header) if h.startswith("ชื่อ")), id_col + 1)
    if "สกุล" in header:
        surname_col: int | None = header.index("สกุล")
    elif name_col + 1 >= len(header) or not header[name_col + 1]:
        surname_col = name_col + 1  # "ชื่อ - สกุล" spread over two columns
    else:
        surname_col = None  # the whole name in one cell, the next column is something else
    students: list[RosterStudent] = []
    for row in rows[header_index + 1:]:
        number = normalize_student_number(row[id_col] if id_col < len(row) else None)
        if number is None:
            continue
        cell = row[name_col] if name_col < len(row) else None
        if surname_col is None:
            first, last = split_name(cell)
        else:
            first = TITLES.sub("", _text(cell), count=1) or _text(cell)
            last = _text(row[surname_col]) if surname_col < len(row) else ""
        students.append(RosterStudent(number, first, last, len(students) + 1))
    return students


def _read_heading(rows: list[tuple], cohort: "RosterCohort") -> None:
    for row in rows[:10]:
        for cell in row:
            text = _text(cell)
            if (m := TERM.search(text)) and cohort.semester is None:
                cohort.semester, cohort.academic_year = int(m.group(1)), int(m.group(2))
            if (m := COURSE_CODE.search(text)) and cohort.course_code is None:
                cohort.course_code = m.group(1)


def _read_groups(rows: list[tuple]) -> tuple[list[RosterGroup], dict[str, RosterStudent]]:
    if not rows:
        return [], {}
    groups: list[RosterGroup] = []
    extra: dict[str, RosterStudent] = {}
    for col, cell in enumerate(rows[0]):
        match = re.search(r"กลุ่มที่\s*(\d+)", _text(cell))
        if not match:
            continue
        room = _text(rows[0][col + 2]) if col + 2 < len(rows[0]) else ""
        group = RosterGroup(int(match.group(1)), room or None)
        for row in rows[2:]:
            number = normalize_student_number(row[col + 1] if col + 1 < len(row) else None)
            if number is None:
                continue
            group.student_numbers.append(number)
            first = _text(row[col + 2]) if col + 2 < len(row) else ""
            last = _text(row[col + 3]) if col + 3 < len(row) else ""
            extra.setdefault(number, RosterStudent(number, first, last, 0))
        groups.append(group)
    return groups, extra


def parse_roster(data: bytes) -> list[RosterCohort]:
    try:
        workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as exc:  # openpyxl raises several types for a bad file
        raise RosterError("อ่านไฟล์ Excel ไม่ได้ กรุณาใช้ไฟล์ .xlsx") from exc
    sheets = {name.strip(): list(workbook[name].iter_rows(values_only=True)) for name in workbook.sheetnames}
    cohorts: dict[str, RosterCohort] = {}
    for name, rows in sheets.items():
        if name.startswith(GROUP_PREFIX):
            continue
        students = _read_roster(rows)
        if students:
            cohorts[name] = RosterCohort(name, students)
            _read_heading(rows, cohorts[name])
    for name, rows in sheets.items():
        if not name.startswith(GROUP_PREFIX):
            continue
        cohort_name = name[len(GROUP_PREFIX):].strip()
        groups, extra = _read_groups(rows)
        if not groups:
            continue
        cohort = cohorts.setdefault(cohort_name, RosterCohort(cohort_name))
        known = {s.student_number for s in cohort.students}
        for number, student in extra.items():
            if number not in known:
                student.seq = len(cohort.students) + 1
                cohort.students.append(student)
                known.add(number)
        cohort.groups = sorted(groups, key=lambda g: g.number)
    if not cohorts:
        raise RosterError(f"ไม่พบแผ่นงานที่มีหัวคอลัมน์ “{ID_HEADER}” หรือ “เลขประจำตัว”")
    return sorted(cohorts.values(), key=lambda c: c.name)
