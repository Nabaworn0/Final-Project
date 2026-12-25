"""Part 4: rubric evaluation (midterm / final) and weekly feedback."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import (
    Cohort, Course, Enrollment, Evaluation, EvaluationScore, EvaluationStatus, ExamKind, StudentGroup, User, UserRole,
)
from tests.conftest import ADMIN, INSTRUCTOR, OTHER_STUDENT, STUDENT, as_user


@pytest.fixture
def setup():
    """A course with one cohort and two groups. INSTRUCTOR supervises group 1; two other instructors
    are free to sit on its committee. STUDENT and OTHER_STUDENT are in group 1."""
    tag = uuid.uuid4().hex[:6]
    with SessionLocal() as s:
        by_email = {u.email: u for u in s.scalars(select(User))}
        judges = [User(email=f"judge{n}-{tag}@email.kmutnb.ac.th", full_name=f"กรรมการ {n} {tag}",
                       role=UserRole.instructor) for n in (1, 2)]
        s.add_all(judges)
        course = Course(code=f"T{tag}", name="ฝึกสอน ทดสอบ", academic_year=2569, semester=1)
        cohort = Cohort(course=course, name="CED-TEST")
        g1 = StudentGroup(cohort=cohort, number=1, instructor=by_email[INSTRUCTOR])
        g2 = StudentGroup(cohort=cohort, number=2)
        e1 = Enrollment(cohort=cohort, student=by_email[STUDENT], group=g1, seq=1)
        e2 = Enrollment(cohort=cohort, student=by_email[OTHER_STUDENT], group=g1, seq=2)
        s.add_all([course, cohort, g1, g2, e1, e2])
        s.commit()
        return {"course": str(course.id), "g1": str(g1.id), "g2": str(g2.id), "e1": str(e1.id), "e2": str(e2.id),
                "judges": [str(j.id) for j in judges], "judge_emails": [j.email for j in judges],
                "instructor": str(by_email[INSTRUCTOR].id)}


def _rubric(client):
    r = client.get("/api/v1/rubrics/active", headers=as_user(INSTRUCTOR))
    assert r.status_code == 200
    return r.json()


def test_rubric_is_the_department_form(client):
    rubric = _rubric(client)
    assert len(rubric["criteria"]) == 12
    items = [i for c in rubric["criteria"] for i in c["items"]]
    assert len(items) == 65 and sum(i["max_score"] for i in items) == 100
    assert [c["max_score"] for c in rubric["criteria"]] == [12, 5, 15, 8, 8, 7, 7, 7, 6, 5, 12, 8]
    assert rubric["criteria"][2]["items"][0] == {**rubric["criteria"][2]["items"][0], "code": "3.1",
                                                 "title": "ให้เนื้อหาไม่มีที่ผิด", "max_score": 3}
    assert client.get("/api/v1/rubrics/active", headers=as_user(STUDENT)).status_code == 200


def test_committee_cannot_include_the_group_instructor(client, setup):
    url = f"/api/v1/groups/{setup['g1']}/committee/midterm"
    r = client.put(url, json={"instructor_ids": [setup["instructor"]]}, headers=as_user(ADMIN))
    assert r.status_code == 422 and "อาจารย์ประจำกลุ่ม" in r.json()["detail"]
    r = client.put(url, json={"instructor_ids": setup["judges"]}, headers=as_user(INSTRUCTOR))
    assert r.status_code == 200 and len(r.json()) == 2
    assert client.put(url, json={"instructor_ids": []}, headers=as_user(STUDENT)).status_code == 403
    # a committee member cannot then become the group's instructor
    r = client.patch(f"/api/v1/groups/{setup['g1']}", json={"instructor_id": setup["judges"][0]}, headers=as_user(ADMIN))
    assert r.status_code == 422

    board = client.get(f"/api/v1/courses/{setup['course']}/exams/midterm", headers=as_user(INSTRUCTOR)).json()
    g1 = next(g for g in board["groups"] if g["group_id"] == setup["g1"])
    assert {p["id"] for p in g1["committee"]} == set(setup["judges"]) and not g1["i_am_committee"]
    assert [s["enrollment_id"] for s in g1["students"]] == [setup["e1"], setup["e2"]]


def test_only_committee_evaluates_and_scores_are_checked(client, setup):
    client.put(f"/api/v1/groups/{setup['g1']}/committee/midterm", json={"instructor_ids": setup["judges"][:1]},
               headers=as_user(ADMIN))
    judge = setup["judge_emails"][0]
    url = f"/api/v1/evaluations/midterm/{setup['e1']}"
    assert client.get(url, headers=as_user(INSTRUCTOR)).status_code == 403  # the group's own instructor
    assert client.get(f"/api/v1/evaluations/final/{setup['e1']}", headers=as_user(judge)).status_code == 403
    blank = client.get(url, headers=as_user(judge)).json()
    assert blank["id"] is None and blank["item_count"] == 65 and blank["total"] is None

    items = [i for c in _rubric(client)["criteria"] for i in c["items"]]
    too_high = {"scores": [{"item_id": items[0]["id"], "score": items[0]["max_score"] + 1}]}
    assert client.put(url, json=too_high, headers=as_user(judge)).status_code == 422
    not_half = {"scores": [{"item_id": items[0]["id"], "score": 0.3}]}
    assert client.put(url, json=not_half, headers=as_user(judge)).status_code == 422

    half = {"topic": "ตัวแปรใน Python", "scores": [{"item_id": i["id"], "score": i["max_score"]} for i in items[:30]]}
    draft = client.put(url, json=half, headers=as_user(judge)).json()
    assert draft["status"] == "draft" and draft["scored_items"] == 30
    r = client.post(f"{url}/submit", headers=as_user(judge))
    assert r.status_code == 422 and "35 ข้อ" in r.json()["detail"]

    # saving again replaces the scores (no duplicate rows)
    full = {"topic": "ตัวแปรใน Python", "taught_on": "2569-12-10".replace("2569", "2026"),
            "scores": [{"item_id": i["id"], "score": i["max_score"] - (0.5 if i["max_score"] >= 2 else 0)} for i in items],
            "criterion_comments": {"3": "เนื้อหาถูกต้อง", "99": "ไม่มีข้อนี้"}, "comment": "ดีมาก"}
    saved = client.put(url, json=full, headers=as_user(judge)).json()
    assert saved["scored_items"] == 65 and saved["criterion_comments"] == {"3": "เนื้อหาถูกต้อง"}
    expected = sum(i["max_score"] - (0.5 if i["max_score"] >= 2 else 0) for i in items)
    assert saved["total"] == expected
    assert next(c for c in saved["criteria"] if c["number"] == 3)["score"] == 12.5  # 5 items x 2.5

    # the student sees nothing until it is submitted
    seen = client.get("/api/v1/me/exam-results", headers=as_user(STUDENT)).json()
    assert not any(e["enrollment_id"] == setup["e1"] for r in seen for e in r["evaluations"])
    sent = client.post(f"{url}/submit", headers=as_user(judge)).json()
    assert sent["status"] == "submitted" and sent["submitted_at"]
    assert client.put(url, json=full, headers=as_user(judge)).status_code == 409
    reopened = client.post(f"{url}/reopen", headers=as_user(judge)).json()
    assert reopened["status"] == "draft"
    client.post(f"{url}/submit", headers=as_user(judge))


def test_student_sees_each_evaluator_and_the_average(client, setup):
    client.put(f"/api/v1/groups/{setup['g1']}/committee/midterm", json={"instructor_ids": setup["judges"]},
               headers=as_user(ADMIN))
    items = [i for c in _rubric(client)["criteria"] for i in c["items"]]
    url = f"/api/v1/evaluations/midterm/{setup['e2']}"
    for judge, take in zip(setup["judge_emails"], (0, 1), strict=True):  # 100 and 35 (one mark less on each)
        scores = [{"item_id": i["id"], "score": i["max_score"] - take} for i in items]
        client.put(url, json={"scores": scores, "comment": f"จาก {judge}"}, headers=as_user(judge))
        assert client.post(f"{url}/submit", headers=as_user(judge)).status_code == 200

    results = client.get("/api/v1/me/exam-results", headers=as_user(OTHER_STUDENT)).json()
    midterm = next(r for r in results if r["kind"] == "midterm" and r["evaluations"][0]["enrollment_id"] == setup["e2"])
    assert sorted(e["total"] for e in midterm["evaluations"]) == [35, 100]
    assert midterm["average_total"] == 67.5
    assert {e["evaluator"]["id"] for e in midterm["evaluations"]} == set(setup["judges"])
    assert client.get("/api/v1/me/exam-results", headers=as_user(INSTRUCTOR)).status_code == 403

    board = client.get(f"/api/v1/courses/{setup['course']}/exams/midterm", headers=as_user(setup["judge_emails"][0])).json()
    g1 = next(g for g in board["groups"] if g["group_id"] == setup["g1"])
    student = next(s for s in g1["students"] if s["enrollment_id"] == setup["e2"])
    assert g1["i_am_committee"] and student["my_status"] == "submitted" and student["submitted_count"] == 2


def test_final_teams(client, setup):
    for e in (setup["e1"], setup["e2"]):
        assert client.put(f"/api/v1/enrollments/{e}/final-team", json={"team": 1},
                          headers=as_user(INSTRUCTOR)).status_code == 204
    assert client.put(f"/api/v1/enrollments/{setup['e1']}/final-team", json={"team": 1},
                      headers=as_user(STUDENT)).status_code == 403
    client.put(f"/api/v1/groups/{setup['g1']}/committee/final", json={"instructor_ids": setup["judges"][:1]},
               headers=as_user(ADMIN))
    view = client.get(f"/api/v1/evaluations/final/{setup['e1']}", headers=as_user(setup["judge_emails"][0])).json()
    assert view["final_team"] == 1 and [p["full_name"] for p in view["teammates"]] == ["นักศึกษา สอง"]


def test_weekly_feedback_by_the_group_instructor(client, setup):
    url = f"/api/v1/weekly-feedback/{setup['e1']}/3"
    assert client.put(url, json={"comment": "ดี"}, headers=as_user(setup["judge_emails"][0])).status_code == 403
    assert client.put(f"/api/v1/weekly-feedback/{setup['e1']}/21", json={"comment": "x"},
                      headers=as_user(INSTRUCTOR)).status_code == 422
    r = client.put(url, json={"comment": "  พูดเร็วไปนิด ลองเว้นจังหวะ  "}, headers=as_user(INSTRUCTOR))
    assert r.status_code == 200 and r.json()["comment"] == "พูดเร็วไปนิด ลองเว้นจังหวะ"
    client.put(url, json={"comment": "แก้ไขแล้ว"}, headers=as_user(INSTRUCTOR))  # same week: update, not a new row

    mine = client.get("/api/v1/weekly-feedback/students", headers=as_user(INSTRUCTOR)).json()
    row = next(s for s in mine if s["enrollment_id"] == setup["e1"])
    assert [(f["week"], f["comment"]) for f in row["feedback"]] == [(3, "แก้ไขแล้ว")]
    assert client.get("/api/v1/weekly-feedback/students", headers=as_user(setup["judge_emails"][0])).json() == []

    seen = client.get("/api/v1/me/weekly-feedback", headers=as_user(STUDENT)).json()
    assert any(f["comment"] == "แก้ไขแล้ว" for c in seen for f in c["feedback"])
    assert client.delete(url, headers=as_user(INSTRUCTOR)).status_code == 204


@pytest.fixture
def eleven_points(client):
    """A new form version with 11 points (point 12 folded into point 11), activated for the test."""
    original = _rubric(client)
    body = {"name": original["name"], "criteria": [
        {"section": c["section"], "form": c["form"], "title": c["title"],
         "items": [{"title": i["title"], "max_score": i["max_score"]} for i in c["items"]]}
        for c in original["criteria"][:11]]}
    body["criteria"][10]["items"].append({"title": "รวมจากข้อ 12", "max_score": original["criteria"][11]["max_score"]})
    new = client.post("/api/v1/rubrics", json=body, headers=as_user(ADMIN)).json()
    yield {"original": original, "new": new}
    client.post(f"/api/v1/rubrics/{original['id']}/activate", headers=as_user(ADMIN))


def test_a_new_form_mid_round_does_not_split_the_committee(client, setup, eleven_points):
    original, new = eleven_points["original"], eleven_points["new"]
    client.put(f"/api/v1/groups/{setup['g1']}/committee/midterm", json={"instructor_ids": setup["judges"]},
               headers=as_user(ADMIN))
    first, second = setup["judge_emails"]
    items = [i for c in original["criteria"] for i in c["items"]]
    url = f"/api/v1/evaluations/midterm/{setup['e1']}"
    client.put(url, json={"scores": [{"item_id": i["id"], "score": i["max_score"]} for i in items]}, headers=as_user(first))

    # admin activates the 11-point form after the first judge has started the round
    client.post(f"/api/v1/rubrics/{new['id']}/activate", headers=as_user(ADMIN))
    for judge in (second,):  # the other judge, and another student of the same round, stay on the round's form
        assert client.get(url, headers=as_user(judge)).json()["rubric_id"] == original["id"]
        assert client.get(f"/api/v1/evaluations/midterm/{setup['e2']}", headers=as_user(judge)).json()["rubric_id"] == original["id"]
    new_item = new["criteria"][0]["items"][0]["id"]
    r = client.put(url, json={"scores": [{"item_id": new_item, "score": 0}]}, headers=as_user(second))
    assert r.status_code == 422  # an item of the other form is refused
    client.put(url, json={"scores": [{"item_id": i["id"], "score": 0} for i in items]}, headers=as_user(second))
    for judge in (first, second):
        assert client.post(f"{url}/submit", headers=as_user(judge)).status_code == 200

    results = client.get("/api/v1/me/exam-results", headers=as_user(STUDENT)).json()
    midterm = next(r for r in results if r["kind"] == "midterm" and r["evaluations"][0]["enrollment_id"] == setup["e1"])
    assert {e["rubric_id"] for e in midterm["evaluations"]} == {original["id"]}
    assert midterm["average_total"] == 50 and len(midterm["average_criteria"]) == 12
    assert midterm["average_criteria"][11]["score"] == original["criteria"][11]["max_score"] / 2

    # the final has not started, so it uses the newly active form
    client.put(f"/api/v1/groups/{setup['g1']}/committee/final", json={"instructor_ids": setup["judges"]},
               headers=as_user(ADMIN))
    assert client.get(f"/api/v1/evaluations/final/{setup['e1']}", headers=as_user(first)).json()["rubric_id"] == new["id"]


def test_results_survive_evaluations_on_two_forms(client, setup, eleven_points):
    """Rounds scored before forms were fixed per round can mix versions: the page must still load,
    with per-point averages taken only over the first evaluator's form."""
    original, new = eleven_points["original"], eleven_points["new"]
    with SessionLocal() as s:
        for judge, rubric, take in ((setup["judges"][0], original, 0), (setup["judges"][1], new, 1)):
            items = [i for c in rubric["criteria"] for i in c["items"]]
            s.add(Evaluation(kind=ExamKind.midterm, enrollment_id=uuid.UUID(setup["e2"]), evaluator_id=uuid.UUID(judge),
                             rubric_id=uuid.UUID(rubric["id"]), status=EvaluationStatus.submitted,
                             submitted_at=datetime.now(UTC) + timedelta(seconds=take),
                             scores=[EvaluationScore(item_id=uuid.UUID(i["id"]), score=max(i["max_score"] - take, 0))
                                     for i in items]))
        s.commit()
    r = client.get("/api/v1/me/exam-results", headers=as_user(OTHER_STUDENT))
    assert r.status_code == 200
    midterm = next(x for x in r.json() if x["kind"] == "midterm" and x["evaluations"][0]["enrollment_id"] == setup["e2"])
    assert [e["rubric_id"] for e in midterm["evaluations"]] == [original["id"], new["id"]]
    assert len(midterm["average_criteria"]) == 12
    assert [c["score"] for c in midterm["average_criteria"]] == [c["max_score"] for c in original["criteria"]]
    assert midterm["average_total"] == round((100 + midterm["evaluations"][1]["total"]) / 2, 2)


def test_results_of_the_same_course_in_two_terms_stay_apart(client):
    """Course and cohort names repeat across terms: results carry the enrollment and the term."""
    tag = uuid.uuid4().hex[:6]
    with SessionLocal() as s:
        student = s.scalars(select(User).where(User.email == OTHER_STUDENT)).one()
        judge = User(email=f"judge-terms-{tag}@email.kmutnb.ac.th", full_name=f"กรรมการ {tag}", role=UserRole.instructor)
        s.add(judge)
        ids = {}
        for semester, total in ((1, 85), (2, 42)):
            course = Course(code=f"S{tag}{semester}", name=f"ฝึกสอนซ้ำชื่อ {tag}", academic_year=2569, semester=semester)
            cohort = Cohort(course=course, name="CED-SAME")
            group = StudentGroup(cohort=cohort, number=1)
            enrollment = Enrollment(cohort=cohort, student=student, group=group, seq=1)
            s.add_all([course, cohort, group, enrollment])
            s.flush()
            ids[semester] = (str(enrollment.id), str(group.id), total)
        s.commit()
        judge_email = judge.email
        judge_id = str(judge.id)

    items = [i for c in _rubric(client)["criteria"] for i in c["items"]]
    for semester in (2, 1):  # the later term first, so list order cannot pair them
        enrollment, group, total = ids[semester]
        client.put(f"/api/v1/groups/{group}/committee/midterm", json={"instructor_ids": [judge_id]}, headers=as_user(ADMIN))
        left = 100 - total
        scores = []
        for i in items:  # take marks off from the start until the total is reached
            off = min(i["max_score"], left)
            left -= off
            scores.append({"item_id": i["id"], "score": i["max_score"] - off})
        url = f"/api/v1/evaluations/midterm/{enrollment}"
        client.put(url, json={"scores": scores}, headers=as_user(judge_email))
        assert client.post(f"{url}/submit", headers=as_user(judge_email)).status_code == 200

    results = client.get("/api/v1/me/exam-results", headers=as_user(OTHER_STUDENT)).json()
    mine = {r["enrollment_id"]: r for r in results if r["course"] == f"ฝึกสอนซ้ำชื่อ {tag}"}
    assert {e: (r["term"], r["average_total"]) for e, r in mine.items()} == {
        ids[1][0]: ("1/2569", 85), ids[2][0]: ("2/2569", 42)}
    weekly = client.get("/api/v1/me/weekly-feedback", headers=as_user(OTHER_STUDENT)).json()
    assert {w["enrollment_id"]: w["term"] for w in weekly if w["course"] == f"ฝึกสอนซ้ำชื่อ {tag}"} == {
        ids[1][0]: "1/2569", ids[2][0]: "2/2569"}
    staff = client.get("/api/v1/weekly-feedback/students", headers=as_user(ADMIN)).json()
    rows = {r["enrollment_id"]: (r["group_id"], r["term"]) for r in staff if r["course"] == f"ฝึกสอนซ้ำชื่อ {tag}"}
    assert rows == {ids[1][0]: (ids[1][1], "1/2569"), ids[2][0]: (ids[2][1], "2/2569")}


def test_only_the_current_committee_and_group_instructor_can_undo(client, setup):
    """Someone taken off the committee, or no longer the group instructor, cannot pull a result back
    or delete feedback: both stay as they were."""
    judge, other = setup["judge_emails"]
    committee = f"/api/v1/groups/{setup['g1']}/committee/midterm"
    client.put(committee, json={"instructor_ids": setup["judges"][:1]}, headers=as_user(ADMIN))
    items = [i for c in _rubric(client)["criteria"] for i in c["items"]]
    url = f"/api/v1/evaluations/midterm/{setup['e1']}"
    client.put(url, json={"scores": [{"item_id": i["id"], "score": i["max_score"]} for i in items]}, headers=as_user(judge))
    assert client.post(f"{url}/submit", headers=as_user(judge)).status_code == 200
    feedback = f"/api/v1/weekly-feedback/{setup['e1']}/4"
    assert client.put(feedback, json={"comment": "เสียงชัดดี"}, headers=as_user(INSTRUCTOR)).status_code == 200

    client.put(committee, json={"instructor_ids": setup["judges"][1:]}, headers=as_user(ADMIN))
    assert client.patch(f"/api/v1/groups/{setup['g1']}", json={"instructor_id": None},
                        headers=as_user(ADMIN)).status_code == 200
    assert client.post(f"{url}/reopen", headers=as_user(judge)).status_code == 403
    assert client.delete(feedback, headers=as_user(INSTRUCTOR)).status_code == 403

    results = client.get("/api/v1/me/exam-results", headers=as_user(STUDENT)).json()
    mine = next(r for r in results if r["enrollment_id"] == setup["e1"] and r["kind"] == "midterm")
    assert [e["total"] for e in mine["evaluations"]] == [100]
    seen = client.get("/api/v1/me/weekly-feedback", headers=as_user(STUDENT)).json()
    assert any(f["comment"] == "เสียงชัดดี" for c in seen for f in c["feedback"])
    assert client.post(f"{url}/reopen", headers=as_user(other)).status_code == 404  # on the committee, but not theirs


def test_changing_group_keeps_scores_but_not_the_committee_count_or_the_pair(client, setup):
    admin = as_user(ADMIN)
    client.put(f"/api/v1/groups/{setup['g1']}/committee/midterm", json={"instructor_ids": setup["judges"]}, headers=admin)
    client.put(f"/api/v1/groups/{setup['g2']}/committee/midterm", json={"instructor_ids": setup["judges"][:1]}, headers=admin)
    for e in (setup["e1"], setup["e2"]):
        client.put(f"/api/v1/enrollments/{e}/final-team", json={"team": 1}, headers=admin)
    items = [i for c in _rubric(client)["criteria"] for i in c["items"]]
    url = f"/api/v1/evaluations/midterm/{setup['e1']}"
    for judge in setup["judge_emails"]:
        client.put(url, json={"scores": [{"item_id": i["id"], "score": i["max_score"]} for i in items]}, headers=as_user(judge))
        assert client.post(f"{url}/submit", headers=as_user(judge)).status_code == 200

    def student():
        board = client.get(f"/api/v1/courses/{setup['course']}/exams/midterm", headers=admin).json()
        return next(s for g in board["groups"] for s in g["students"] if s["enrollment_id"] == setup["e1"])
    before = student()
    assert (before["submitted_count"], before["former_count"], before["final_team"]) == (2, 0, 1)
    with SessionLocal() as s:
        cohort = s.get(Enrollment, uuid.UUID(setup["e1"])).cohort_id
    move = f"/api/v1/cohorts/{cohort}/students/{before['student_id']}"
    # the same group again changes nothing
    assert client.patch(move, json={"group_id": setup["g1"]}, headers=admin).status_code == 204
    assert student()["final_team"] == 1
    assert client.patch(move, json={"group_id": setup["g2"]}, headers=admin).status_code == 204
    after = student()
    assert (after["submitted_count"], after["former_count"], after["final_team"]) == (2, 1, None)
    progress = client.get(f"/api/v1/courses/{setup['course']}/progress", headers=admin).json()
    midterm = next(p for p in progress["students"] if p["enrollment_id"] == setup["e1"])["midterm"]
    assert (midterm["submitted"], midterm["former"], midterm["committee"], midterm["average_total"]) == (2, 1, 1, 100)
    # a student with scores cannot be taken out of the room
    r = client.delete(move, headers=admin)
    assert r.status_code == 409 and "ผลประเมินสอบ" in r.json()["detail"]
