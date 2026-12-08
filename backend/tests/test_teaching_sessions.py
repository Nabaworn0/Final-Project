import subprocess
import uuid

import numpy as np
import pytest

from app import worker
from app.db import SessionLocal
from app.models import AnalysisJob, JobStatus
from app.services import asr, pipeline
from app.services.youtube import DownloadError, youtube_id
from tests.conftest import ADMIN, INSTRUCTOR, OTHER_STUDENT, STUDENT, as_user

URL = "https://www.youtube.com/watch?v=uD12yFKQui8"


@pytest.fixture
def queued(monkeypatch):
    """Record jobs instead of sending them to Redis."""
    jobs: list = []
    monkeypatch.setattr(worker, "enqueue", lambda job_id: jobs.append(job_id))
    return jobs


def tone_with_pauses(seconds_on=(4, 6, 3), pause=1.0) -> np.ndarray:
    sr = asr.SAMPLE_RATE
    parts = []
    for on in seconds_on:
        t = np.arange(int(on * sr)) / sr
        parts += [0.3 * np.sin(2 * np.pi * 220 * t), np.zeros(int(pause * sr))]
    return np.concatenate(parts).astype(np.float32)


class FakeEngine:
    name = "fake-asr"

    def __init__(self):
        self.calls = 0

    def transcribe_piece(self, samples):
        self.calls += 1
        return f"ช่วงที่ {self.calls}"


def test_youtube_id():
    assert youtube_id(URL) == "uD12yFKQui8"
    assert youtube_id("https://youtu.be/uD12yFKQui8?t=10") == "uD12yFKQui8"
    assert youtube_id("https://www.youtube.com/shorts/uD12yFKQui8") == "uD12yFKQui8"
    assert youtube_id("https://example.com/watch?v=uD12yFKQui8") is None


def test_split_at_pauses_keeps_pieces_short_and_cuts_in_silence():
    audio = tone_with_pauses((4, 6, 3))
    ranges = asr.split_at_pauses(audio, max_piece_s=8)
    assert ranges[0][0] == 0 and ranges[-1][1] == len(audio)
    assert all((b - a) / asr.SAMPLE_RATE <= 8.01 for a, b in ranges)
    # every cut lands in a pause, not inside a tone
    for _, b in ranges[:-1]:
        assert abs(audio[b]) < 1e-3
    long_tone = tone_with_pauses((40,), pause=0)
    assert all((b - a) / asr.SAMPLE_RATE <= 15.01 for a, b in asr.split_at_pauses(long_tone))


def test_submit_status_and_access(client, queued):
    bad = client.post("/api/v1/teaching-sessions", json={"title": "x", "youtube_url": "https://vimeo.com/1", "week": 1}, headers=as_user(STUDENT))
    assert bad.status_code == 422
    assert client.post("/api/v1/teaching-sessions", json={"title": "x", "youtube_url": URL, "week": 1}, headers=as_user(INSTRUCTOR)).status_code == 403

    r = client.post("/api/v1/teaching-sessions", json={"title": "ซ้อมสอนครั้งที่ 1", "youtube_url": URL, "week": 1}, headers=as_user(STUDENT))
    assert r.status_code == 201
    body = r.json()
    assert body["youtube_id"] == "uD12yFKQui8" and body["latest_job"]["status"] == "queued"
    assert len(queued) == 1

    sid = body["id"]
    assert client.get(f"/api/v1/teaching-sessions/{sid}", headers=as_user(OTHER_STUDENT)).status_code == 404
    assert client.get(f"/api/v1/teaching-sessions/{sid}", headers=as_user(INSTRUCTOR)).status_code == 200  # staff see every clip
    assert client.get(f"/api/v1/teaching-sessions/{sid}", headers=as_user(ADMIN)).status_code == 200
    assert client.post(f"/api/v1/teaching-sessions/{sid}/analyze", headers=as_user(STUDENT)).status_code == 409
    assert client.get(f"/api/v1/teaching-sessions/{sid}/transcript", headers=as_user(STUDENT)).status_code == 404
    other_plan = client.post("/api/v1/teaching-sessions", headers=as_user(STUDENT),
                             json={"title": "x", "youtube_url": URL, "week": 1, "lesson_plan_id": str(uuid.uuid4())})
    assert other_plan.status_code == 422


def test_pipeline_success_then_transcript(client, queued, tmp_path):
    sid = client.post("/api/v1/teaching-sessions", json={"title": "คลิป", "youtube_url": URL, "week": 1}, headers=as_user(STUDENT)).json()["id"]
    job_id = queued[-1]

    def fake_download(video_id, dest, max_minutes, on_progress):
        assert video_id == "uD12yFKQui8"
        dest.mkdir(parents=True, exist_ok=True)
        path = dest / "a.wav"
        raw = tone_with_pauses((4, 6, 3)).tobytes()
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", "16000", "-ac", "1", "-i", "-", str(path)],
                       input=raw, check=True)
        on_progress(1.0)
        return path, 16.0

    engine = FakeEngine()
    pipeline.run_job(job_id, downloader=fake_download, engine_loader=lambda name, threads: engine)

    status = client.get(f"/api/v1/teaching-sessions/{sid}", headers=as_user(STUDENT)).json()["latest_job"]
    assert status["status"] == "done" and status["progress"] == 100 and status["error"] is None
    t = client.get(f"/api/v1/teaching-sessions/{sid}/transcript", headers=as_user(STUDENT)).json()
    assert t["engine"] == "fake-asr" and abs(t["duration_s"] - 16.0) < 0.1
    assert [s["text"] for s in t["segments"]] == [f"ช่วงที่ {i}" for i in range(1, engine.calls + 1)]
    assert t["segments"][0]["start"] == 0 and t["segments"][-1]["end"] <= 16.0
    assert not any((tmp_path / "uploads" / "audio").glob("*/*"))  # audio removed after use


def test_pipeline_failure_is_recorded_and_retry_works(client, queued):
    sid = client.post("/api/v1/teaching-sessions", json={"title": "ยาวไป", "youtube_url": URL, "week": 1}, headers=as_user(STUDENT)).json()["id"]

    def too_long(*_):
        raise DownloadError("คลิปยาว 90 นาที เกินกำหนด 70 นาที")

    pipeline.run_job(queued[-1], downloader=too_long, engine_loader=lambda *_: FakeEngine())
    job = client.get(f"/api/v1/teaching-sessions/{sid}", headers=as_user(STUDENT)).json()["latest_job"]
    assert job["status"] == "failed" and "เกินกำหนด" in job["error"]

    again = client.post(f"/api/v1/teaching-sessions/{sid}/analyze", headers=as_user(STUDENT))
    assert again.status_code == 200 and again.json()["latest_job"]["status"] == "queued"
    with SessionLocal() as s:
        assert s.get(AnalysisJob, queued[-1]).status == JobStatus.queued


def _fake_download(video_id, dest, max_minutes, on_progress):
    dest.mkdir(parents=True, exist_ok=True)
    path = dest / "a.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", "16000", "-ac", "1", "-i", "-", str(path)],
                   input=tone_with_pauses((4, 6, 3)).tobytes(), check=True)
    on_progress(1.0)
    return path, 16.0


def _student_plan(stages) -> str:
    from sqlalchemy import select

    from app.models import LessonPlan, LessonPlanVersion, User
    with SessionLocal() as s:
        owner = s.scalars(select(User).where(User.email == STUDENT)).one()
        version = LessonPlanVersion(
            version_no=1, original_filename="p.docx", file_format="docx", file_path="x", file_size=1, sha256="0" * 64,
            extracted_text="", extraction_meta={}, structured={"title": "แผน", "stages": stages})
        plan = LessonPlan(owner_id=owner.id, title="แผน", versions=[version])
        s.add(plan)
        s.commit()
        return str(plan.id)


class FakeLLM:
    """Labels segment 0 as M, the rest as I; reviews with a messy answer to test normalisation."""

    def __init__(self):
        self.calls = []

    def __call__(self, model, system, user, schema):
        self.calls.append(user)
        if "labels" in schema["properties"]:
            ids = [int(line[1:line.index("]")]) for line in user.splitlines() if line.startswith("[")]
            return {"labels": [{"i": i, "stage": "M" if i == 0 else "i"} for i in ids] + [{"i": 999, "stage": "A"}, "junk"]}
        return {"alignment": "HIGH", "taught": "ทักทาย", "missing": None, "comment": "ดี"}


def test_pipeline_with_plan_saves_llm_analysis(client, queued):
    plan_id = _student_plan([{"code": "M", "content": "ทักทาย", "minutes": 5},
                             {"code": "I", "content": "อธิบาย", "minutes": 15},
                             {"code": "A", "content": "ฝึกทำ", "minutes": 20}])
    sid = client.post("/api/v1/teaching-sessions", json={"title": "คลิป", "youtube_url": URL, "week": 1, "lesson_plan_id": plan_id},
                      headers=as_user(STUDENT)).json()["id"]
    assert client.get(f"/api/v1/teaching-sessions/{sid}/analysis", headers=as_user(STUDENT)).status_code == 404

    fake = FakeLLM()
    pipeline.run_job(queued[-1], downloader=_fake_download, engine_loader=lambda *_: FakeEngine(), chat=fake)

    job = client.get(f"/api/v1/teaching-sessions/{sid}", headers=as_user(STUDENT)).json()["latest_job"]
    assert job["status"] == "done" and job["progress"] == 100, job
    a = client.get(f"/api/v1/teaching-sessions/{sid}/analysis", headers=as_user(STUDENT)).json()
    n = len(a["segment_stages"])
    assert a["segment_stages"] == ["M"] + ["I"] * (n - 1)
    m, i, app_ = a["stages"]
    assert m["alignment"] == "high" and m["taught"] == ["ทักทาย"] and m["missing"] == [] and m["start_s"] == 0
    assert i["segment_count"] == n - 1 and i["actual_min"] > 0
    assert app_["alignment"] == "none" and app_["missing"] == ["ฝึกทำ"] and app_["segment_count"] == 0
    assert len(fake.calls) == 1 + 2  # one label chunk, two reviews (A had nothing to review)
    assert client.get(f"/api/v1/teaching-sessions/{sid}/analysis", headers=as_user(INSTRUCTOR)).status_code == 200
    assert client.get(f"/api/v1/teaching-sessions/{sid}/analysis", headers=as_user(OTHER_STUDENT)).status_code == 404


def test_pipeline_llm_down_fails_job_but_keeps_transcript(client, queued):
    from app.services.llm import LLMError
    plan_id = _student_plan([{"code": "M", "content": "ทักทาย", "minutes": 5}])
    sid = client.post("/api/v1/teaching-sessions", json={"title": "คลิป", "youtube_url": URL, "week": 1, "lesson_plan_id": plan_id},
                      headers=as_user(STUDENT)).json()["id"]

    def down(*_):
        raise LLMError("ติดต่อ Ollama ไม่ได้")

    pipeline.run_job(queued[-1], downloader=_fake_download, engine_loader=lambda *_: FakeEngine(), chat=down)
    job = client.get(f"/api/v1/teaching-sessions/{sid}", headers=as_user(STUDENT)).json()["latest_job"]
    assert job["status"] == "failed" and "LLM" in job["error"]


def test_kind_week_and_staff_filters(client, queued):
    assert client.post("/api/v1/teaching-sessions", json={"title": "x", "youtube_url": URL},
                       headers=as_user(STUDENT)).status_code == 422  # weekly needs a week
    mid = client.post("/api/v1/teaching-sessions", json={"title": "สอบกลางภาค", "youtube_url": URL, "kind": "midterm", "week": 5},
                      headers=as_user(STUDENT)).json()
    assert mid["kind"] == "midterm" and mid["week"] is None
    weekly = client.post("/api/v1/teaching-sessions", json={"title": "ซ้อม", "youtube_url": URL, "week": 3},
                         headers=as_user(STUDENT)).json()
    assert weekly["kind"] == "weekly" and weekly["week"] == 3

    everything = [s["id"] for s in client.get("/api/v1/teaching-sessions", headers=as_user(INSTRUCTOR)).json()]
    assert mid["id"] in everything and weekly["id"] in everything
    mids = [s["id"] for s in client.get("/api/v1/teaching-sessions?kind=midterm", headers=as_user(INSTRUCTOR)).json()]
    assert mid["id"] in mids and weekly["id"] not in mids
    # the test instructor is in charge of no group, so "mine" is empty
    assert client.get("/api/v1/teaching-sessions?mine=true", headers=as_user(INSTRUCTOR)).json() == []
    assert client.get("/api/v1/teaching-sessions", headers=as_user(OTHER_STUDENT)).json() == []
