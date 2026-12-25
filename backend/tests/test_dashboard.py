"""Part 5: course progress and the evaluator comparison."""

from tests.conftest import INSTRUCTOR, OTHER_STUDENT, STUDENT, as_user
from tests.test_evaluations import _rubric, setup  # noqa: F401  (fixture)


def _submit(client, kind, enrollment, judge, items, minus):
    url = f"/api/v1/evaluations/{kind}/{enrollment}"
    scores = [{"item_id": i["id"], "score": max(0, i["max_score"] - minus)} for i in items]
    assert client.put(url, json={"scores": scores}, headers=as_user(judge)).status_code == 200
    assert client.post(f"{url}/submit", headers=as_user(judge)).status_code == 200


def test_progress_and_evaluator_comparison(client, setup):  # noqa: F811
    judges = setup["judge_emails"]
    client.put(f"/api/v1/groups/{setup['g1']}/committee/midterm", json={"instructor_ids": setup["judges"]},
               headers=as_user(INSTRUCTOR))
    items = [i for c in _rubric(client)["criteria"] for i in c["items"]]
    _submit(client, "midterm", setup["e1"], judges[0], items, 0)    # 100
    _submit(client, "midterm", setup["e1"], judges[1], items, 0.5)  # 100 - 0.5 x 65 = 67.5
    _submit(client, "midterm", setup["e2"], judges[0], items, 0)    # 100
    _submit(client, "midterm", setup["e2"], judges[1], items, 0)    # 100
    # a draft does not count anywhere
    client.put(f"/api/v1/groups/{setup['g1']}/committee/final", json={"instructor_ids": setup["judges"][:1]},
               headers=as_user(INSTRUCTOR))
    client.put(f"/api/v1/evaluations/final/{setup['e1']}", json={"scores": []}, headers=as_user(judges[0]))
    client.put(f"/api/v1/weekly-feedback/{setup['e1']}/2", json={"comment": "สัปดาห์สอง"}, headers=as_user(INSTRUCTOR))
    client.put(f"/api/v1/weekly-feedback/{setup['e1']}/1", json={"comment": "สัปดาห์หนึ่ง"}, headers=as_user(INSTRUCTOR))

    # every instructor sees the whole course, including one who supervises no group of it
    r = client.get(f"/api/v1/courses/{setup['course']}/progress", headers=as_user(judges[0]))
    assert r.status_code == 200
    rows = {s["enrollment_id"]: s for s in r.json()["students"]}
    first = rows[setup["e1"]]
    assert first["feedback_weeks"] == [1, 2] and first["latest_feedback"]["week"] == 2
    assert first["midterm"]["submitted"] == 2 and first["midterm"]["committee"] == 2
    assert first["midterm"]["average_total"] == 83.75 and len(first["midterm"]["criteria"]) == 12
    assert first["final"] == {"submitted": 0, "former": 0, "committee": 1, "average_total": None, "criteria": []}
    for who in (STUDENT, OTHER_STUDENT):
        assert client.get(f"/api/v1/courses/{setup['course']}/progress", headers=as_user(who)).status_code == 403

    cmp = client.get(f"/api/v1/courses/{setup['course']}/evaluator-comparison/midterm",
                     headers=as_user(INSTRUCTOR)).json()
    assert cmp["threshold"] == 10
    students = {s["enrollment_id"]: s for s in cmp["students"]}
    assert students[setup["e1"]]["spread"] == 32.5 and students[setup["e1"]]["flagged"]
    assert students[setup["e2"]]["spread"] == 0 and not students[setup["e2"]]["flagged"]
    tendency = {t["evaluator"]["id"]: t for t in cmp["evaluators"]}
    strict, lenient = tendency[setup["judges"][1]], tendency[setup["judges"][0]]
    assert strict["evaluated"] == 2 and strict["mean_total"] == 83.75
    assert strict["mean_difference"] == -8.12 or strict["mean_difference"] == -8.13  # (-16.25 + 0) / 2
    assert lenient["mean_difference"] in (8.12, 8.13)
    empty = client.get(f"/api/v1/courses/{setup['course']}/evaluator-comparison/final", headers=as_user(INSTRUCTOR))
    assert empty.json()["students"] == [] and empty.json()["evaluators"] == []


def test_practice_activity_counts_plans_and_practice_without_showing_them(client, setup):  # noqa: F811
    import uuid as _uuid

    from sqlalchemy import select as _select

    from app.db import SessionLocal
    from app.models import AnalysisJob, JobStatus, TeachingSession, User

    url = f"/api/v1/courses/{setup['course']}/practice-activity"
    assert client.get(url, headers=as_user(STUDENT)).status_code == 403
    before = {r["enrollment_id"]: r for r in client.get(url, headers=as_user(INSTRUCTOR)).json()}
    assert set(before) == {setup["e1"], setup["e2"]}
    assert before[setup["e1"]]["cohort"] == "CED-TEST" and before[setup["e1"]]["group_number"] == 1

    title = f"ซ้อมลับ {_uuid.uuid4().hex[:6]}"
    with SessionLocal() as s:
        student = s.scalar(_select(User).where(User.email == STUDENT))
        done = TeachingSession(student_id=student.id, title=title, youtube_url="https://youtu.be/x", youtube_id="x")
        pending = TeachingSession(student_id=student.id, title=title, youtube_url="https://youtu.be/y", youtube_id="y")
        s.add_all([done, pending])
        s.flush()
        s.add_all([AnalysisJob(session_id=done.id, status=JobStatus.done, engine="t"),
                   AnalysisJob(session_id=done.id, status=JobStatus.failed, engine="t"),
                   AnalysisJob(session_id=pending.id, status=JobStatus.queued, engine="t")])
        s.commit()

    r = client.get(url, headers=as_user(INSTRUCTOR))
    after = {row["enrollment_id"]: row for row in r.json()}
    assert after[setup["e1"]]["sessions"] == before[setup["e1"]]["sessions"] + 2
    assert after[setup["e1"]]["analyzed"] == before[setup["e1"]]["analyzed"] + 1
    assert after[setup["e1"]]["last_practice_at"] is not None
    assert after[setup["e2"]]["sessions"] == before[setup["e2"]]["sessions"]
    assert title not in r.text  # counts only: clip titles stay the student's own
