"""Weekly attendance on a room (fake people only)."""

import io

from openpyxl import Workbook

from tests.conftest import INSTRUCTOR, STUDENT, as_user

# its own fake students, so the import tests still see theirs as new accounts
PEOPLE = [("99-999999-3001-1", "ทดสอบ", "เช็คชื่อ"), ("99-999999-3002-9", "ลองดู", "เข้าเรียน"), ("99-999999-3003-7", "สมมติ", "มาสาย")]


def make_workbook() -> bytes:
    wb = Workbook()
    roster = wb.active
    roster.title = "CED-9ATT"
    roster.append(["ลำดับที่", "รหัสนักศึกษา", "ชื่อ", "สกุล"])
    for i, row in enumerate(PEOPLE, 1):
        roster.append([i, *row])
    groups = wb.create_sheet("แบ่งกลุ่ม CED-9ATT")
    groups.append(["กลุ่มที่ 1 :", "อาจารย์ - ห้อง", "WWS-52-701"])
    groups.append(["ลำดับที่", "รหัสนักศึกษา", "ชื่อ", "สกุล"])
    groups.append([1, PEOPLE[0][0], "ทดสอบ", "เช็คชื่อ"])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_mark_attendance_by_week_and_count_it(client):
    h = as_user(INSTRUCTOR)
    course = client.post("/api/v1/courses", headers=h, json={"code": "ATT", "name": "x", "academic_year": 2568, "semester": 2}).json()
    client.post(f"/api/v1/courses/{course['id']}/import", files={"file": ("r.xlsx", make_workbook())}, headers=h)
    room = next(c for c in client.get(f"/api/v1/courses/{course['id']}", headers=h).json()["cohorts"] if c["name"] == "CED-9ATT")
    url = f"/api/v1/cohorts/{room['id']}/attendance"

    sheet = client.get(url, params={"week": 3}, headers=h).json()
    assert len(sheet["rows"]) == len(PEOPLE) and all(r["status"] is None for r in sheet["rows"])
    first, second = (r["student"]["id"] for r in sheet["rows"][:2])
    assert sheet["rows"][0]["group_number"] == 1

    assert client.put(url, json=[{"student_id": first, "week": 3, "status": "present"},
                                 {"student_id": second, "week": 3, "status": "late"}], headers=h).status_code == 204
    assert client.put(url, json=[{"student_id": first, "week": 4, "status": "absent"}], headers=h).status_code == 204
    assert client.put(url, json=[{"student_id": second, "week": 3, "status": "leave"}], headers=h).status_code == 204  # changed

    rows = client.get(url, params={"week": 3}, headers=h).json()["rows"]
    assert [r["status"] for r in rows[:3]] == ["present", "leave", None]
    assert rows[0]["totals"] == {"present": 1, "absent": 1}
    assert client.get(url, params={"week": 4}, headers=h).json()["rows"][0]["status"] == "absent"

    # clearing a mark, and what is refused
    assert client.put(url, json=[{"student_id": first, "week": 4, "status": None}], headers=h).status_code == 204
    assert client.get(url, params={"week": 4}, headers=h).json()["rows"][0]["status"] is None
    assert client.put(url, json=[{"student_id": first, "week": 3, "status": "gone"}], headers=h).status_code == 422
    assert client.put(url, json=[{"student_id": first, "week": 21, "status": "present"}], headers=h).status_code == 422
    assert client.get(url, params={"week": 3}, headers=as_user(STUDENT)).status_code == 403
    stranger = client.get("/api/v1/auth/me", headers=as_user(STUDENT)).json()["id"]
    assert client.put(url, json=[{"student_id": stranger, "week": 3, "status": "present"}], headers=h).status_code == 404
