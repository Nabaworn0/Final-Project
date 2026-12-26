"""A student's practice recordings: AI checks the teaching against their lesson plan.

Not a submission: only the owning student can see a recording and its results (decided 2026-12-08). The
instructor of their practice group sees how each stage went, level only (2026-12-26, routers/dashboard.py).
"""

import logging
import uuid
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .. import worker
from ..auth import require_role
from ..config import settings
from ..db import get_session
from ..models import AnalysisJob, ClipSource, JobStatus, LessonPlan, LessonPlanVersion, TeachingSession, User, UserRole
from ..schemas import AnalysisOut, JobOut, StageTiming, TeachingSessionIn, TeachingSessionOut, TranscriptOut
from ..services.storage import delete_upload, sync_to_disk
from ..services.timing import stage_timing, with_plan_minutes
from ..services.youtube import youtube_id

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/teaching-sessions", tags=["teaching sessions"])
DB = Annotated[Session, Depends(get_session)]
Student = Annotated[User, Depends(require_role(UserRole.student))]
ACTIVE = (JobStatus.queued, JobStatus.downloading, JobStatus.transcribing, JobStatus.analyzing)
AUDIO_TYPES = {
    "mp3": "audio/mpeg", "m4a": "audio/mp4", "aac": "audio/aac", "wav": "audio/wav",
    "ogg": "audio/ogg", "opus": "audio/ogg", "flac": "audio/flac", "webm": "audio/webm",
}
CHUNK = 1024 * 1024


def _out(ts: TeachingSession) -> TeachingSessionOut:
    latest = ts.jobs[-1] if ts.jobs else None
    return TeachingSessionOut(
        id=ts.id, title=ts.title, source=ts.source.value, youtube_url=ts.youtube_url, youtube_id=ts.youtube_id,
        audio_filename=ts.audio_filename, audio_size=ts.audio_size, lesson_plan_id=ts.lesson_plan_id,
        lesson_plan_title=ts.lesson_plan.title if ts.lesson_plan else None, created_at=ts.created_at,
        latest_job=JobOut.model_validate(latest) if latest else None,
    )


def _load(session: Session, user: User, session_id: uuid.UUID) -> TeachingSession:
    ts = session.scalar(select(TeachingSession).where(TeachingSession.id == session_id)
                        .options(selectinload(TeachingSession.jobs), selectinload(TeachingSession.lesson_plan)))
    if ts is None or ts.student_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบการฝึกสอนนี้")
    return ts


def _check_plan(session: Session, user: User, plan_id: uuid.UUID | None) -> None:
    if plan_id is not None:
        plan = session.get(LessonPlan, plan_id)
        if plan is None or plan.owner_id != user.id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "ไม่พบแผนการสอนนี้ในบัญชีของคุณ")


def _start_job(session: Session, ts: TeachingSession) -> None:
    plan_version_id = session.scalar(
        select(LessonPlanVersion.id).where(LessonPlanVersion.plan_id == ts.lesson_plan_id)
        .order_by(LessonPlanVersion.version_no.desc()).limit(1)) if ts.lesson_plan_id else None
    job = AnalysisJob(session_id=ts.id, engine=settings.asr_engine, status=JobStatus.queued, progress=0,
                      plan_version_id=plan_version_id)
    session.add(job)
    session.commit()
    try:
        worker.enqueue(job.id)
    except Exception:
        # the recording is saved: keep it, and let the student press "วิเคราะห์ใหม่" once the queue is back
        logger.exception("could not queue analysis job %s", job.id)
        job.status = JobStatus.failed
        job.error = "ส่งงานเข้าคิววิเคราะห์ไม่สำเร็จ (ระบบคิวไม่พร้อม) กด “ลองวิเคราะห์ใหม่” อีกครั้งภายหลัง ไฟล์ของคุณยังอยู่"
        session.commit()
    session.refresh(ts)


@router.post("", response_model=TeachingSessionOut, status_code=status.HTTP_201_CREATED)
def submit_youtube(body: TeachingSessionIn, user: Student, session: DB):
    """Add a recording by YouTube link; analysis starts in the background."""
    video_id = youtube_id(body.youtube_url)
    if video_id is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "ลิงก์ไม่ใช่คลิป YouTube")
    _check_plan(session, user, body.lesson_plan_id)
    ts = TeachingSession(student_id=user.id, title=body.title.strip(), source=ClipSource.youtube,
                         youtube_url=body.youtube_url.strip(), youtube_id=video_id, lesson_plan_id=body.lesson_plan_id)
    session.add(ts)
    session.flush()
    _start_job(session, ts)
    return _out(_load(session, user, ts.id))


@router.post("/audio", response_model=TeachingSessionOut, status_code=status.HTTP_201_CREATED)
async def submit_audio(user: Student, session: DB, file: UploadFile, title: Annotated[str, Form(min_length=1, max_length=200)],
                       lesson_plan_id: Annotated[uuid.UUID | None, Form()] = None):
    """Add a recording as an audio file. The file is kept so the student can listen again."""
    filename = (file.filename or "audio").strip()[:255]
    ext = Path(filename).suffix.lower().lstrip(".")
    if ext not in AUDIO_TYPES:
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                            "รองรับไฟล์เสียง " + ", ".join(sorted(AUDIO_TYPES)).upper())
    _check_plan(session, user, lesson_plan_id)

    relative = Path("recordings") / str(user.id) / f"{uuid.uuid4()}.{ext}"
    target = settings.upload_dir / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    size = 0
    ts_id = None
    try:
        with target.open("wb") as out:  # stream to disk; never hold a 300 MB file in memory
            while chunk := await file.read(CHUNK):
                size += len(chunk)
                if size > settings.max_audio_bytes:
                    raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                                        f"ไฟล์ต้องไม่เกิน {settings.max_audio_bytes // (1024 * 1024)} MB")
                out.write(chunk)
        if size == 0:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "ไฟล์ว่าง")
        sync_to_disk(target)  # on disk before the row that points at it
        ts = TeachingSession(student_id=user.id, title=title.strip(), source=ClipSource.audio,
                             audio_path=relative.as_posix(), audio_filename=filename, audio_size=size,
                             lesson_plan_id=lesson_plan_id)
        session.add(ts)
        session.flush()
        ts_id = ts.id
        _start_job(session, ts)
    except BaseException:
        session.rollback()
        # remove the file only if no saved row points at it (once committed, the recording is kept)
        if ts_id is None or session.get(TeachingSession, ts_id) is None:
            target.unlink(missing_ok=True)
        raise
    return _out(_load(session, user, ts_id))


@router.get("", response_model=list[TeachingSessionOut])
def list_sessions(user: Student, session: DB):
    query = (select(TeachingSession).where(TeachingSession.student_id == user.id)
             .options(selectinload(TeachingSession.jobs), selectinload(TeachingSession.lesson_plan))
             .order_by(TeachingSession.created_at.desc()))
    return [_out(ts) for ts in session.scalars(query)]


@router.get("/{session_id}", response_model=TeachingSessionOut)
def get_one(session_id: uuid.UUID, user: Student, session: DB):
    return _out(_load(session, user, session_id))


@router.get("/{session_id}/audio")
def audio(session_id: uuid.UUID, user: Student, session: DB) -> FileResponse:
    """The uploaded recording, for playback next to the transcript."""
    ts = _load(session, user, session_id)
    path = settings.upload_dir / ts.audio_path if ts.audio_path else None
    if path is None or not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่มีไฟล์เสียง")
    if path.stat().st_size == 0:  # lost in a crash before it reached the disk
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไฟล์เสียงเสียหาย กรุณาอัปโหลดใหม่")
    return FileResponse(path, media_type=AUDIO_TYPES.get(path.suffix.lstrip("."), "application/octet-stream"),
                        filename=ts.audio_filename, content_disposition_type="inline")


@router.post("/{session_id}/analyze", response_model=TeachingSessionOut)
def retry(session_id: uuid.UUID, user: Student, session: DB):
    """Run the analysis again (after a failure, after fixing the plan, or with a newer model)."""
    ts = _load(session, user, session_id)
    if ts.jobs and ts.jobs[-1].status in ACTIVE:
        raise HTTPException(status.HTTP_409_CONFLICT, "กำลังวิเคราะห์อยู่ รอให้เสร็จก่อน")
    _start_job(session, ts)
    return _out(_load(session, user, session_id))


@router.post("/{session_id}/cancel", response_model=TeachingSessionOut)
def cancel(session_id: uuid.UUID, user: Student, session: DB):
    """Stop the running analysis. The run is dropped, so the recording and the result of an earlier run
    stay; the worker sees the row is gone and stops at its next step."""
    ts = _load(session, user, session_id)
    job = session.scalar(select(AnalysisJob).where(AnalysisJob.session_id == ts.id)
                         .order_by(AnalysisJob.created_at.desc()).limit(1)
                         .with_for_update().execution_options(populate_existing=True))
    if job is None or job.status not in ACTIVE:
        raise HTTPException(status.HTTP_409_CONFLICT, "ไม่มีการวิเคราะห์ที่กำลังทำงานอยู่")
    session.delete(job)
    session.commit()
    session.expire_all()
    return _out(_load(session, user, session_id))


@router.get("/{session_id}/transcript", response_model=TranscriptOut)
def transcript(session_id: uuid.UUID, user: Student, session: DB):
    ts = _load(session, user, session_id)
    done = [j for j in ts.jobs if j.status == JobStatus.done and j.transcript is not None]
    if not done:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ยังไม่มีข้อความถอดเสียง")
    t = done[-1].transcript
    return TranscriptOut(job_id=t.job_id, engine=t.engine, duration_s=t.duration_s,
                         processing_s=t.processing_s, segments=t.segments)


@router.get("/{session_id}/analysis", response_model=AnalysisOut)
def analysis(session_id: uuid.UUID, user: Student, session: DB):
    ts = _load(session, user, session_id)
    done = [j for j in ts.jobs if j.status == JobStatus.done and j.alignment is not None]
    if not done:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ยังไม่มีผลวิเคราะห์เทียบแผน")
    job = done[-1]
    out = AnalysisOut.model_validate(job.alignment)
    out.analyzed_at = job.finished_at or job.alignment.created_at
    segments = job.transcript.segments if job.transcript else []
    # minutes as the plan version now says: a student who adds the minutes afterwards sees the
    # comparison without analysing the clip again
    stages = job.alignment.stages
    version = session.get(LessonPlanVersion, job.alignment.plan_version_id) if job.alignment.plan_version_id else None
    if version is not None:
        out.plan_version_no = version.version_no
        stages = with_plan_minutes(stages, version.structured)
        minutes = {s["code"]: s["planned_min"] for s in stages}
        # the stage details show the same minutes as the timing summary
        out.stages = [st.model_copy(update={"planned_min": minutes.get(st.code, st.planned_min)}) for st in out.stages]
    out.timing = [StageTiming(**t) for t in stage_timing(stages, segments, job.alignment.segment_stages)]
    return out


@router.delete("/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete(session_id: uuid.UUID, user: Student, session: DB):
    ts = _load(session, user, session_id)
    audio_path = ts.audio_path
    session.delete(ts)
    session.commit()
    if audio_path:
        delete_upload(audio_path)
