"""The analysis pipeline a worker runs for one job: get audio -> transcribe -> (LLM vs. plan) -> save.

The audio comes from YouTube (downloaded, then deleted) or from a file the student uploaded (kept).

Progress (0-100): download 0-15, transcription 15-50, LLM analysis 50-99, saved 100.
Without a lesson plan the job ends after the transcript (progress jumps to 100).
"""

import gc
import logging
import shutil
import time
from collections.abc import Callable
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm.exc import StaleDataError

from ..config import settings
from ..db import SessionLocal
from ..models import AlignmentResult, AnalysisJob, ClipSource, JobStatus, LessonPlanVersion, Transcript
from . import asr, llm, runtime_settings
from .youtube import DownloadError, download_audio

log = logging.getLogger(__name__)
CANCEL_CHECK_S = 1.0  # how often a running step looks whether the student cancelled


class JobCancelled(Exception):
    """The job's row is gone: the student cancelled the run or deleted the recording."""


def _get(session, job_id) -> AnalysisJob:
    job = session.get(AnalysisJob, job_id)
    if job is None:
        raise JobCancelled
    return job


def _check_cancelled(job_id) -> None:
    with SessionLocal() as session:
        if session.scalar(select(AnalysisJob.id).where(AnalysisJob.id == job_id)) is None:
            raise JobCancelled


def _fail(job_id, error: str) -> None:
    try:
        _update(job_id, status=JobStatus.failed, error=error, finished_at=datetime.now(UTC))
    except (JobCancelled, StaleDataError):
        log.info("job %s was cancelled", job_id)


def _update(job_id, **fields) -> None:
    with SessionLocal() as session:
        job = _get(session, job_id)
        for key, value in fields.items():
            setattr(job, key, value)
        session.commit()


def _free_asr() -> None:
    """The ASR model and the LLM don't fit in memory together on a small machine."""
    with asr._lock:
        asr._engines.clear()
    gc.collect()


def _transcribe(job_id, video_id, uploaded, engine_name, audio_dir, downloader, engine_loader,
                progress, last, max_minutes: int) -> list[dict]:
    """Get the audio, transcribe it and save the Transcript. Progress 0-50."""
    _update(job_id, status=JobStatus.downloading, progress=0, started_at=datetime.now(UTC), error=None)
    if uploaded is None:
        audio_path, _ = downloader(video_id, audio_dir, max_minutes, progress(0, 15))
    elif uploaded.is_file():
        audio_path = uploaded
    else:
        raise DownloadError("ไม่พบไฟล์เสียงที่อัปโหลด")

    _update(job_id, status=JobStatus.transcribing, progress=15)
    last[0] = 15
    engine = engine_loader(engine_name, settings.asr_threads)
    audio = asr.load_audio(str(audio_path))
    minutes = len(audio) / asr.SAMPLE_RATE / 60
    if minutes > max_minutes:
        raise DownloadError(f"เสียงยาว {minutes:.0f} นาที เกินกำหนด {max_minutes} นาที")
    started = time.monotonic()
    segments = [s.as_dict() for s in asr.transcribe(audio, engine, progress(15, 50))]
    duration = round(len(audio) / asr.SAMPLE_RATE, 2)
    del audio
    with SessionLocal() as session:
        job = _get(session, job_id)
        job.transcript = Transcript(engine=engine.name, duration_s=duration,
                                    processing_s=round(time.monotonic() - started, 2), segments=segments)
        session.commit()
    return segments


def interrupted_jobs() -> list:
    """Jobs a stopped worker left mid-way, and queued jobs whose message the queue may have lost (Redis
    restarted). The queue would deliver mid-way ones again only after its visibility timeout (an hour),
    so a freshly started worker queues them all at once; a job that is then delivered twice runs once
    (one job at a time, and run_job skips finished jobs)."""
    active = (JobStatus.queued, JobStatus.downloading, JobStatus.transcribing, JobStatus.analyzing)
    with SessionLocal() as session:
        return list(session.scalars(select(AnalysisJob.id).where(AnalysisJob.status.in_(active))))


def run_job(job_id, *, downloader: Callable = download_audio, engine_loader: Callable = asr.get_engine,
            chat: llm.ChatFn = llm.ollama_chat) -> None:
    with SessionLocal() as session:
        job = session.get(AnalysisJob, job_id)
        if job is None or job.status in (JobStatus.done, JobStatus.failed):
            return
        video_id = job.session.youtube_id
        uploaded = settings.upload_dir / job.session.audio_path if job.session.source == ClipSource.audio else None
        engine_name = job.engine
        ai = runtime_settings.load(session)
        plan_version = session.get(LessonPlanVersion, job.plan_version_id) if job.plan_version_id else None
        if plan_version is None and job.session.lesson_plan_id:  # a job from before plan versions were fixed
            plan_version = session.scalars(
                select(LessonPlanVersion).where(LessonPlanVersion.plan_id == job.session.lesson_plan_id)
                .order_by(LessonPlanVersion.version_no.desc()).limit(1)).first()
        plan = (plan_version.id, plan_version.structured) if plan_version else None
        # a job the queue delivers again (the worker or the machine stopped mid-job) keeps what it saved
        saved_segments = job.transcript.segments if job.transcript else None
        has_alignment = job.alignment is not None

    audio_dir = settings.upload_dir / "audio" / str(job_id)
    last = [0]
    checked = [time.monotonic()]

    def progress(lo: int, hi: int) -> Callable[[float], None]:
        def report(fraction: float) -> None:
            if time.monotonic() - checked[0] >= CANCEL_CHECK_S:
                checked[0] = time.monotonic()
                _check_cancelled(job_id)
            value = lo + int(fraction * (hi - lo))
            if value > last[0]:
                last[0] = value
                _update(job_id, progress=value)
        return report

    def chat_unless_cancelled(*args) -> dict:
        _check_cancelled(job_id)  # one call takes minutes on a CPU: don't start another for nobody
        return chat(*args)

    try:
        if saved_segments is None:
            segments = _transcribe(job_id, video_id, uploaded, engine_name, audio_dir, downloader, engine_loader,
                                   progress, last, ai["max_video_minutes"])
        else:
            log.info("job %s: reusing the saved transcript", job_id)
            segments = saved_segments

        if plan and segments and not has_alignment:
            _update(job_id, status=JobStatus.analyzing, progress=50)
            last[0] = 50
            _free_asr()
            plan_version_id, structured = plan
            started = time.monotonic()
            try:
                model = ai["llm_model"]
                labels = llm.label_segments(segments, structured, chat_unless_cancelled, model, progress(50, 85))
                stages = llm.review_stages(segments, labels, structured, chat_unless_cancelled, model, progress(85, 99))
            finally:
                if chat is llm.ollama_chat:
                    llm.unload(model)
            with SessionLocal() as session:
                job = _get(session, job_id)
                job.alignment = AlignmentResult(
                    plan_version_id=plan_version_id, model=model,
                    processing_s=round(time.monotonic() - started, 2), segment_stages=labels, stages=stages)
                session.commit()

        _update(job_id, status=JobStatus.done, progress=100, finished_at=datetime.now(UTC))
    except JobCancelled:
        log.info("job %s was cancelled", job_id)
    except DownloadError as exc:
        _fail(job_id, str(exc))
    except llm.LLMError as exc:
        _fail(job_id, f"วิเคราะห์ด้วย LLM ไม่สำเร็จ: {exc}")
    except Exception as exc:  # keep the worker alive; the job shows what went wrong
        log.exception("analysis job %s failed", job_id)
        _fail(job_id, f"ประมวลผลไม่สำเร็จ: {type(exc).__name__}: {exc}")
    finally:
        if not settings.keep_audio and audio_dir.exists():
            shutil.rmtree(audio_dir, ignore_errors=True)
