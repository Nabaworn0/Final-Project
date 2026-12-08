"""The analysis pipeline a worker runs for one job: download -> transcribe -> save.

Progress (0-100): download 0-20, transcription 20-99, saved 100.
"""

import logging
import shutil
import time
from collections.abc import Callable
from datetime import UTC, datetime

from ..config import settings
from ..db import SessionLocal
from ..models import AnalysisJob, JobStatus, Transcript
from . import asr
from .youtube import DownloadError, download_audio

log = logging.getLogger(__name__)


def _update(job_id, **fields) -> None:
    with SessionLocal() as session:
        job = session.get(AnalysisJob, job_id)
        for key, value in fields.items():
            setattr(job, key, value)
        session.commit()


def run_job(job_id, *, downloader: Callable = download_audio, engine_loader: Callable = asr.get_engine) -> None:
    with SessionLocal() as session:
        job = session.get(AnalysisJob, job_id)
        if job is None or job.status in (JobStatus.done, JobStatus.failed):
            return
        video_id = job.session.youtube_id
        engine_name = job.engine

    audio_dir = settings.upload_dir / "audio" / str(job_id)
    try:
        _update(job_id, status=JobStatus.downloading, progress=0, started_at=datetime.now(UTC), error=None)
        last = [0]

        def download_progress(fraction: float) -> None:
            value = int(fraction * 20)
            if value > last[0]:
                last[0] = value
                _update(job_id, progress=value)

        audio_path, _ = downloader(video_id, audio_dir, settings.max_video_minutes, download_progress)

        _update(job_id, status=JobStatus.transcribing, progress=20)
        engine = engine_loader(engine_name, settings.asr_threads)
        audio = asr.load_audio(str(audio_path))
        started = time.monotonic()

        def asr_progress(fraction: float) -> None:
            value = 20 + int(fraction * 79)
            if value > last[0]:
                last[0] = value
                _update(job_id, progress=value)

        segments = asr.transcribe(audio, engine, asr_progress)
        with SessionLocal() as session:
            job = session.get(AnalysisJob, job_id)
            job.transcript = Transcript(
                engine=engine.name, duration_s=round(len(audio) / asr.SAMPLE_RATE, 2),
                processing_s=round(time.monotonic() - started, 2), segments=[s.as_dict() for s in segments],
            )
            job.status = JobStatus.done
            job.progress = 100
            job.finished_at = datetime.now(UTC)
            session.commit()
    except DownloadError as exc:
        _update(job_id, status=JobStatus.failed, error=str(exc), finished_at=datetime.now(UTC))
    except Exception as exc:  # keep the worker alive; the job shows what went wrong
        log.exception("analysis job %s failed", job_id)
        _update(job_id, status=JobStatus.failed, error=f"ประมวลผลไม่สำเร็จ: {type(exc).__name__}: {exc}",
                finished_at=datetime.now(UTC))
    finally:
        if not settings.keep_audio and audio_dir.exists():
            shutil.rmtree(audio_dir, ignore_errors=True)
