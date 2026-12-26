import io

from fastapi.testclient import TestClient
from openpyxl import Workbook

from app.main import app
from app.services.roster_import import normalize_student_number, parse_roster
from tests.conftest import ADMIN, INSTRUCTOR, PASSWORD, STUDENT, as_user

# Fake people only; the real roster file must never be committed.
CED = [("99-999999-1001-1", "สมชาย", "ทดลอง"), ("99-999999-10029", "สมหญิง", "ตัวอย่าง"),
       ("9999999910037", "มานะ", "ใจดี"), ("99-999999-1004-5", "มานี", "รักเรียน")]


def make_workbook() -> bytes:
    wb = Workbook()
    roster = wb.active
    roster.title = "CED-9TEST"
    roster.append(["ลำดับที่", "รหัสนักศึกษา", "ชื่อ", "สกุล", "ครั้งที่ 1", "ครั้งที่ 2"])
    for i, (num, first, last) in enumerate(CED, 1):
        roster.append([i, num, first, last, 1, 0])
    groups = wb.create_sheet("แบ่งกลุ่ม CED-9TEST")
    groups.append(["กลุ่มที่ 1 :", "อาจารย์ - ห้อง", "WWS-52-701", None, None, "กลุ่มที่ 2 :", "อาจารย์ - ห้อง", "TNP-52-511"])
    groups.append(["ลำดับที่", "รหัสนักศึกษา", "ชื่อ", "สกุล", None] * 2)
    groups.append([1, CED[0][0], "สมชาย", "ทดลอง", None, 1, CED[2][0], "มานะ", "ใจดี"])
    groups.append([2, CED[1][0], "สมหญิง", "ตัวอย่าง", None, None, None, None, None])
    other = wb.create_sheet("TCT-9TEST")
    other.append(["ลำดับที่", "รหัสนักศึกษา", "ชื่อ - สกุล", None, "ครั้งที่ 1"])
    other.append([1, "99-999999-2001-0", "ปิติ", "ยินดี", 1])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_normalize_student_number():
    assert normalize_student_number("99-999999-1001-1") == "9999999910011"
    assert normalize_student_number("99-999999-10142") == "9999999910142"
    assert normalize_student_number("abc") is None


def test_parse_roster():
    cohorts = {c.name: c for c in parse_roster(make_workbook())}
    ced = cohorts["CED-9TEST"]
    assert [s.full_name for s in ced.students][:2] == ["สมชาย ทดลอง", "สมหญิง ตัวอย่าง"]
    assert [(g.number, g.room, len(g.student_numbers)) for g in ced.groups] == [(1, "WWS-52-701", 2), (2, "TNP-52-511", 1)]
    assert cohorts["TCT-9TEST"].students[0].full_name == "ปิติ ยินดี"


def test_login_logout_and_me():
    client = TestClient(app)
    bad = client.post("/api/v1/auth/login", json={"username": INSTRUCTOR, "password": "wrong"})
    assert bad.status_code == 401
    ok = client.post("/api/v1/auth/login", json={"username": INSTRUCTOR, "password": PASSWORD})
    assert ok.status_code == 200 and "ced_session" in ok.cookies
    assert client.get("/api/v1/auth/me").json()["email"] == INSTRUCTOR
    client.post("/api/v1/auth/logout")
    assert client.get("/api/v1/auth/me").status_code == 401


def test_admin_only_routes(client):
    body = {"code": "X", "name": "X", "academic_year": 2568, "semester": 2}
    assert client.post("/api/v1/courses", json=body, headers=as_user(STUDENT)).status_code == 403
    assert client.post("/api/v1/courses", json=body, headers=as_user(INSTRUCTOR)).status_code == 201
    inst = {"email": "new.teacher@kmutnb.ac.th", "full_name": "อาจารย์ ใหม่", "initial_password": "temp-pass-1"}
    assert client.post("/api/v1/users/instructors", json=inst, headers=as_user(STUDENT)).status_code == 403
    created = client.post("/api/v1/users/instructors", json=inst, headers=as_user(ADMIN))
    assert created.status_code == 201 and created.json()["must_change_password"] is True
    assert client.post("/api/v1/users/instructors", json=inst, headers=as_user(ADMIN)).status_code == 409


def test_import_roster_and_student_first_login(client):
    course = client.post("/api/v1/courses", headers=as_user(ADMIN), json={
        "code": "02-041-301", "name": "ฝึกปฏิบัติการสอน 1", "academic_year": 2568, "semester": 2,
    }).json()
    files = {"file": ("roster.xlsx", make_workbook())}
    url = f"/api/v1/courses/{course['id']}/import"

    preview = client.post(url + "?dry_run=true", files=files, headers=as_user(INSTRUCTOR)).json()
    assert preview["new_accounts"] == 5
    assert client.get(f"/api/v1/courses/{course['id']}", headers=as_user(INSTRUCTOR)).json()["student_count"] == 0

    assert client.post(url, files=files, headers=as_user(INSTRUCTOR)).status_code == 200
    again = client.post(url, files=files, headers=as_user(INSTRUCTOR)).json()  # re-import is safe
    assert again["new_accounts"] == 0 and again["existing_accounts"] == 5

    detail = client.get(f"/api/v1/courses/{course['id']}", headers=as_user(INSTRUCTOR)).json()
    assert detail["student_count"] == 5
    ced = next(c for c in detail["cohorts"] if c["name"] == "CED-9TEST")
    assert [g["student_count"] for g in ced["groups"]] == [2, 1]
    assert ced["students"][3]["group_number"] is None

    # assign the instructor to group 1
    instructors = client.get("/api/v1/users?role=instructor", headers=as_user(ADMIN)).json()
    teacher = next(u for u in instructors if u["email"] == INSTRUCTOR)
    patched = client.patch(f"/api/v1/groups/{ced['groups'][0]['id']}", headers=as_user(INSTRUCTOR),
                           json={"instructor_id": teacher["id"], "room": "WWS-52-702"})
    assert patched.json()["instructor"]["email"] == INSTRUCTOR and patched.json()["room"] == "WWS-52-702"

    # student logs in with the student number, must change password
    s = TestClient(app)
    login = s.post("/api/v1/auth/login", json={"username": "99-999999-1001-1", "password": "9999999910011"})
    assert login.status_code == 200 and login.json()["must_change_password"] is True
    assert login.json()["email"] == "s9999999910011@email.kmutnb.ac.th"
    weak = s.post("/api/v1/auth/change-password", json={"current_password": "9999999910011", "new_password": "9999999910011"})
    assert weak.status_code == 400
    assert s.post("/api/v1/auth/change-password", json={"current_password": "9999999910011", "new_password": "my-new-pass"}).status_code == 204
    assert s.get("/api/v1/auth/me").json()["must_change_password"] is False
    assert [c["code"] for c in s.get("/api/v1/courses").json()] == ["02-041-301"]


def test_import_rejects_bad_file(client):
    course = client.post("/api/v1/courses", headers=as_user(ADMIN), json={
        "code": "BAD", "name": "x", "academic_year": 2568, "semester": 1}).json()
    r = client.post(f"/api/v1/courses/{course['id']}/import", files={"file": ("a.xlsx", b"nope")}, headers=as_user(INSTRUCTOR))
    assert r.status_code == 422


def test_four_groups_and_moving_students(client):
    course = client.post("/api/v1/courses", headers=as_user(ADMIN), json={
        "code": "GRP", "name": "x", "academic_year": 2568, "semester": 2}).json()
    client.post(f"/api/v1/courses/{course['id']}/import", files={"file": ("r.xlsx", make_workbook())}, headers=as_user(INSTRUCTOR))
    cohort = next(c for c in client.get(f"/api/v1/courses/{course['id']}", headers=as_user(INSTRUCTOR)).json()["cohorts"]
                  if c["name"] == "CED-9TEST")
    h = as_user(INSTRUCTOR)
    g3 = client.post(f"/api/v1/cohorts/{cohort['id']}/groups", json={"room": "WWS-52-703", "schedule": "พุธ 13:00-16:00"}, headers=h).json()
    g4 = client.post(f"/api/v1/cohorts/{cohort['id']}/groups", json={}, headers=h).json()
    assert (g3["number"], g3["schedule"], g4["number"]) == (3, "พุธ 13:00-16:00", 4)

    student = cohort["students"][0]["student"]["id"]
    assert client.patch(f"/api/v1/cohorts/{cohort['id']}/students/{student}", json={"group_id": g3["id"]}, headers=h).status_code == 204
    assert client.delete(f"/api/v1/groups/{g3['id']}", headers=h).status_code == 409
    assert client.delete(f"/api/v1/groups/{g4['id']}", headers=h).status_code == 204
    detail = client.get(f"/api/v1/courses/{course['id']}", headers=h).json()
    ced = next(c for c in detail["cohorts"] if c["name"] == "CED-9TEST")
    assert [g["student_count"] for g in ced["groups"]] == [1, 1, 1]
    assert ced["students"][0]["group_number"] == 3

    other = next(c for c in detail["cohorts"] if c["name"] == "TCT-9TEST")
    wrong = client.patch(f"/api/v1/cohorts/{other['id']}/students/{other['students'][0]['student']['id']}",
                         json={"group_id": g3["id"]}, headers=h)
    assert wrong.status_code == 422
    assert client.post(f"/api/v1/cohorts/{cohort['id']}/groups", json={}, headers=as_user(STUDENT)).status_code == 403


def test_random_groups_places_everyone_at_once(client):
    h = as_user(INSTRUCTOR)
    course = client.post("/api/v1/courses", headers=h, json={
        "code": "RND", "name": "x", "academic_year": 2568, "semester": 2}).json()
    client.post(f"/api/v1/courses/{course['id']}/import", files={"file": ("r.xlsx", make_workbook())}, headers=h)

    def room():
        detail = client.get(f"/api/v1/courses/{course['id']}", headers=h).json()
        return next(c for c in detail["cohorts"] if c["name"] == "CED-9TEST")
    before = room()
    url = f"/api/v1/cohorts/{before['id']}/random-groups"
    kept, *others = before["students"]
    first = before["groups"][0]
    client.patch(f"/api/v1/cohorts/{before['id']}/students/{kept['student']['id']}", json={"group_id": first["id"]}, headers=h)
    for s in others:
        client.patch(f"/api/v1/cohorts/{before['id']}/students/{s['student']['id']}", json={"group_id": None}, headers=h)
    assert client.post(url, headers=as_user(STUDENT)).status_code == 403
    assert client.post(url, headers=h).status_code == 204
    after = room()
    assert all(s["group_number"] is not None for s in after["students"])
    assert next(s for s in after["students"] if s["student"]["id"] == kept["student"]["id"])["group_number"] == first["number"]
    sizes = [g["student_count"] for g in after["groups"]]
    assert max(sizes) - min(sizes) <= 1
    empty = client.post(f"/api/v1/courses/{course['id']}/cohorts", json={"name": "RND-EMPTY"}, headers=h).json()
    assert client.post(f"/api/v1/cohorts/{empty['id']}/random-groups", headers=h).status_code == 409


def test_admin_resets_password_and_disables_account(client):
    inst = {"email": "reset.me@kmutnb.ac.th", "full_name": "อาจารย์ ลืมรหัส", "initial_password": "first-pass-1"}
    user = client.post("/api/v1/users/instructors", json=inst, headers=as_user(ADMIN)).json()
    url = f"/api/v1/users/{user['id']}"
    assert client.post(url + "/reset-password", json={}, headers=as_user(ADMIN)).status_code == 422
    assert client.post(url + "/reset-password", json={"new_password": "temp-pass-2"}, headers=as_user(INSTRUCTOR)).status_code == 403
    assert client.post(url + "/reset-password", json={"new_password": "temp-pass-2"}, headers=as_user(ADMIN)).status_code == 204

    s = TestClient(app)
    assert s.post("/api/v1/auth/login", json={"username": inst["email"], "password": "temp-pass-2"}).json()["must_change_password"]
    off = client.patch(url, json={"is_active": False}, headers=as_user(ADMIN))
    assert off.json()["is_active"] is False
    assert s.get("/api/v1/auth/me").status_code == 401  # session ended
    assert s.post("/api/v1/auth/login", json={"username": inst["email"], "password": "temp-pass-2"}).status_code == 401
    me = client.get("/api/v1/auth/me", headers=as_user(ADMIN)).json()
    assert client.patch(f"/api/v1/users/{me['id']}", json={"is_active": False}, headers=as_user(ADMIN)).status_code == 400


def test_me_says_whether_the_account_signs_in_through_sso(client):
    """The top bar shows only the role for local accounts and the person's name for SSO ones."""
    me = client.get("/api/v1/auth/me", headers=as_user(STUDENT))
    assert me.status_code == 200
    assert me.json()["sso"] is False and "sso_subject" not in me.json()


def test_dev_handoff_moves_the_login_to_another_address():
    """Login on one address, session on the role's own address; the token works once only."""
    here = TestClient(app)
    bad = here.post("/api/v1/auth/dev-handoff", json={"username": INSTRUCTOR, "password": "wrong"})
    assert bad.status_code == 401
    handoff = here.post("/api/v1/auth/dev-handoff", json={"username": INSTRUCTOR, "password": PASSWORD})
    assert handoff.status_code == 200 and handoff.json()["user"]["role"] == "instructor"
    assert "ced_session" not in handoff.cookies  # the address you typed on keeps its own login
    there = TestClient(app)
    redeemed = there.post("/api/v1/auth/dev-handoff/redeem", json={"token": handoff.json()["token"]})
    assert redeemed.status_code == 200 and "ced_session" in redeemed.cookies
    assert there.get("/api/v1/auth/me").json()["email"] == INSTRUCTOR
    again = TestClient(app).post("/api/v1/auth/dev-handoff/redeem", json={"token": handoff.json()["token"]})
    assert again.status_code == 401


def test_dev_handoff_is_off_on_a_server(monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "auth_mode", "local")
    off = TestClient(app).post("/api/v1/auth/dev-handoff", json={"username": INSTRUCTOR, "password": PASSWORD})
    assert off.status_code == 404


def test_a_first_login_must_change_the_password_before_using_the_api(client):
    """The page sends a first login to change the password; the API holds it there too, so knowing a
    student number (the starting password) is not enough to read results or send recordings."""
    user = {"email": "first.login@kmutnb.ac.th", "full_name": "อาจารย์ ครั้งแรก", "initial_password": "start-pass-1"}
    assert client.post("/api/v1/users/instructors", json=user, headers=as_user(ADMIN)).status_code == 201
    s = TestClient(app)
    assert s.post("/api/v1/auth/login", json={"username": user["email"], "password": "start-pass-1"}).status_code == 200
    for path in ("/api/v1/courses", "/api/v1/rubrics/active", "/api/v1/weekly-feedback/students"):
        r = s.get(path)
        assert r.status_code == 403 and r.json()["detail"] == "กรุณาตั้งรหัสผ่านใหม่ก่อนใช้งาน", path
    assert s.get("/api/v1/auth/me").json()["must_change_password"] is True
    assert s.post("/api/v1/auth/change-password", json={
        "current_password": "start-pass-1", "new_password": "my-own-pass-2"}).status_code == 204
    assert s.get("/api/v1/courses").status_code == 200
    assert s.get("/api/v1/weekly-feedback/students").status_code == 200
    assert s.post("/api/v1/auth/logout").status_code == 204


def test_add_an_empty_classroom_then_fill_it_from_the_roster_file(client):
    course = client.post("/api/v1/courses", headers=as_user(ADMIN), json={
        "code": "ROOM", "name": "x", "academic_year": 2568, "semester": 2}).json()
    url = f"/api/v1/courses/{course['id']}/cohorts"
    assert client.post(url, json={"name": "CED-9TEST"}, headers=as_user(STUDENT)).status_code == 403
    made = client.post(url, json={"name": " CED-9TEST "}, headers=as_user(INSTRUCTOR))
    assert made.status_code == 201
    assert made.json()["name"] == "CED-9TEST" and made.json()["students"] == []
    assert client.post(url, json={"name": "ced-9test"}, headers=as_user(INSTRUCTOR)).status_code == 409
    assert client.post(url, json={"name": "  "}, headers=as_user(INSTRUCTOR)).status_code == 422

    client.post(f"/api/v1/courses/{course['id']}/import", files={"file": ("r.xlsx", make_workbook())}, headers=as_user(INSTRUCTOR))
    cohorts = client.get(f"/api/v1/courses/{course['id']}", headers=as_user(INSTRUCTOR)).json()["cohorts"]
    ced = [c for c in cohorts if c["name"] == "CED-9TEST"]
    assert len(ced) == 1 and ced[0]["id"] == made.json()["id"]  # the sheet filled the room made by hand
    assert len(ced[0]["students"]) == len(CED)


def test_delete_only_an_empty_classroom(client):
    course = client.post("/api/v1/courses", headers=as_user(ADMIN), json={
        "code": "DEL", "name": "x", "academic_year": 2568, "semester": 2}).json()
    h = as_user(INSTRUCTOR)
    empty = client.post(f"/api/v1/courses/{course['id']}/cohorts", json={"name": "TCT-9EMPTY"}, headers=h).json()
    client.post(f"/api/v1/cohorts/{empty['id']}/groups", json={}, headers=h)  # an empty group goes with it
    client.post(f"/api/v1/courses/{course['id']}/import", files={"file": ("r.xlsx", make_workbook())}, headers=h)
    full = next(c for c in client.get(f"/api/v1/courses/{course['id']}", headers=h).json()["cohorts"] if c["name"] == "CED-9TEST")

    assert client.delete(f"/api/v1/cohorts/{empty['id']}", headers=as_user(STUDENT)).status_code == 403
    r = client.delete(f"/api/v1/cohorts/{full['id']}", headers=h)
    assert r.status_code == 409 and "มีนักศึกษา" in r.json()["detail"]
    assert client.delete(f"/api/v1/cohorts/{empty['id']}", headers=h).status_code == 204
    assert client.delete(f"/api/v1/cohorts/{empty['id']}", headers=h).status_code == 404
    names = [c["name"] for c in client.get(f"/api/v1/courses/{course['id']}", headers=h).json()["cohorts"]]
    assert "TCT-9EMPTY" not in names and "CED-9TEST" in names


def test_rename_and_delete_courses_and_rename_rooms(client):
    h = as_user(INSTRUCTOR)
    a = client.post("/api/v1/courses", headers=h, json={"code": "REN-A", "name": "x", "academic_year": 2568, "semester": 1}).json()
    b = client.post("/api/v1/courses", headers=h, json={"code": "REN-B", "name": "y", "academic_year": 2568, "semester": 1}).json()

    r = client.patch(f"/api/v1/courses/{a['id']}", json={"code": " REN-A2 ", "name": "ฝึกสอน ใหม่", "semester": 2}, headers=h)
    assert r.status_code == 200 and (r.json()["code"], r.json()["name"], r.json()["semester"]) == ("REN-A2", "ฝึกสอน ใหม่", 2)
    assert client.patch(f"/api/v1/courses/{b['id']}", json={"code": "REN-A2", "semester": 2}, headers=h).status_code == 409
    assert client.patch(f"/api/v1/courses/{a['id']}", json={"code": "x"}, headers=as_user(STUDENT)).status_code == 403

    room = client.post(f"/api/v1/courses/{a['id']}/cohorts", json={"name": "TCT-9A"}, headers=h).json()
    client.post(f"/api/v1/courses/{a['id']}/cohorts", json={"name": "TCT-9B"}, headers=h)
    assert client.patch(f"/api/v1/cohorts/{room['id']}", json={"name": "tct-9b"}, headers=h).status_code == 409
    assert client.patch(f"/api/v1/cohorts/{room['id']}", json={"name": "tct-9a"}, headers=h).status_code == 200  # same room, new case
    renamed = client.patch(f"/api/v1/cohorts/{room['id']}", json={"name": "TCT-9C"}, headers=h)
    assert renamed.status_code == 200 and renamed.json()["name"] == "TCT-9C"

    # a course whose rooms are empty can go, rooms and all; one with students cannot
    assert client.delete(f"/api/v1/courses/{a['id']}", headers=h).status_code == 204
    assert client.get(f"/api/v1/courses/{a['id']}", headers=h).status_code == 404
    client.post(f"/api/v1/courses/{b['id']}/import", files={"file": ("r.xlsx", make_workbook())}, headers=h)
    r = client.delete(f"/api/v1/courses/{b['id']}", headers=h)
    assert r.status_code == 409 and "มีนักศึกษา" in r.json()["detail"]


def test_instructors_add_edit_and_disable_colleagues(client):
    h = as_user(INSTRUCTOR)
    inst = {"email": "colleague.new@kmutnb.ac.th", "full_name": "อาจารย์ เพื่อนร่วมงาน", "initial_password": "first-pass-1"}
    made = client.post("/api/v1/users/instructors", json=inst, headers=h)
    assert made.status_code == 201
    url = f"/api/v1/users/{made.json()['id']}"
    edited = client.patch(url, json={"full_name": "อาจารย์ ชื่อใหม่", "email": "Colleague.Renamed@kmutnb.ac.th"}, headers=h)
    assert edited.status_code == 200 and edited.json()["email"] == "colleague.renamed@kmutnb.ac.th"
    assert client.patch(url, json={"email": ADMIN}, headers=h).status_code == 409
    assert client.patch(url, json={"is_active": False}, headers=h).json()["is_active"] is False
    student = client.get("/api/v1/auth/me", headers=as_user(STUDENT)).json()
    assert client.patch(f"/api/v1/users/{student['id']}", json={"full_name": "x"}, headers=h).status_code == 403
    assert client.post("/api/v1/users/instructors", json=inst, headers=as_user(STUDENT)).status_code == 403


def test_import_into_one_room_only(client):
    h = as_user(INSTRUCTOR)
    course = client.post("/api/v1/courses", headers=h, json={"code": "ONE", "name": "x", "academic_year": 2568, "semester": 2}).json()
    url = f"/api/v1/courses/{course['id']}"
    tct = client.post(url + "/cohorts", json={"name": "tct-9test"}, headers=h).json()
    other = client.post(url + "/cohorts", json={"name": "ห้องอื่น"}, headers=h).json()
    done = client.post(url + "/import", params={"cohort": tct["id"]}, files={"file": ("r.xlsx", make_workbook())}, headers=h)
    assert done.status_code == 200 and [c["name"] for c in done.json()["cohorts"]] == ["TCT-9TEST"]
    rooms = {c["name"]: c for c in client.get(url, headers=h).json()["cohorts"]}
    assert set(rooms) == {"tct-9test", "ห้องอื่น"}  # CED-9TEST in the same file was left alone
    assert len(rooms["tct-9test"]["students"]) == 1
    missing = client.post(url + "/import", params={"cohort": other["id"]}, files={"file": ("r.xlsx", make_workbook())}, headers=h)
    assert missing.status_code == 422 and "ห้องอื่น" in missing.json()["detail"]


def make_classlist(term: str = "2/2569") -> bytes:
    """A fake class list laid out like the registration website's repclasslist.xlsx."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Sheet"
    ws.append(["มหาวิทยาลัยเทคโนโลยีพระจอมเกล้าพระนครเหนือ"] + [None] * 7 + ["รายชื่อนักศึกษาลงทะเบียน"])
    ws.append([f" มจพ. กรุงเทพฯ  ภาคการศึกษา {term}"])
    ws.append(["ระดับปริญญาตรีเทียบโอน 2 - 3 ปี"])
    ws.append(["วิชา  999999999  วิชาทดสอบ   3(3-0-6)  ตอน  2", None, None, None, None, "ผู้สอน อาจารย์ ทดสอบ"])
    ws.append(["วันเวลาเรียน พฤ. 09:00-12:00 ห้องเรียน 99-999", None, None, None, None, "วันเวลาสอบ -"])
    ws.append([])
    ws.append(["ลำดับ", "เลขประจำตัว", "ชื่อ - สกุล", "กลุ่มเรียน", "สัปดาห์"])
    ws.append([" ", "นักศึกษา", " ", " ", "1", "2", "3"])
    ws.append(["1", "99-999999-4001-1", "นายสมชาย  ทดลองดี", "WEB-9TEST รอบเช้า"])
    ws.append(["2", "99-999999-4002-1", "นางสาวสมหญิง  ตัวอย่าง ณ ทดสอบ", "WEB-9TEST รอบเช้า"])
    ws.append(["พิมพ์ ณ วันที่ 12/21/2026 5:42:04 PM", None, None, None, "1/1"])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_parse_registration_class_list():
    [c] = parse_roster(make_classlist())
    assert [(s.student_number, s.first_name, s.last_name, s.seq) for s in c.students] == [
        ("9999999940011", "สมชาย", "ทดลองดี", 1),
        ("9999999940021", "สมหญิง", "ตัวอย่าง ณ ทดสอบ", 2),
    ]
    assert (c.semester, c.academic_year, c.course_code, c.groups) == (2, 2569, "999999999", [])


def test_import_registration_class_list_into_a_room(client):
    h = as_user(INSTRUCTOR)
    course = client.post("/api/v1/courses", headers=h, json={"code": "999999999", "name": "x", "academic_year": 2569, "semester": 2}).json()
    url = f"/api/v1/courses/{course['id']}"
    room = client.post(url + "/cohorts", json={"name": "web-9test"}, headers=h).json()
    params = {"cohort": room["id"], "dry_run": "true"}
    preview = client.post(url + "/import", params=params, files={"file": ("repclasslist.xlsx", make_classlist())}, headers=h).json()
    assert preview["new_accounts"] == 2 and not any("ภาคการศึกษา" in w or "รหัสวิชา" in w for w in preview["warnings"])
    wrong = client.post(url + "/import", params=params, files={"file": ("r.xlsx", make_classlist("1/2569"))}, headers=h).json()
    assert any("1/2569" in w for w in wrong["warnings"])
    params["dry_run"] = "false"
    assert client.post(url + "/import", params=params, files={"file": ("r.xlsx", make_classlist())}, headers=h).status_code == 200
    [cohort] = client.get(url, headers=h).json()["cohorts"]
    assert [s["student"]["full_name"] for s in cohort["students"]] == ["สมชาย ทดลองดี", "สมหญิง ตัวอย่าง ณ ทดสอบ"]


def test_remove_a_wrongly_imported_student(client):
    h = as_user(INSTRUCTOR)
    course = client.post("/api/v1/courses", headers=h, json={
        "code": "RMV", "name": "x", "academic_year": 2568, "semester": 2}).json()
    client.post(f"/api/v1/courses/{course['id']}/import", files={"file": ("r.xlsx", make_workbook())}, headers=h)

    def room():
        detail = client.get(f"/api/v1/courses/{course['id']}", headers=h).json()
        return next(c for c in detail["cohorts"] if c["name"] == "CED-9TEST")
    before = room()
    student = before["students"][0]["student"]
    url = f"/api/v1/cohorts/{before['id']}/students/{student['id']}"
    client.put(f"/api/v1/cohorts/{before['id']}/attendance",
               json=[{"student_id": student["id"], "week": 1, "status": "present"}], headers=h)
    assert client.delete(url, headers=as_user(STUDENT)).status_code == 403
    assert client.delete(url, headers=h).status_code == 204
    assert student["id"] not in {s["student"]["id"] for s in room()["students"]}
    assert client.delete(url, headers=h).status_code == 404
    # the account is kept
    assert student["id"] in {u["id"] for u in client.get("/api/v1/users?role=student", headers=h).json()}
