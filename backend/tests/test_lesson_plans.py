"""Milestone 25% tests: upload a plan through the API, store it in PostgreSQL, read it back."""

from sqlalchemy import select

from app.db import SessionLocal
from app.models import LessonPlanVersion
from tests.conftest import INSTRUCTOR, OTHER_STUDENT, STUDENT, as_user
from tests.samples import form_grid_docx, grid_pdf, miap_docx, simple_pdf

DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PDF_LINES = [
    "Lesson plan: Introduction to Python variables",
    "Objectives: students can explain what a variable is and write input and print statements.",
    "Motivation: ask a question about calculators. Information: demonstrate variables.",
    "Application: students practise writing a program. Progress: short quiz and summary.",
]


def upload(client, email=STUDENT, name="plan.docx", data=None, media=DOCX):
    return client.post(
        "/api/v1/lesson-plans",
        headers=as_user(email),
        files={"file": (name, data if data is not None else miap_docx(), media)},
    )


def test_health_reports_database_ok(client):
    assert client.get("/api/v1/health").json() == {"status": "ok", "database": "ok"}


def test_upload_docx_extracts_miap_json(client, upload_dir):
    response = upload(client)
    assert response.status_code == 201, response.text
    plan = response.json()
    version = plan["versions"][0]
    structured = version["structured"]

    assert plan["title"] == "การเขียนโปรแกรมด้วยภาษา Python เบื้องต้น"
    assert structured["schema_version"] == "lesson-plan/v1"
    assert structured["course"] == "การเขียนโปรแกรมคอมพิวเตอร์"
    assert structured["duration_minutes"] == 50
    assert "อธิบายความหมายของตัวแปร" in structured["objectives"]
    stages = {stage["code"]: stage for stage in structured["stages"]}
    assert stages["M"]["minutes"] == 5 and "คำถามกระตุ้น" in stages["M"]["content"]
    assert stages["I"]["minutes"] == 15 and "สาธิต" in stages["I"]["content"]
    assert stages["A"]["minutes"] == 20
    assert stages["P"]["minutes"] == 10
    assert structured["time_source"] == "stage-table"
    assert "รูบริก" in structured["assessment"]
    assert version["file_format"] == "docx"
    assert len(version["sha256"]) == 64
    assert len(list(upload_dir.rglob("*.docx"))) == 1


def test_upload_is_saved_in_postgresql(client):
    plan_id = upload(client).json()["id"]
    with SessionLocal() as session:
        stored = session.scalar(select(LessonPlanVersion).where(LessonPlanVersion.plan_id == plan_id))
    assert stored is not None
    assert "ตัวแปร" in stored.extracted_text
    assert stored.structured["stages"][0]["code"] == "M"


def test_upload_pdf(client):
    response = upload(client, name="plan.pdf", data=simple_pdf(PDF_LINES), media="application/pdf")
    assert response.status_code == 201, response.text
    version = response.json()["versions"][0]
    assert version["file_format"] == "pdf"
    assert version["extraction_meta"]["page_count"] == 1


def test_read_back_list_detail_text_and_file(client):
    data = miap_docx()
    plan_id = upload(client, data=data).json()["id"]

    listed = client.get("/api/v1/lesson-plans", headers=as_user(STUDENT)).json()
    assert plan_id in [item["id"] for item in listed]

    detail = client.get(f"/api/v1/lesson-plans/{plan_id}", headers=as_user(STUDENT))
    assert detail.status_code == 200

    text = client.get(f"/api/v1/lesson-plans/{plan_id}/versions/1/text", headers=as_user(STUDENT)).json()
    assert "การวัดและประเมินผล" in text["extracted_text"]

    file = client.get(f"/api/v1/lesson-plans/{plan_id}/versions/1/file", headers=as_user(STUDENT))
    assert file.status_code == 200 and file.content == data


def test_new_version_keeps_the_old_one(client):
    plan_id = upload(client).json()["id"]
    response = client.post(
        f"/api/v1/lesson-plans/{plan_id}/versions",
        headers=as_user(STUDENT),
        files={"file": ("plan-v2.docx", miap_docx(), DOCX)},
    )
    assert response.status_code == 201 and response.json()["version_no"] == 2
    detail = client.get(f"/api/v1/lesson-plans/{plan_id}", headers=as_user(STUDENT)).json()
    assert [v["version_no"] for v in detail["versions"]] == [1, 2]


def test_students_cannot_see_each_others_plans(client):
    plan_id = upload(client).json()["id"]
    assert client.get(f"/api/v1/lesson-plans/{plan_id}", headers=as_user(OTHER_STUDENT)).status_code == 404
    listed = client.get("/api/v1/lesson-plans", headers=as_user(OTHER_STUDENT)).json()
    assert plan_id not in [item["id"] for item in listed]


def test_instructor_can_read_but_not_upload(client):
    plan_id = upload(client).json()["id"]
    assert client.get(f"/api/v1/lesson-plans/{plan_id}", headers=as_user(INSTRUCTOR)).status_code == 200
    assert upload(client, email=INSTRUCTOR).status_code == 403


def test_rejects_missing_user_wrong_type_and_empty_text(client):
    assert client.get("/api/v1/lesson-plans").status_code == 401
    assert upload(client, name="plan.txt", data=b"hello", media="text/plain").status_code == 415
    blank = upload(client, name="blank.pdf", data=simple_pdf([""]), media="application/pdf")
    assert blank.status_code == 422 and blank.json()["detail"]["code"] == "no-text"


def test_list_shows_owner_and_instructors_see_all_plans(client):
    plan_id = upload(client).json()["id"]
    mine = client.get("/api/v1/lesson-plans", headers=as_user(STUDENT)).json()
    assert mine[0]["owner"]["full_name"] and mine[0]["stage_count"] == 4 and mine[0]["duration_minutes"] == 50
    assert mine[0]["edited_by_owner"] is False
    assert plan_id in [p["id"] for p in client.get("/api/v1/lesson-plans", headers=as_user(INSTRUCTOR)).json()]
    assert client.get("/api/v1/lesson-plans", headers=as_user(OTHER_STUDENT)).json() == []


def test_student_corrects_stages(client):
    plan_id = upload(client).json()["id"]
    body = {"title": "ตัวแปรใน Python", "duration_minutes": 60, "objectives": "อธิบายตัวแปรได้", "assessment": "แบบฝึกหัด",
            "stages": [{"code": "I", "content": "สาธิตการประกาศตัวแปร", "minutes": 20},
                       {"code": "M", "content": "ถามเรื่องเครื่องคิดเลข", "minutes": 10},
                       {"code": "P", "content": "สรุปและทำแบบทดสอบ", "minutes": None}]}
    r = client.put(f"/api/v1/lesson-plans/{plan_id}/structure", json=body, headers=as_user(STUDENT))
    assert r.status_code == 200, r.text
    plan = r.json()
    s = plan["versions"][-1]["structured"]
    assert plan["title"] == "ตัวแปรใน Python" and s["edited_by_owner"] is True and s["duration_minutes"] == 60
    assert [x["code"] for x in s["stages"]] == ["M", "I", "P"]  # sorted, A removed
    assert s["stages"][0]["name"] == "Motivation" and s["stages"][2]["minutes"] is None

    dup = dict(body, stages=[body["stages"][0], body["stages"][0]])
    assert client.put(f"/api/v1/lesson-plans/{plan_id}/structure", json=dup, headers=as_user(STUDENT)).status_code == 422
    assert client.put(f"/api/v1/lesson-plans/{plan_id}/structure", json=body, headers=as_user(OTHER_STUDENT)).status_code == 404
    assert client.put(f"/api/v1/lesson-plans/{plan_id}/structure", json=body, headers=as_user(INSTRUCTOR)).status_code == 403


def test_delete_plan_removes_files(client, upload_dir):
    plan_id = upload(client).json()["id"]
    assert client.delete(f"/api/v1/lesson-plans/{plan_id}", headers=as_user(OTHER_STUDENT)).status_code == 404
    assert client.delete(f"/api/v1/lesson-plans/{plan_id}", headers=as_user(STUDENT)).status_code == 204
    assert client.get(f"/api/v1/lesson-plans/{plan_id}", headers=as_user(STUDENT)).status_code == 404
    assert not list(upload_dir.rglob("*.docx"))


def test_plan_with_only_an_introduction_reads_stages_from_attached_sheets():
    """A plan that writes only the introduction out and attaches the rest as sheets
    (made-up text; no student data)."""
    from app.services.miap_mapping import structure_plan

    text = "\n".join([
        "แผนการสอน",
        "เรื่อง การใช้ตารางคำนวณ วิชา คอมพิวเตอร์เบื้องต้น",
        "เวลาในการสอน 30 นาที",
        "วัตถุประสงค์เชิงพฤติกรรม",
        "1. บอกความหมายของสูตรคำนวณได้",
        "ความรู้พื้นฐานที่จำเป็น",
        "ผู้เรียนเปิดโปรแกรมตารางคำนวณได้",
        "การนำเข้าสู่บทเรียน",
        "ผู้สอนถามคำถามว่าเคยรวมคะแนนสอบด้วยเครื่องคิดเลขหรือไม่ เพื่อกระตุ้นความสนใจ",
        "ใบรายการถาม-ตอบ",
        "1. สูตรคำนวณคืออะไร แนวคำตอบ คำสั่งที่ขึ้นต้นด้วยเครื่องหมายเท่ากับ",
        "ใบเนื้อหา หน้าที่",
        "1",
        "แผ่นที่ :1/2",
        "สูตรคำนวณหมายถึงคำสั่งที่ใช้คำนวณค่าในเซลล์ เช่น การรวมและการหาค่าเฉลี่ย",
        "ใบงาน",
        "ให้ผู้เรียนรวมคะแนนของนักเรียนห้าคนด้วยสูตร SUM แล้วหาค่าเฉลี่ย",
        "เฉลยใบงาน",
        "1. ก",
    ])
    plan = structure_plan(text, "plan.pdf", [])
    stages = {s.code: s.content for s in plan.stages}

    assert "กระตุ้นความสนใจ" in stages["M"]
    assert "สูตรคำนวณหมายถึง" in stages["I"] and "แผ่นที่" not in stages["I"]
    assert "สูตร SUM" in stages["A"]
    assert "สูตรคำนวณคืออะไร" in stages["P"]
    assert len(set(stages.values())) == 4  # no stage copies another's text
    assert "ความรู้พื้นฐาน" not in plan.objectives and "เครื่องคิดเลข" not in plan.objectives
    assert any("เอกสารแนบ" in w for w in plan.warnings)


def test_department_form_minute_grid_gives_stage_times(client):
    response = upload(client, data=form_grid_docx())
    assert response.status_code == 201, response.text
    version = response.json()["versions"][0]
    structured = version["structured"]
    stages = {s["code"]: s for s in structured["stages"]}

    assert {code: s["minutes"] for code, s in stages.items()} == {"M": 2, "I": 3, "A": 3, "P": 2}
    assert structured["time_source"] == "stage-table"
    assert "บรรยาย นาทีที่ 3–4, สาธิต นาทีที่ 5" in stages["I"]["content"]
    assert "กระตุ้นความสนใจ" in stages["M"]["content"] and "รูปแบบการสอน" not in stages["M"]["content"]
    assert "SUM และ AVERAGE" in stages["I"]["content"]
    assert "สูตร SUM แล้วหาค่าเฉลี่ย" in stages["A"]["content"]
    assert "สูตรคืออะไร" in stages["P"]["content"]
    assert structured["warnings"] == []
    # P stays 2 minutes: the activity-level row below it (all 10 minutes shaded) is not a stage


def test_pdf_minute_grid_gives_stage_times(client):
    response = upload(client, name="plan.pdf", data=grid_pdf(), media="application/pdf")
    assert response.status_code == 201, response.text
    structured = response.json()["versions"][0]["structured"]
    minutes = {s["code"]: s["minutes"] for s in structured["stages"]}
    assert minutes == {"M": 2, "I": 3, "A": 3, "P": 2}
    assert structured["time_source"] == "stage-table"
    assert structured["duration_minutes"] == 15  # the 10-minute grid, raised to the 15-minute floor


def test_grid_text_does_not_reopen_the_objectives_and_minutes_count_once():
    """A PDF of the department form: its minute grid comes out as text lines after the plan body,
    with an "objectives" row; the grid shades I's question-and-answer in the minutes of M too."""
    from app.services.miap_mapping import structure_plan

    text = "\n".join([
        "เรื่อง ตัวอย่าง วิชา ทดสอบ", "เวลาในการสอน 30 นาที",
        "วัตถุประสงค์เชิงพฤติกรรม", "1. บอกความหมายของสิ่งทดสอบได้", "2. เขียนตัวอย่างตามเงื่อนไขที่กำหนดได้",
        "ความรู้พื้นฐานที่จำเป็น", "คอมพิวเตอร์เบื้องต้น",
        "การนำเข้าสู่บทเรียน", "ครูทักทายนักเรียนและถามคำถามนำเข้าสู่เรื่องที่จะเรียนวันนี้",
        "สิ่งที่แนบมาด้วย",
        "เวลา (นาที) 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30",
        "วัตถุประสงค์ M 1 2 3 4 1-4", "ขั้นสนใจปัญหา (M)", "ขั้นบอกกล่าว (I) บรรยาย", "ถาม-ตอบ", "สาธิต",
        "ระดับกิจกรรม", "ผู้เรียน สูง", "ปานกลาง",
    ])
    grid = [{"stage": "M", "activity": "", "minutes": [1, 2, 3]},
            {"stage": "I", "activity": "บรรยาย", "minutes": list(range(4, 10))},
            {"stage": "I", "activity": "ถาม-ตอบ", "minutes": [1, 2, 3, 9, 10, 11]},
            {"stage": "P", "activity": "", "minutes": [28, 29, 30]}]
    plan = structure_plan(text, "plan.pdf", [], grid)
    assert "ขั้นสนใจปัญหา" not in plan.objectives and "1-4" not in plan.objectives
    assert "บอกความหมาย" in plan.objectives and "เขียนตัวอย่าง" in plan.objectives
    minutes = {s.code: s.minutes for s in plan.stages}
    assert minutes == {"M": 3, "I": 8, "A": None, "P": 3}  # I: 4-11, not M's 1-3 again
