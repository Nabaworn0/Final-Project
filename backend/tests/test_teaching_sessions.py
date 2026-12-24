import subprocess
import uuid

import numpy as np
import pytest

from app import worker
from app.db import SessionLocal
from app.models import AnalysisJob, JobStatus, LessonPlan, LessonPlanVersion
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
    bad = client.post("/api/v1/teaching-sessions", json={"title": "x", "youtube_url": "https://vimeo.com/1"}, headers=as_user(STUDENT))
    assert bad.status_code == 422
    assert client.post("/api/v1/teaching-sessions", json={"title": "x", "youtube_url": URL}, headers=as_user(INSTRUCTOR)).status_code == 403

    r = client.post("/api/v1/teaching-sessions", json={"title": "ซ้อมสอนครั้งที่ 1", "youtube_url": URL}, headers=as_user(STUDENT))
    assert r.status_code == 201
    body = r.json()
    assert body["youtube_id"] == "uD12yFKQui8" and body["latest_job"]["status"] == "queued"
    assert len(queued) == 1

    sid = body["id"]
    assert client.get(f"/api/v1/teaching-sessions/{sid}", headers=as_user(OTHER_STUDENT)).status_code == 404
    assert client.get(f"/api/v1/teaching-sessions/{sid}", headers=as_user(INSTRUCTOR)).status_code == 403  # self-check tool: owner only
    assert client.get(f"/api/v1/teaching-sessions/{sid}", headers=as_user(ADMIN)).status_code == 403
    assert client.post(f"/api/v1/teaching-sessions/{sid}/analyze", headers=as_user(STUDENT)).status_code == 409
    assert client.get(f"/api/v1/teaching-sessions/{sid}/transcript", headers=as_user(STUDENT)).status_code == 404
    other_plan = client.post("/api/v1/teaching-sessions", headers=as_user(STUDENT),
                             json={"title": "x", "youtube_url": URL, "lesson_plan_id": str(uuid.uuid4())})
    assert other_plan.status_code == 422


def test_pipeline_success_then_transcript(client, queued, tmp_path):
    sid = client.post("/api/v1/teaching-sessions", json={"title": "คลิป", "youtube_url": URL}, headers=as_user(STUDENT)).json()["id"]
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
    sid = client.post("/api/v1/teaching-sessions", json={"title": "ยาวไป", "youtube_url": URL}, headers=as_user(STUDENT)).json()["id"]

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
    sid = client.post("/api/v1/teaching-sessions", json={"title": "คลิป", "youtube_url": URL, "lesson_plan_id": plan_id},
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
    timing = {t["code"]: t for t in a["timing"]}
    assert list(timing) == ["M", "I", "A"] and timing["M"]["planned_min"] == 5 and timing["M"]["start_s"] == 0
    assert timing["A"]["status"] == "missing" and timing["A"]["actual_min"] == 0 and timing["I"]["actual_min"] > 0

    # minutes added to the plan afterwards show at once, without analysing the clip again
    from app.models import LessonPlanVersion
    with SessionLocal() as db:  # what PUT /lesson-plans/{id}/structure stores
        version = db.get(LessonPlanVersion, uuid.UUID(a["plan_version_id"]))
        version.structured = {**version.structured, "stages": [
            {"code": "M", "content": "ทักทาย", "minutes": 9}, {"code": "I", "content": "อธิบาย", "minutes": None},
            {"code": "A", "content": "ฝึกทำ", "minutes": 20}]}
        db.commit()
    again = {t["code"]: t for t in client.get(f"/api/v1/teaching-sessions/{sid}/analysis", headers=as_user(STUDENT)).json()["timing"]}
    assert again["M"]["planned_min"] == 9 and again["I"]["planned_min"] is None and again["I"]["status"] == "no_plan"
    assert client.get(f"/api/v1/teaching-sessions/{sid}/analysis", headers=as_user(INSTRUCTOR)).status_code == 403
    assert client.get(f"/api/v1/teaching-sessions/{sid}/analysis", headers=as_user(OTHER_STUDENT)).status_code == 404


def test_pipeline_llm_down_fails_job_but_keeps_transcript(client, queued):
    from app.services.llm import LLMError
    plan_id = _student_plan([{"code": "M", "content": "ทักทาย", "minutes": 5}])
    sid = client.post("/api/v1/teaching-sessions", json={"title": "คลิป", "youtube_url": URL, "lesson_plan_id": plan_id},
                      headers=as_user(STUDENT)).json()["id"]

    def down(*_):
        raise LLMError("ติดต่อ Ollama ไม่ได้")

    pipeline.run_job(queued[-1], downloader=_fake_download, engine_loader=lambda *_: FakeEngine(), chat=down)
    job = client.get(f"/api/v1/teaching-sessions/{sid}", headers=as_user(STUDENT)).json()["latest_job"]
    assert job["status"] == "failed" and "LLM" in job["error"]


class WorkerDied(BaseException):
    """Like the machine sleeping mid-job: not caught by the pipeline, the job stays active."""


def test_redelivered_job_reuses_the_saved_transcript(client, queued):
    plan_id = _student_plan([{"code": "M", "content": "ทักทาย", "minutes": 5}])
    sid = client.post("/api/v1/teaching-sessions", json={"title": "คลิป", "youtube_url": URL, "lesson_plan_id": plan_id},
                      headers=as_user(STUDENT)).json()["id"]

    def dies(*_):
        raise WorkerDied

    with pytest.raises(WorkerDied):
        pipeline.run_job(queued[-1], downloader=_fake_download, engine_loader=lambda *_: FakeEngine(), chat=dies)
    job = client.get(f"/api/v1/teaching-sessions/{sid}", headers=as_user(STUDENT)).json()["latest_job"]
    assert job["status"] == "analyzing"

    def must_not_run(*_):
        raise AssertionError("the transcript is saved: no download or ASR on redelivery")

    # a restarted worker queues the interrupted job again at once
    queued.clear()
    worker.resume_interrupted()
    assert uuid.UUID(str(job["id"])) in queued  # with any queued jobs other tests left

    pipeline.run_job(uuid.UUID(str(job["id"])), downloader=must_not_run, engine_loader=must_not_run, chat=FakeLLM())
    job = client.get(f"/api/v1/teaching-sessions/{sid}", headers=as_user(STUDENT)).json()["latest_job"]
    assert job["status"] == "done", job
    assert client.get(f"/api/v1/teaching-sessions/{sid}/analysis", headers=as_user(STUDENT)).status_code == 200


def _wav_bytes(seconds_on=(4, 6, 3)) -> bytes:
    out = subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", "16000", "-ac", "1", "-i", "-", "-f", "wav", "-"],
                         input=tone_with_pauses(seconds_on).tobytes(), capture_output=True, check=True)
    return out.stdout


def test_audio_upload_is_kept_and_transcribed(client, queued, upload_dir):
    def nope(*_):
        raise AssertionError("an uploaded recording must not be downloaded")

    bad = client.post("/api/v1/teaching-sessions/audio", headers=as_user(STUDENT), data={"title": "x"},
                      files={"file": ("notes.txt", b"hello", "text/plain")})
    assert bad.status_code == 415
    assert client.post("/api/v1/teaching-sessions/audio", headers=as_user(INSTRUCTOR), data={"title": "x"},
                       files={"file": ("a.wav", b"RIFF", "audio/wav")}).status_code == 403

    r = client.post("/api/v1/teaching-sessions/audio", headers=as_user(STUDENT), data={"title": "ซ้อมสอน (เสียง)"},
                    files={"file": ("ห้องเรียน.wav", _wav_bytes(), "audio/wav")})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["source"] == "audio" and body["youtube_id"] is None and body["audio_filename"] == "ห้องเรียน.wav"
    sid = body["id"]

    engine = FakeEngine()
    pipeline.run_job(queued[-1], downloader=nope, engine_loader=lambda *_: engine)
    job = client.get(f"/api/v1/teaching-sessions/{sid}", headers=as_user(STUDENT)).json()["latest_job"]
    assert job["status"] == "done", job
    t = client.get(f"/api/v1/teaching-sessions/{sid}/transcript", headers=as_user(STUDENT)).json()
    assert len(t["segments"]) == engine.calls and abs(t["duration_s"] - 16.0) < 0.1

    played = client.get(f"/api/v1/teaching-sessions/{sid}/audio", headers=as_user(STUDENT))
    assert played.status_code == 200 and played.content[:4] == b"RIFF"  # kept after analysis
    assert client.get(f"/api/v1/teaching-sessions/{sid}/audio", headers=as_user(OTHER_STUDENT)).status_code == 404
    assert list(upload_dir.rglob("*.wav"))

    # a recording lost in a crash (0 bytes on disk) says so instead of a broken player
    [saved] = upload_dir.rglob("*.wav")
    content = saved.read_bytes()
    saved.write_bytes(b"")
    lost = client.get(f"/api/v1/teaching-sessions/{sid}/audio", headers=as_user(STUDENT))
    assert lost.status_code == 404 and "อัปโหลดใหม่" in lost.json()["detail"]
    saved.write_bytes(content)

    assert client.delete(f"/api/v1/teaching-sessions/{sid}", headers=as_user(STUDENT)).status_code == 204
    assert not list(upload_dir.rglob("*.wav"))  # file removed with the recording


def test_list_is_owner_only(client, queued):
    client.post("/api/v1/teaching-sessions", json={"title": "ของฉัน", "youtube_url": URL}, headers=as_user(STUDENT))
    assert client.get("/api/v1/teaching-sessions", headers=as_user(OTHER_STUDENT)).json() == []
    assert client.get("/api/v1/teaching-sessions", headers=as_user(INSTRUCTOR)).status_code == 403


def test_queue_down_keeps_the_recording_and_retry_works(client, upload_dir, monkeypatch):
    """Redis unreachable when a recording is added: the file and row are kept, the job says so,
    and "วิเคราะห์ใหม่" queues it once the queue is back."""
    def down(_):
        raise ConnectionError("redis down")
    monkeypatch.setattr(worker, "enqueue", down)
    r = client.post("/api/v1/teaching-sessions/audio", headers=as_user(STUDENT), data={"title": "คิวล่ม"},
                    files={"file": ("a.wav", _wav_bytes(), "audio/wav")})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["latest_job"]["status"] == "failed" and "คิว" in body["latest_job"]["error"]
    assert len(list(upload_dir.rglob("*.wav"))) == 1  # kept
    r = client.post("/api/v1/teaching-sessions", json={"title": "ลิงก์ คิวล่ม", "youtube_url": URL}, headers=as_user(STUDENT))
    assert r.status_code == 201 and r.json()["latest_job"]["status"] == "failed"

    jobs: list = []
    monkeypatch.setattr(worker, "enqueue", lambda job_id: jobs.append(job_id))
    again = client.post(f"/api/v1/teaching-sessions/{body['id']}/analyze", headers=as_user(STUDENT)).json()
    assert again["latest_job"]["status"] == "queued" and len(jobs) == 1
    played = client.get(f"/api/v1/teaching-sessions/{body['id']}/audio", headers=as_user(STUDENT))
    assert played.status_code == 200 and played.content[:4] == b"RIFF"


def test_a_restarted_worker_requeues_queued_jobs(client, queued):
    """A queued job whose message Redis lost (restarted without saving) is sent again when the worker starts."""
    r = client.post("/api/v1/teaching-sessions", json={"title": "รอคิว", "youtube_url": URL}, headers=as_user(STUDENT))
    job_id = queued[-1]
    assert r.json()["latest_job"]["status"] == "queued"
    assert job_id in pipeline.interrupted_jobs()
    with SessionLocal() as s:
        s.get(AnalysisJob, job_id).status = JobStatus.done
        s.commit()
    assert job_id not in pipeline.interrupted_jobs()


def test_stage_time_counts_pauses_and_compares_with_the_plan():
    from app.services import timing

    # M is heard 0-60 s and 150-170 s; the pauses after each segment belong to its stage
    segments = [{"start": 0, "end": 60}, {"start": 90, "end": 120}, {"start": 150, "end": 170},
                {"start": 300, "end": 900}, {"start": 905, "end": 960}]
    labels = ["M", "O", "M", "I", "A"]
    seconds, first = timing.stage_seconds(segments, labels)
    assert seconds == {"M": 90 + 150, "I": 605, "A": 55, "P": 0} and first == {"M": 0, "I": 300, "A": 905}

    rows = timing.stage_timing([{"code": c, "planned_min": p} for c, p in (("M", 3), ("I", 10), ("A", 5), ("P", 5))],
                               segments, labels)
    assert [(r["code"], r["actual_min"], r["diff_min"], r["status"]) for r in rows] == [
        ("M", 4.0, 1.0, "on_time"),   # a short stage may be a minute off
        ("I", 10.1, 0.1, "on_time"),
        ("A", 0.9, -4.1, "under"),
        ("P", 0.0, -5.0, "missing"),
    ]
    # the advisor's example: 3 minutes planned, 5 taught
    assert timing.status(3, 5) == "over" and timing.status(20, 23.9) == "on_time" and timing.status(20, 24.5) == "over"
    assert timing.status(None, 4) == "no_plan"


def test_the_clip_is_compared_with_the_plan_version_it_was_sent_with(client, queued):
    """A new plan version added while the clip waits in the queue is not the one the student chose;
    the result says which version and when, and every minute on the page comes from that version."""
    from app.models import LessonPlan, LessonPlanVersion
    plan_id = _student_plan([{"code": "M", "content": "ทักทาย", "minutes": 5}, {"code": "I", "content": "อธิบาย", "minutes": 15}])
    sid = client.post("/api/v1/teaching-sessions", json={"title": "คลิป", "youtube_url": URL, "lesson_plan_id": plan_id},
                      headers=as_user(STUDENT)).json()["id"]
    with SessionLocal() as db:  # version 2 is uploaded before the worker starts
        plan = db.get(LessonPlan, uuid.UUID(plan_id))
        first = plan.versions[0].id
        db.add(LessonPlanVersion(
            plan_id=plan.id, version_no=2, original_filename="p2.docx", file_format="docx", file_path="y", file_size=1,
            sha256="1" * 64, extracted_text="", extraction_meta={},
            structured={"title": "แผนใหม่", "stages": [{"code": "P", "content": "สรุป", "minutes": 4}]}))
        db.commit()

    pipeline.run_job(queued[-1], downloader=_fake_download, engine_loader=lambda *_: FakeEngine(), chat=FakeLLM())
    a = client.get(f"/api/v1/teaching-sessions/{sid}/analysis", headers=as_user(STUDENT)).json()
    assert a["plan_version_id"] == str(first) and a["plan_version_no"] == 1
    assert [s["code"] for s in a["stages"]] == ["M", "I"] and a["analyzed_at"]

    with SessionLocal() as db:  # minutes edited in that version afterwards: summary and detail agree
        version = db.get(LessonPlanVersion, first)
        version.structured = {**version.structured, "stages": [
            {"code": "M", "content": "ทักทาย", "minutes": 8}, {"code": "I", "content": "อธิบาย", "minutes": 15}]}
        db.commit()
    a = client.get(f"/api/v1/teaching-sessions/{sid}/analysis", headers=as_user(STUDENT)).json()
    assert [s["planned_min"] for s in a["stages"]] == [t["planned_min"] for t in a["timing"]] == [8, 15]


def test_cancel_before_the_worker_starts(client, queued):
    h = as_user(STUDENT)
    sid = client.post("/api/v1/teaching-sessions", json={"title": "ยกเลิก", "youtube_url": URL}, headers=h).json()["id"]
    url = f"/api/v1/teaching-sessions/{sid}"
    assert client.post(url + "/cancel", headers=as_user(OTHER_STUDENT)).status_code == 404
    r = client.post(url + "/cancel", headers=h)
    assert r.status_code == 200 and r.json()["latest_job"] is None
    assert client.post(url + "/cancel", headers=h).status_code == 409

    def never(*_):
        raise AssertionError("a cancelled job must not run")

    pipeline.run_job(queued[-1], downloader=never)
    assert client.post(url + "/analyze", headers=h).json()["latest_job"]["status"] == "queued"


def test_cancel_while_running_stops_and_keeps_the_earlier_result(client, queued, upload_dir, monkeypatch):
    monkeypatch.setattr(pipeline, "CANCEL_CHECK_S", 0)
    h = as_user(STUDENT)
    sid = client.post("/api/v1/teaching-sessions", json={"title": "ยกเลิกกลางทาง", "youtube_url": URL}, headers=h).json()["id"]
    url = f"/api/v1/teaching-sessions/{sid}"
    pipeline.run_job(queued[-1], downloader=_fake_download, engine_loader=lambda *_: FakeEngine())
    first = client.get(url, headers=h).json()["latest_job"]
    assert first["status"] == "done"
    client.post(url + "/analyze", headers=h)

    class CancelledAtFirstPiece(FakeEngine):
        def transcribe_piece(self, samples):
            if self.calls == 0:
                assert client.post(url + "/cancel", headers=h).status_code == 200
            return super().transcribe_piece(samples)

    engine = CancelledAtFirstPiece()
    pipeline.run_job(queued[-1], downloader=_fake_download, engine_loader=lambda *_: engine)
    assert engine.calls == 1  # the remaining pieces were not transcribed
    assert client.get(url, headers=h).json()["latest_job"]["id"] == first["id"]
    assert client.get(url + "/transcript", headers=h).json()["job_id"] == first["id"]
    assert not (upload_dir / "audio" / str(queued[-1])).exists()


def test_cancel_during_the_plan_comparison_asks_the_llm_nothing_more(client, queued, monkeypatch):
    h = as_user(STUDENT)
    sid = client.post("/api/v1/teaching-sessions", json={"title": "ยกเลิกตอนเทียบแผน", "youtube_url": URL}, headers=h).json()["id"]
    url = f"/api/v1/teaching-sessions/{sid}"
    structured = {"stages": [{"code": c, "content": c, "minutes": 1} for c in "MIAP"]}
    with SessionLocal() as s:
        plan = LessonPlan(owner_id=s.get(AnalysisJob, queued[-1]).session.student_id, title="แผนทดสอบยกเลิก")
        s.add(plan)
        s.flush()
        version = LessonPlanVersion(plan_id=plan.id, version_no=1, original_filename="x.docx", file_format="docx",
                                    file_path="x", file_size=1, sha256="0" * 64, extracted_text="", extraction_meta={},
                                    structured=structured)
        s.add(version)
        s.flush()
        s.get(AnalysisJob, queued[-1]).plan_version_id = version.id
        s.commit()
    asked = []

    def chat(model, system, user, schema):
        asked.append(user)
        assert client.post(url + "/cancel", headers=h).status_code == 200
        return {"labels": [{"i": i, "stage": "M"} for i in range(50)]}

    pipeline.run_job(queued[-1], downloader=_fake_download, engine_loader=lambda *_: FakeEngine(), chat=chat)
    assert len(asked) == 1
    assert client.get(url, headers=h).json()["latest_job"] is None
    assert client.get(url + "/analysis", headers=h).status_code == 404
