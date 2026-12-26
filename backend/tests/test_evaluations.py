"""Part 4: rubric evaluation (midterm / final) and weekly feedback."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import (
    Cohort, Course, Enrollment, Evaluation, EvaluationScore, EvaluationStatus, ExamKind, ExamRoom, StudentGroup, User,
    UserRole,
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


def exam_rooms(client, course, kind):
    board = client.get(f"/api/v1/courses/{course}/exams/{kind}", headers=as_user(ADMIN)).json()
    return board["classes"][0]["rooms"]


def sit(client, setup, kind, judges, room=1, students=("e1", "e2")):
    """Put the students in an exam room and set its committee."""
    room_id = exam_rooms(client, setup["course"], kind)[room - 1]["id"]
    for e in students:
        assert client.put(f"/api/v1/exams/{kind}/seats/{setup[e]}", json={"room_id": room_id},
                          headers=as_user(ADMIN)).status_code == 204
    r = client.put(f"/api/v1/exam-rooms/{room_id}/committee", json={"instructor_ids": judges}, headers=as_user(ADMIN))
    assert r.status_code == 200, r.json()
    return room_id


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


def test_advisor_may_supervise_and_score_their_own_students(client, setup):
    room = exam_rooms(client, setup["course"], "midterm")[0]["id"]
    assert client.put(f"/api/v1/exam-rooms/{room}/committee", json={"instructor_ids": []}, headers=as_user(STUDENT)).status_code == 403
    for kind in ("midterm", "final"):
        sit(client, setup, kind, [setup["instructor"]])
        seen = exam_rooms(client, setup["course"], kind)[0]["students"][0]
        assert seen["committee_count"] == 1 and seen["advisor"]["id"] == setup["instructor"]
        assert client.get(f"/api/v1/evaluations/{kind}/{setup['e1']}", headers=as_user(INSTRUCTOR)).status_code == 200


def _grow(setup, groups):
    """More students in the class, each in the given practice group."""
    tag = uuid.uuid4().hex[:6]
    with SessionLocal() as s:
        s.get(StudentGroup, uuid.UUID(setup["g2"])).instructor_id = uuid.UUID(setup["judges"][0])
        for n, g in enumerate(groups):
            s.add(Enrollment(cohort_id=_cohort(setup), seq=3 + n, group_id=uuid.UUID(setup[g]), student=User(
                email=f"x{n}-{tag}@email.kmutnb.ac.th", full_name=f"นักศึกษา {n}", role=UserRole.student)))
        s.commit()


def _seat_all(client, setup, kind):
    """Everyone into the exam groups in turn, one by one, as an instructor does."""
    rooms = exam_rooms(client, setup["course"], kind)
    with SessionLocal() as s:
        ids = list(s.scalars(select(Enrollment.id).where(Enrollment.cohort_id == _cohort(setup)).order_by(Enrollment.seq)))
    for n, i in enumerate(ids):
        assert client.put(f"/api/v1/exams/{kind}/seats/{i}", headers=as_user(ADMIN), json={"room_id": rooms[n % len(rooms)]["id"]}).status_code == 204


def test_exam_groups_are_added_and_deleted(client, setup):
    admin, cohort = as_user(ADMIN), _cohort(setup)
    _grow(setup, ["g1", "g2", "g2", "g2"])
    numbers = lambda kind="midterm": [r["number"] for r in exam_rooms(client, setup["course"], kind)]
    add = f"/api/v1/cohorts/{cohort}/exams/midterm/rooms"
    assert client.post(add, headers=as_user(STUDENT)).status_code == 403
    planned = (datetime.now(UTC) + timedelta(days=3)).isoformat()
    client.put(f"/api/v1/cohorts/{cohort}/exams/midterm/start", json={"starts_at": planned}, headers=admin)
    assert client.post(add, headers=as_user(INSTRUCTOR)).status_code == 204
    assert numbers() == [1, 2, 3] and numbers("final") == [1, 2]
    with SessionLocal() as s:  # the new one has the class's planned time too
        assert len(set(s.scalars(select(ExamRoom.starts_at).where(ExamRoom.cohort_id == cohort, ExamRoom.kind == "midterm")))) == 1
    for kind in ("midterm", "final"):
        _seat_all(client, setup, kind)
    assert sorted(len(r["students"]) for r in exam_rooms(client, setup["course"], "final")) == [3, 3]
    assert sum(len(r["students"]) for r in exam_rooms(client, setup["course"], "midterm")) == 6

    # deleting one frees its students, and the next one added takes its number
    two = exam_rooms(client, setup["course"], "midterm")[1]
    assert client.delete(f"/api/v1/exam-rooms/{two['id']}", headers=admin).status_code == 204
    assert numbers() == [1, 3]
    board = client.get(f"/api/v1/courses/{setup['course']}/exams/midterm", headers=admin).json()["classes"][0]
    assert len(board["unseated"]) == len(two["students"]) > 0
    client.post(add, headers=admin)
    assert numbers() == [1, 2, 3]
    # not one whose exam has started, and never the last one
    one, two, three = exam_rooms(client, setup["course"], "midterm")
    client.post(f"/api/v1/exam-rooms/{one['id']}/start", headers=admin)
    assert client.delete(f"/api/v1/exam-rooms/{one['id']}", headers=admin).status_code == 409
    client.post(f"/api/v1/exam-rooms/{one['id']}/reset", headers=admin)
    assert [client.delete(f"/api/v1/exam-rooms/{r['id']}", headers=admin).status_code for r in (one, two, three)] == [204, 204, 409]
    assert numbers() == [3]


def test_each_exam_group_is_started_and_ended_by_its_supervisors(client, setup):
    admin = as_user(ADMIN)
    first, second = (as_user(e) for e in setup["judge_emails"])
    one, two = exam_rooms(client, setup["course"], "midterm")
    url = f"/api/v1/exam-rooms/{one['id']}"
    status = lambda: [r["status"] for r in exam_rooms(client, setup["course"], "midterm")]
    sit(client, setup, "midterm", setup["judges"], students=("e1",))
    sit(client, setup, "midterm", [setup["instructor"]], room=2, students=("e2",))
    client.patch(f"/api/v1/exam-rooms/{two['id']}", json={"place": " 52-205 "}, headers=admin)
    # the planned time alone starts nothing
    past = (datetime.now(UTC) - timedelta(hours=1)).isoformat()
    client.put(f"/api/v1/cohorts/{_cohort(setup)}/exams/midterm/start", json={"starts_at": past}, headers=admin)
    assert status() == ["waiting", "waiting"]
    assert client.post(f"{url}/end", headers=first).status_code == 409
    for step in ("start", "end", "resume", "reset"):  # the other group's supervisor has no say here
        assert client.post(f"{url}/{step}", headers=as_user(INSTRUCTOR)).status_code == 403
        assert client.post(f"{url}/{step}", headers=as_user(STUDENT)).status_code == 403
    # one of the two presses start; the other pressing it as well changes nothing, and everyone sees who did
    assert client.post(f"{url}/start", headers=first).status_code == 204
    began = exam_rooms(client, setup["course"], "midterm")[0]
    assert client.post(f"{url}/start", headers=second).status_code == 204
    board = client.get(f"/api/v1/courses/{setup['course']}/exams/midterm", headers=as_user(INSTRUCTOR)).json()
    seen = board["classes"][0]["rooms"][0]
    assert seen["started_by"]["id"] == setup["judges"][0] and seen["started_at"] == began["started_at"]
    assert status() == ["running", "waiting"]
    assert client.post(f"{url}/end", headers=second).status_code == 204
    assert status() == ["ended", "waiting"]
    client.post(f"{url}/resume", headers=first)
    assert status() == ["running", "waiting"]

    # nobody supervises two groups
    r = client.put(f"/api/v1/exam-rooms/{two['id']}/committee", json={"instructor_ids": setup["judges"][:1]}, headers=admin)
    assert r.status_code == 409 and "กลุ่ม 1" in r.json()["detail"]
    mine = next(m for m in client.get("/api/v1/me/exams", headers=as_user(OTHER_STUDENT)).json()
                if m["enrollment_id"] == setup["e2"])
    assert [(r["kind"], r["number"], r["place"], r["status"]) for r in mine["rooms"]] == [("midterm", 2, "52-205", "waiting")]
    # a group of another exam is refused
    final = exam_rooms(client, setup["course"], "final")[0]["id"]
    assert client.put(f"/api/v1/exams/midterm/seats/{setup['e1']}", json={"room_id": final}, headers=admin).status_code == 422


def test_only_committee_evaluates_and_scores_are_checked(client, setup):
    sit(client, setup, "midterm", setup["judges"][:1])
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

    half = {"scores": [{"item_id": i["id"], "score": i["max_score"]} for i in items[:30]]}
    draft = client.put(url, json=half, headers=as_user(judge)).json()
    assert draft["status"] == "draft" and draft["scored_items"] == 30
    r = client.post(f"{url}/submit", headers=as_user(judge))
    assert r.status_code == 422 and "35 ข้อ" in r.json()["detail"]

    # saving again replaces the scores (no duplicate rows)
    full = {"scores": [{"item_id": i["id"], "score": i["max_score"] - (0.5 if i["max_score"] >= 2 else 0)} for i in items],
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
    sit(client, setup, "midterm", setup["judges"])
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
    room = board["classes"][0]["rooms"][0]
    student = next(s for s in room["students"] if s["enrollment_id"] == setup["e2"])
    assert room["i_am_committee"] and student["can_evaluate"]
    assert student["my_status"] == "submitted" and student["submitted_count"] == 2


def _cohort(setup):
    with SessionLocal() as s:
        return s.get(Enrollment, uuid.UUID(setup["e1"])).cohort_id


def test_instructors_keep_their_own_phrases(client, setup):
    url, me, other = "/api/v1/comment-phrases", as_user(INSTRUCTOR), as_user(setup["judge_emails"][0])
    phrase = {"criterion": "ทักษะการใช้กระดาน", "tone": "improve", "text": f"ยืนบังกระดาน {uuid.uuid4().hex[:6]}"}
    assert client.post(url, json=phrase, headers=as_user(STUDENT)).status_code == 403
    assert client.post(url, json={**phrase, "tone": "bad"}, headers=me).status_code == 422
    made = client.post(url, json=phrase, headers=me)
    assert made.status_code == 201
    again = client.post(url, json={**phrase, "tone": "fair"}, headers=me).json()
    assert again["id"] == made.json()["id"] and again["tone"] == "fair"  # no second copy
    assert again in client.get(url, headers=me).json() and client.get(url, headers=other).json() == []
    assert client.delete(f"{url}/{again['id']}", headers=other).status_code == 404
    assert client.delete(f"{url}/{again['id']}", headers=me).status_code == 204
    assert again not in client.get(url, headers=me).json()


def test_instructor_makes_pairs(client, setup):
    pairs = f"/api/v1/cohorts/{_cohort(setup)}/pairs"
    both = {"enrollment_ids": [setup["e1"], setup["e2"]]}
    room = sit(client, setup, "final", setup["judges"][:1], students=("e1",))
    assert client.post(pairs, json=both, headers=as_user(STUDENT)).status_code == 403
    assert client.post(pairs, json={"enrollment_ids": [setup["e1"]] * 2}, headers=as_user(INSTRUCTOR)).status_code == 422
    assert client.post(pairs, json=both, headers=as_user(INSTRUCTOR)).status_code == 204
    assert client.post(pairs, json=both, headers=as_user(INSTRUCTOR)).status_code == 409
    # a pair sits together: the partner followed into the room, and both move
    judge = as_user(setup["judge_emails"][0])
    view = client.get(f"/api/v1/evaluations/final/{setup['e2']}", headers=judge).json()
    assert view["final_team"] == 1 and [p["full_name"] for p in view["teammates"]] == ["นักศึกษา หนึ่ง"]
    two = exam_rooms(client, setup["course"], "final")[1]["id"]
    client.put(f"/api/v1/exams/final/seats/{setup['e1']}", json={"room_id": two}, headers=as_user(ADMIN))
    rooms = exam_rooms(client, setup["course"], "final")
    assert rooms[0]["id"] == room and [len(r["students"]) for r in rooms] == [0, 2]
    # students cannot pair themselves in a year the instructors do it
    r = client.put("/api/v1/me/pair-request", json={"enrollment_id": setup["e1"], "partner_id": setup["e2"]}, headers=as_user(STUDENT))
    assert r.status_code == 409
    assert client.delete(f"{pairs}/1", headers=as_user(INSTRUCTOR)).status_code == 204
    assert {s["final_team"] for s in exam_rooms(client, setup["course"], "final")[1]["students"]} == {None}


def test_what_an_instructor_types_often(client, setup):
    sit(client, setup, "midterm", setup["judges"])
    url = "/api/v1/comment-phrases/frequent"
    judge, other = (as_user(j) for j in setup["judge_emails"])
    board = _rubric(client)["criteria"][5]["title"]

    def write(student, text):
        r = client.put(f"/api/v1/evaluations/midterm/{setup[student]}", headers=judge,
                       json={"scores": [], "comment": None, "criterion_comments": {"6": text}})
        assert r.status_code == 200, r.json()
    assert client.get(url, headers=as_user(STUDENT)).status_code == 403
    write("e1", "ยืนบังกระดาน\nยืนบังกระดาน\nลายมือดี")
    assert client.get(url, headers=judge).json() == []  # twice for one student is still once
    write("e2", " ยืนบัง  กระดาน \nยืนบังกระดาน\nพูดชัด")
    assert client.get(url, headers=judge).json() == [{"criterion": board, "texts": ["ยืนบังกระดาน"]}]
    assert client.get(url, headers=other).json() == []


def test_order_of_an_exam_group(client, setup):
    _grow(setup, ["g1", "g1", "g2"])
    staff = as_user(INSTRUCTOR)
    with SessionLocal() as s:
        ids = [str(i) for i in s.scalars(select(Enrollment.id).where(Enrollment.cohort_id == _cohort(setup)).order_by(Enrollment.seq))]
    rooms = {kind: exam_rooms(client, setup["course"], kind) for kind in ("midterm", "final")}
    for kind in rooms:
        for i in ids[:4]:
            client.put(f"/api/v1/exams/{kind}/seats/{i}", json={"room_id": rooms[kind][0]["id"]}, headers=staff)

    def orders(kind, room=0):
        found = {s["enrollment_id"]: s["order"] for s in exam_rooms(client, setup["course"], kind)[room]["students"]}
        return [found.get(i, "-") for i in ids]
    url = f"/api/v1/exam-rooms/{rooms['midterm'][0]['id']}/order"
    assert orders("midterm") == [None] * 4 + ["-"]
    assert client.put(url, json={"enrollment_ids": ids[:1]}, headers=as_user(STUDENT)).status_code == 403
    assert client.put(url, json={"enrollment_ids": ids}, headers=staff).status_code == 409  # one is not in the group
    assert client.put(url, json={"enrollment_ids": [ids[2], ids[0], ids[1]]}, headers=staff).status_code == 204
    assert orders("midterm") == [2, 3, 1, None, "-"]
    mine = next(m for m in client.get("/api/v1/me/exams", headers=as_user(STUDENT)).json() if m["enrollment_id"] == ids[0])
    assert {r["kind"]: r["order"] for r in mine["rooms"]} == {"midterm": 2, "final": None}
    # leaving closes the gap; the new group has not drawn yet; pressing the same group again changes nothing
    client.put(f"/api/v1/exams/midterm/seats/{ids[2]}", json={"room_id": rooms["midterm"][1]["id"]}, headers=staff)
    client.put(f"/api/v1/exams/midterm/seats/{ids[1]}", json={"room_id": rooms["midterm"][0]["id"]}, headers=staff)
    assert orders("midterm") == [1, 2, "-", None, "-"] and orders("midterm", 1)[2] is None

    # the final: a pair has one place
    pairs, order = f"/api/v1/cohorts/{_cohort(setup)}/pairs", f"/api/v1/exam-rooms/{rooms['final'][0]['id']}/order"
    client.post(pairs, json={"enrollment_ids": [ids[0], ids[3]]}, headers=staff)
    client.put(order, json={"enrollment_ids": [ids[1], ids[3], ids[2]]}, headers=staff)
    assert orders("final") == [2, 1, 3, 2, "-"]
    client.post(pairs, json={"enrollment_ids": [ids[2], ids[4]]}, headers=staff)  # the partner joins them, place and all
    assert orders("final") == [2, 1, 3, 2, 3]
    client.delete(f"{pairs}/1", headers=staff)
    assert orders("final") == [None, 1, 2, None, 2]
    assert client.put(order, json={"enrollment_ids": []}, headers=staff).status_code == 204
    assert orders("final") == [None] * 5
    client.post(f"/api/v1/exam-rooms/{rooms['final'][0]['id']}/start", headers=as_user(ADMIN))
    assert client.put(order, json={"enrollment_ids": ids[:1]}, headers=staff).status_code == 409


def test_calling_the_queue(client, setup):
    _grow(setup, ["g1", "g1", "g2"])
    staff, judge = as_user(INSTRUCTOR), as_user(setup["judge_emails"][0])
    with SessionLocal() as s:
        ids = [str(i) for i in s.scalars(select(Enrollment.id).where(Enrollment.cohort_id == _cohort(setup)).order_by(Enrollment.seq))]
    client.post(f"/api/v1/cohorts/{_cohort(setup)}/pairs", json={"enrollment_ids": [ids[0], ids[3]]}, headers=staff)
    room = sit(client, setup, "final", setup["judges"][:1])  # both of the pair, and the second student
    client.put(f"/api/v1/exams/final/seats/{ids[2]}", json={"room_id": room}, headers=staff)
    client.put(f"/api/v1/exam-rooms/{room}/order", json={"enrollment_ids": [ids[2]]}, headers=staff)
    url = f"/api/v1/exam-rooms/{room}"

    def board():
        r = exam_rooms(client, setup["course"], "final")[0]
        orders = {s["enrollment_id"]: s["order"] for s in r["students"]}
        return r["now_order"], [orders.get(i) for i in ids]

    def mine():
        m = next(m for m in client.get("/api/v1/me/exams", headers=as_user(STUDENT)).json() if m["enrollment_id"] == ids[0])
        return next(r for r in m["rooms"] if r["kind"] == "final")

    def call(i, who=judge):
        return client.put(f"{url}/call", json={"enrollment_id": i}, headers=who).status_code
    assert call(ids[2]) == 409  # not started
    assert client.post(f"{url}/start", headers=judge).status_code == 204
    assert board() == (None, [2, 3, 1, 2, None])  # who drew nothing follows in class order, the pair together
    assert (mine()["order"], mine()["now_order"], [len(q["names"]) for q in mine()["queue"]]) == (2, None, [1, 2, 1])
    assert call(ids[2], staff) == 403 and call(ids[2], as_user(STUDENT)) == 403  # its supervisors only
    assert call(ids[4]) == 409  # not in this group
    assert call(ids[2]) == 204 and board()[0] == 1
    assert call(ids[3]) == call(ids[3]) == 204  # pressed twice: still the same turn
    assert board()[0] == mine()["now_order"] == 2
    # someone who taught leaves: the places move up and so does the turn; a late one comes last
    client.put(f"/api/v1/exams/final/seats/{ids[2]}", json={"room_id": None}, headers=staff)
    assert board() == (1, [1, 2, None, 1, None])
    client.put(f"/api/v1/exams/final/seats/{ids[4]}", json={"room_id": room}, headers=staff)
    assert call(ids[1]) == 204 and board() == (2, [1, 2, None, 1, 3])
    assert call(None) == 204 and board()[0] is None
    call(ids[0])
    client.post(f"{url}/end", headers=judge)
    assert call(ids[1]) == 409
    client.post(f"{url}/reset", headers=judge)
    assert board() == (None, [1, 2, None, 1, 3])


def test_pairs_by_midterm_score(client, setup):
    _grow(setup, ["g1", "g1", "g2"])  # five in the class
    url, staff = f"/api/v1/cohorts/{_cohort(setup)}/pairs/by-score", as_user(INSTRUCTOR)
    mode = f"/api/v1/courses/{setup['course']}/pair-mode"
    assert client.put(mode, json={"mode": "score"}, headers=staff).status_code == 204
    me = next(m for m in client.get("/api/v1/me/exams", headers=as_user(STUDENT)).json() if m["enrollment_id"] == setup["e1"])
    assert me["pair_mode"] == "instructor"  # a student is not told that scores decide
    assert client.get(url, headers=as_user(STUDENT)).status_code == 403
    assert client.post(url, headers=staff).status_code == 409  # nobody has a score yet

    rubric = _rubric(client)
    item = rubric["criteria"][0]["items"][0]["id"]
    with SessionLocal() as s:
        ids = list(s.scalars(select(Enrollment.id).where(Enrollment.cohort_id == _cohort(setup)).order_by(Enrollment.seq)))

        def give(n, score, judge=0, status=EvaluationStatus.submitted):
            s.add(Evaluation(kind=ExamKind.midterm, enrollment_id=ids[n], evaluator_id=uuid.UUID(setup["judges"][judge]),
                             rubric_id=uuid.UUID(rubric["id"]), status=status, submitted_at=datetime.now(UTC),
                             scores=[EvaluationScore(item_id=uuid.UUID(item), score=score)]))
            s.commit()
        give(0, 1)
        give(0, 2, judge=1)  # 1.5 on average
        give(1, 3)
        give(2, 0)
        give(3, 2)
        give(4, 3, status=EvaluationStatus.draft)  # a draft is no score

        def suggested():
            r = client.get(url, headers=staff).json()
            at = {str(i): n for n, i in enumerate(ids)}
            return [[(at[p["enrollment_id"]], p["score"]) for p in pair] for pair in r["pairs"]], [at[p["enrollment_id"]] for p in r["waiting"]]
        assert suggested() == ([[(1, 3), (2, 0)], [(3, 2), (0, 1.5)]], [4])
        s.scalar(select(Evaluation).where(Evaluation.enrollment_id == ids[4])).status = EvaluationStatus.submitted
        s.commit()
    # everyone has a score and the class is odd: the ones in the middle are a three
    assert suggested() == ([[(1, 3), (2, 0)], [(4, 3), (0, 1.5), (3, 2)]], [])
    assert client.post(url, headers=staff).status_code == 204
    with SessionLocal() as s:
        assert [s.get(Enrollment, i).final_team for i in ids] == [2, 1, 1, 2, 2]
    assert suggested() == ([], []) and client.post(url, headers=staff).status_code == 409


def test_student_fills_in_what_they_will_teach(client, setup):
    room = sit(client, setup, "midterm", setup["judges"][:1])
    mine, judge = f"/api/v1/me/exams/{setup['e1']}/midterm", as_user(setup["judge_emails"][0])
    view = f"/api/v1/evaluations/midterm/{setup['e1']}"
    body = {"subject": " วิทยาการคำนวณ ม.4 ", "topic": "ตัวแปรใน Python"}
    assert client.get(view, headers=judge).json()["topic"] is None
    # nothing to fill in until the instructor opens it
    assert client.put(mine, json=body, headers=as_user(STUDENT)).status_code == 409
    opening = f"/api/v1/cohorts/{_cohort(setup)}/exams/midterm/entries"
    assert client.put(opening, json={"open": True}, headers=as_user(STUDENT)).status_code == 403
    assert client.put(opening, json={"open": True}, headers=as_user(INSTRUCTOR)).status_code == 204
    assert client.put(mine, json=body, headers=as_user(OTHER_STUDENT)).status_code == 404
    assert client.put(mine, json={**body, "topic": "  "}, headers=as_user(STUDENT)).status_code == 422
    assert client.put(mine, json=body, headers=as_user(STUDENT)).status_code == 200
    # changing it updates the same entry; the evaluator reads it, and saving scores leaves it alone
    client.put(mine, json={**body, "topic": "ลูปใน Python"}, headers=as_user(STUDENT))
    client.put(view, json={"scores": []}, headers=judge)
    seen = client.get(view, headers=judge).json()
    assert (seen["subject"], seen["topic"]) == ("วิทยาการคำนวณ ม.4", "ลูปใน Python")
    assert client.get(f"/api/v1/evaluations/midterm/{setup['e2']}", headers=judge).json()["topic"] is None
    # it can be deleted and sent again before the exam day, but not while it is closed
    assert client.delete(mine, headers=as_user(OTHER_STUDENT)).status_code == 404
    assert client.delete(mine, headers=as_user(STUDENT)).json()["topic"] is None
    start = f"/api/v1/cohorts/{_cohort(setup)}/exams/midterm/start"
    def starts(**ago):
        client.put(start, json={"starts_at": (datetime.now(UTC) - timedelta(**ago)).isoformat()}, headers=as_user(ADMIN))
    starts(days=-2)
    assert client.put(mine, json=body, headers=as_user(STUDENT)).json()["can_edit"]
    client.put(opening, json={"open": False}, headers=as_user(ADMIN))
    assert client.delete(mine, headers=as_user(STUDENT)).status_code == 409
    client.put(opening, json={"open": True}, headers=as_user(ADMIN))
    # on the day what was sent is fixed; the other student, who sent nothing, still can until the room ends
    starts(minutes=0)
    assert client.put(mine, json=body, headers=as_user(STUDENT)).status_code == 409
    assert client.delete(mine, headers=as_user(STUDENT)).status_code == 409
    late = f"/api/v1/me/exams/{setup['e2']}/midterm"
    for step in ("start", "end"):
        assert client.post(f"/api/v1/exam-rooms/{room}/{step}", headers=as_user(ADMIN)).status_code == 204
    assert client.put(late, json=body, headers=as_user(OTHER_STUDENT)).status_code == 409
    # starting over opens it again for them; seats stay
    assert client.post(f"/api/v1/exam-rooms/{room}/reset", headers=as_user(ADMIN)).status_code == 204
    rooms = exam_rooms(client, setup["course"], "midterm")
    assert [r["status"] for r in rooms] == ["waiting", "waiting"] and len(rooms[0]["students"]) == 2
    starts(minutes=0)
    assert client.put(late, json=body, headers=as_user(OTHER_STUDENT)).status_code == 200
    entries = next(m for m in client.get("/api/v1/me/exams", headers=as_user(STUDENT)).json()
                   if m["enrollment_id"] == setup["e1"])["entries"]
    assert [(e["kind"], e["topic"], e["open"], e["can_edit"]) for e in entries] == [
        ("midterm", "ตัวแปรใน Python", True, False), ("final", None, False, False)]


def test_students_choose_each_other(client, setup):
    one, two = as_user(STUDENT), as_user(OTHER_STUDENT)
    mode = f"/api/v1/courses/{setup['course']}/pair-mode"
    assert client.put(mode, json={"mode": "student"}, headers=one).status_code == 403
    assert client.put(mode, json={"mode": "student"}, headers=as_user(INSTRUCTOR)).status_code == 204

    def mine(who, enrollment):
        return next(m for m in client.get("/api/v1/me/exams", headers=who).json() if m["enrollment_id"] == enrollment)
    ask = {"enrollment_id": setup["e1"], "partner_id": setup["e2"]}
    assert client.put("/api/v1/me/pair-request", json=ask, headers=two).status_code == 404  # not their enrollment
    assert client.put("/api/v1/me/pair-request", json={**ask, "partner_id": setup["e1"]}, headers=one).status_code == 422
    assert client.put("/api/v1/me/pair-request", json=ask, headers=one).status_code == 204
    # asking is not pairing: the other one has to agree
    assert mine(one, setup["e1"])["team"] is None and mine(one, setup["e1"])["asked"]["enrollment_id"] == setup["e2"]
    assert [p["enrollment_id"] for p in mine(two, setup["e2"])["incoming"]] == [setup["e1"]]
    request = f"/api/v1/me/pair-request/{setup['e1']}"
    assert client.delete(request, headers=two).status_code == 204  # turned down
    assert mine(one, setup["e1"])["asked"] is None and mine(two, setup["e2"])["incoming"] == []

    client.put("/api/v1/me/pair-request", json=ask, headers=one)
    # a look at another way of pairing does not lose the request
    for m in ("score", "student"):
        assert client.put(mode, json={"mode": m}, headers=as_user(INSTRUCTOR)).status_code == 204
    assert mine(one, setup["e1"])["asked"]["enrollment_id"] == setup["e2"]
    back = {"enrollment_id": setup["e2"], "partner_id": setup["e1"]}
    assert client.put("/api/v1/me/pair-request", json=back, headers=two).status_code == 204
    seen = mine(one, setup["e1"])
    assert seen["team"] == 1 and [p["enrollment_id"] for p in seen["partners"]] == [setup["e2"]] and seen["candidates"] == []
    assert client.put("/api/v1/me/pair-request", json=back, headers=two).status_code == 409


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
    sit(client, setup, "midterm", setup["judges"])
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
    sit(client, setup, "final", setup["judges"])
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
        ids, courses = {}, {}
        for semester, total in ((1, 85), (2, 42)):
            course = Course(code=f"S{tag}{semester}", name=f"ฝึกสอนซ้ำชื่อ {tag}", academic_year=2569, semester=semester)
            cohort = Cohort(course=course, name="CED-SAME")
            group = StudentGroup(cohort=cohort, number=1)
            enrollment = Enrollment(cohort=cohort, student=student, group=group, seq=1)
            s.add_all([course, cohort, group, enrollment])
            s.flush()
            courses[semester] = str(course.id)
            ids[semester] = (str(enrollment.id), str(group.id), total)
        s.commit()
        judge_email = judge.email
        judge_id = str(judge.id)

    items = [i for c in _rubric(client)["criteria"] for i in c["items"]]
    for semester in (2, 1):  # the later term first, so list order cannot pair them
        enrollment, _, total = ids[semester]
        sit(client, {"course": courses[semester], "e": enrollment}, "midterm", [judge_id], students=("e",))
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
    room = sit(client, setup, "midterm", setup["judges"][:1])
    committee = f"/api/v1/exam-rooms/{room}/committee"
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


def test_changing_room_keeps_scores_but_not_the_committee_count(client, setup):
    admin = as_user(ADMIN)
    room = sit(client, setup, "midterm", setup["judges"])
    items = [i for c in _rubric(client)["criteria"] for i in c["items"]]
    url = f"/api/v1/evaluations/midterm/{setup['e1']}"
    for judge in setup["judge_emails"]:
        client.put(url, json={"scores": [{"item_id": i["id"], "score": i["max_score"]} for i in items]}, headers=as_user(judge))
        assert client.post(f"{url}/submit", headers=as_user(judge)).status_code == 200

    def counts():
        found = next(s for r in exam_rooms(client, setup["course"], "midterm") for s in r["students"]
                     if s["enrollment_id"] == setup["e1"])
        return found["submitted_count"], found["former_count"], found["committee_count"]
    assert counts() == (2, 0, 2)
    # one judge moves to the other room, and so does the student
    client.put(f"/api/v1/exam-rooms/{room}/committee", json={"instructor_ids": setup["judges"][1:]}, headers=admin)
    sit(client, setup, "midterm", setup["judges"][:1], room=2, students=("e1",))
    assert counts() == (2, 1, 1)
    progress = client.get(f"/api/v1/courses/{setup['course']}/progress", headers=admin).json()
    midterm = next(p for p in progress["students"] if p["enrollment_id"] == setup["e1"])["midterm"]
    assert (midterm["submitted"], midterm["former"], midterm["committee"], midterm["average_total"]) == (2, 1, 1, 100)
    # changing practice group does not touch the exam room; a student with scores stays in the class
    with SessionLocal() as s:
        e = s.get(Enrollment, uuid.UUID(setup["e1"]))
        move = f"/api/v1/cohorts/{e.cohort_id}/students/{e.student_id}"
    assert client.patch(move, json={"group_id": setup["g2"]}, headers=admin).status_code == 204
    assert counts() == (2, 1, 1)
    r = client.delete(move, headers=admin)
    assert r.status_code == 409 and "ผลประเมินสอบ" in r.json()["detail"]
