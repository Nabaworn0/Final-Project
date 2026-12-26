"""Part 5: course progress and the evaluator comparison."""

from tests.conftest import INSTRUCTOR, OTHER_STUDENT, STUDENT, as_user
from tests.test_evaluations import _rubric, setup, sit  # noqa: F401  (fixture)


def _submit(client, kind, enrollment, judge, items, minus):
    url = f"/api/v1/evaluations/{kind}/{enrollment}"
    scores = [{"item_id": i["id"], "score": max(0, i["max_score"] - minus)} for i in items]
    assert client.put(url, json={"scores": scores}, headers=as_user(judge)).status_code == 200
    assert client.post(f"{url}/submit", headers=as_user(judge)).status_code == 200


def test_progress_and_evaluator_comparison(client, setup):  # noqa: F811
    judges = setup["judge_emails"]
    sit(client, setup, "midterm", setup["judges"])
    items = [i for c in _rubric(client)["criteria"] for i in c["items"]]
    _submit(client, "midterm", setup["e1"], judges[0], items, 0)    # 100
    _submit(client, "midterm", setup["e1"], judges[1], items, 0.5)  # 100 - 0.5 x 65 = 67.5
    _submit(client, "midterm", setup["e2"], judges[0], items, 0)    # 100
    _submit(client, "midterm", setup["e2"], judges[1], items, 0)    # 100
    # a draft does not count anywhere
    sit(client, setup, "final", setup["judges"][:1])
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


def test_practice_results_for_the_group_instructor(client, setup):  # noqa: F811
    from datetime import UTC, datetime, timedelta

    from sqlalchemy import select

    from app.db import SessionLocal
    from app.models import AlignmentResult, AnalysisJob, JobStatus, TeachingSession, Transcript, User

    def stages(*levels):
        return [{"code": c, "planned_min": m, "actual_min": 0, "alignment": a, "taught": ["ลับ"], "missing": [], "comment": "ลับ"}
                for c, m, a in zip("MIAP", (1, 5, None, 5), levels, strict=True)]
    with SessionLocal() as s:
        student = s.scalar(select(User.id).where(User.email == STUDENT))
        now = datetime.now(UTC) + timedelta(days=1)  # after whatever the student has already
        first = TeachingSession(student_id=student, title="ลับ", youtube_url="u", youtube_id="x", created_at=now)
        second = TeachingSession(student_id=student, title="ลับ", youtube_url="u", youtube_id="y", created_at=now + timedelta(days=1))
        s.add_all([first, second])
        s.flush()
        # the second was analysed twice: the later analysis counts
        for ts, levels, at in ((first, ("low", "none", "none", "none"), 0), (second, ("none",) * 4, 1), (second, ("high", "medium", "low", "none"), 2)):
            job = AnalysisJob(session_id=ts.id, status=JobStatus.done, engine="t", created_at=now + timedelta(minutes=at))
            s.add(job)
            s.flush()
            s.add_all([
                Transcript(job_id=job.id, engine="t", duration_s=180, processing_s=1, segments=[
                    {"start": 0, "end": 60, "text": "ลับ"}, {"start": 60, "end": 180, "text": "ลับ"}]),
                AlignmentResult(job_id=job.id, model="t", processing_s=1, segment_stages=["M", "I"], stages=stages(*levels))])
        ids = [first.id, second.id]
        s.commit()

    url = f"/api/v1/courses/{setup['course']}/practice-activity"
    try:
        r = client.get(url, headers=as_user(INSTRUCTOR))
        rows = {x["enrollment_id"]: x for x in r.json()}
        results = rows[setup["e1"]]["results"][-2:]
        assert [[p["alignment"] for p in x["stages"]] for x in results] == [["low", "none", "none", "none"], ["high", "medium", "low", "none"]]
        assert [p["timing"] for p in results[1]["stages"]] == ["on_time", "under", "no_plan", "missing"]
        assert "ลับ" not in r.text  # no title, transcript or comments
        # another instructor sees counts only; the student sees the same as their instructor
        other = {x["enrollment_id"]: x for x in client.get(url, headers=as_user(setup["judge_emails"][0])).json()}
        assert other[setup["e1"]]["results"] == [] and other[setup["e1"]]["analyzed"] >= 2
        assert client.get("/api/v1/me/practice-results", headers=as_user(STUDENT)).json()[-2:] == results
        assert client.get("/api/v1/me/practice-results", headers=as_user(INSTRUCTOR)).status_code == 403
    finally:
        with SessionLocal() as s:
            for i in ids:
                s.delete(s.get(TeachingSession, i))
            s.commit()
