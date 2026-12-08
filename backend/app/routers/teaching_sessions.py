import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .. import worker
from ..auth import current_user, require_role
from ..config import settings
from ..db import get_session
from ..models import (
    AnalysisJob, Enrollment, JobStatus, LessonPlan, StudentGroup, TeachingSession, User, UserRole,
)
from ..schemas import AnalysisOut, JobOut, TeachingSessionIn, TeachingSessionOut, TranscriptOut, UserOut
from ..services.youtube import youtube_id

router = APIRouter(prefix="/teaching-sessions", tags=["teaching sessions"])
DB = Annotated[Session, Depends(get_session)]
ACTIVE = (JobStatus.queued, JobStatus.downloading, JobStatus.transcribing, JobStatus.analyzing)


def _out(ts: TeachingSession) -> TeachingSessionOut:
    latest = ts.jobs[-1] if ts.jobs else None
    return TeachingSessionOut(
        id=ts.id, title=ts.title, youtube_url=ts.youtube_url, youtube_id=ts.youtube_id,
        lesson_plan_id=ts.lesson_plan_id, student=UserOut.model_validate(ts.student), created_at=ts.created_at,
        latest_job=JobOut.model_validate(latest) if latest else None,
    )


def _can_view(session: Session, user: User, ts: TeachingSession) -> bool:
    if user.role == UserRole.admin or ts.student_id == user.id:
        return True
    if user.role == UserRole.instructor:
        # instructors see sessions of students in groups they are in charge of
        return session.scalar(
            select(Enrollment.id).join(StudentGroup, Enrollment.group_id == StudentGroup.id)
            .where(Enrollment.student_id == ts.student_id, StudentGroup.instructor_id == user.id)
        ) is not None
    return False


def _load(session: Session, user: User, session_id: uuid.UUID) -> TeachingSession:
    ts = session.scalar(select(TeachingSession).where(TeachingSession.id == session_id)
                        .options(selectinload(TeachingSession.jobs), selectinload(TeachingSession.student)))
    if ts is None or not _can_view(session, user, ts):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบการฝึกสอนนี้")
    return ts


def _start_job(session: Session, ts: TeachingSession) -> None:
    job = AnalysisJob(session_id=ts.id, engine=settings.asr_engine, status=JobStatus.queued, progress=0)
    session.add(job)
    session.commit()
    worker.enqueue(job.id)
    session.refresh(ts)


@router.post("", response_model=TeachingSessionOut, status_code=status.HTTP_201_CREATED)
def submit(body: TeachingSessionIn, user: Annotated[User, Depends(require_role(UserRole.student))], session: DB):
    """A student submits a YouTube link of their teaching; analysis starts in the background."""
    video_id = youtube_id(body.youtube_url)
    if video_id is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "ลิงก์ไม่ใช่คลิป YouTube")
    if body.lesson_plan_id is not None:
        plan = session.get(LessonPlan, body.lesson_plan_id)
        if plan is None or plan.owner_id != user.id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "ไม่พบแผนการสอนนี้ในบัญชีของคุณ")
    ts = TeachingSession(student_id=user.id, title=body.title.strip(), youtube_url=body.youtube_url.strip(),
                         youtube_id=video_id, lesson_plan_id=body.lesson_plan_id)
    session.add(ts)
    session.flush()
    _start_job(session, ts)
    return _out(_load(session, user, ts.id))


@router.get("", response_model=list[TeachingSessionOut])
def list_sessions(user: Annotated[User, Depends(current_user)], session: DB, student_id: uuid.UUID | None = None):
    query = (select(TeachingSession).options(selectinload(TeachingSession.jobs), selectinload(TeachingSession.student))
             .order_by(TeachingSession.created_at.desc()))
    if user.role == UserRole.student:
        query = query.where(TeachingSession.student_id == user.id)
    elif user.role == UserRole.instructor:
        mine = (select(Enrollment.student_id).join(StudentGroup, Enrollment.group_id == StudentGroup.id)
                .where(StudentGroup.instructor_id == user.id))
        query = query.where(TeachingSession.student_id.in_(mine))
    if student_id is not None:
        query = query.where(TeachingSession.student_id == student_id)
    return [_out(ts) for ts in session.scalars(query)]


@router.get("/{session_id}", response_model=TeachingSessionOut)
def get_one(session_id: uuid.UUID, user: Annotated[User, Depends(current_user)], session: DB):
    return _out(_load(session, user, session_id))


@router.post("/{session_id}/analyze", response_model=TeachingSessionOut)
def retry(session_id: uuid.UUID, user: Annotated[User, Depends(current_user)], session: DB):
    """Run the analysis again (after a failure, or with a newer model)."""
    ts = _load(session, user, session_id)
    if user.role == UserRole.student and ts.student_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "ไม่มีสิทธิ์ใช้งานส่วนนี้")
    if ts.jobs and ts.jobs[-1].status in ACTIVE:
        raise HTTPException(status.HTTP_409_CONFLICT, "กำลังวิเคราะห์อยู่ รอให้เสร็จก่อน")
    _start_job(session, ts)
    return _out(_load(session, user, session_id))


@router.get("/{session_id}/transcript", response_model=TranscriptOut)
def transcript(session_id: uuid.UUID, user: Annotated[User, Depends(current_user)], session: DB):
    ts = _load(session, user, session_id)
    done = [j for j in ts.jobs if j.status == JobStatus.done and j.transcript is not None]
    if not done:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ยังไม่มีข้อความถอดเสียง")
    t = done[-1].transcript
    return TranscriptOut(job_id=t.job_id, engine=t.engine, duration_s=t.duration_s,
                         processing_s=t.processing_s, segments=t.segments)


@router.get("/{session_id}/analysis", response_model=AnalysisOut)
def analysis(session_id: uuid.UUID, user: Annotated[User, Depends(current_user)], session: DB):
    ts = _load(session, user, session_id)
    done = [j for j in ts.jobs if j.status == JobStatus.done and j.alignment is not None]
    if not done:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ยังไม่มีผลวิเคราะห์เทียบแผน")
    return done[-1].alignment


@router.delete("/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete(session_id: uuid.UUID, user: Annotated[User, Depends(require_role(UserRole.student))], session: DB):
    ts = _load(session, user, session_id)
    if ts.student_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "ไม่มีสิทธิ์ใช้งานส่วนนี้")
    session.delete(ts)
    session.commit()
