import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .. import worker
from ..auth import current_user, require_role
from ..config import settings
from ..db import get_session
from ..models import (
    AnalysisJob, Cohort, Enrollment, JobStatus, LessonPlan, SessionKind, StudentGroup, TeachingSession, User, UserRole,
)
from ..schemas import AnalysisOut, JobOut, TeachingSessionIn, TeachingSessionOut, TranscriptOut, UserOut
from ..services.youtube import youtube_id

router = APIRouter(prefix="/teaching-sessions", tags=["teaching sessions"])
DB = Annotated[Session, Depends(get_session)]
ACTIVE = (JobStatus.queued, JobStatus.downloading, JobStatus.transcribing, JobStatus.analyzing)


def _group_labels(session: Session, student_ids) -> dict[uuid.UUID, str]:
    """'CED · กลุ่ม 2' for each student (cohort name, group number)."""
    rows = session.execute(
        select(Enrollment.student_id, Cohort.name, StudentGroup.number)
        .join(Cohort, Enrollment.cohort_id == Cohort.id)
        .outerjoin(StudentGroup, Enrollment.group_id == StudentGroup.id)
        .where(Enrollment.student_id.in_(set(student_ids)))
    )
    return {sid: f"{cohort} · กลุ่ม {number}" if number else f"{cohort} · ยังไม่มีกลุ่ม" for sid, cohort, number in rows}


def _out(ts: TeachingSession, labels: dict[uuid.UUID, str]) -> TeachingSessionOut:
    latest = ts.jobs[-1] if ts.jobs else None
    return TeachingSessionOut(
        id=ts.id, title=ts.title, youtube_url=ts.youtube_url, youtube_id=ts.youtube_id,
        kind=ts.kind.value, week=ts.week, lesson_plan_id=ts.lesson_plan_id,
        lesson_plan_title=ts.lesson_plan.title if ts.lesson_plan else None, group_label=labels.get(ts.student_id),
        student=UserOut.model_validate(ts.student), created_at=ts.created_at,
        latest_job=JobOut.model_validate(latest) if latest else None,
    )


def _one(session: Session, ts: TeachingSession) -> TeachingSessionOut:
    return _out(ts, _group_labels(session, [ts.student_id]))


def _can_view(user: User, ts: TeachingSession) -> bool:
    # Every instructor and admin sees every clip (decided 2026-12-08, same as lesson plans).
    return user.role in (UserRole.admin, UserRole.instructor) or ts.student_id == user.id


def _load(session: Session, user: User, session_id: uuid.UUID) -> TeachingSession:
    ts = session.scalar(select(TeachingSession).where(TeachingSession.id == session_id)
                        .options(selectinload(TeachingSession.jobs), selectinload(TeachingSession.student),
                                 selectinload(TeachingSession.lesson_plan)))
    if ts is None or not _can_view(user, ts):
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
                         youtube_id=video_id, lesson_plan_id=body.lesson_plan_id,
                         kind=SessionKind(body.kind), week=body.week)
    session.add(ts)
    session.flush()
    _start_job(session, ts)
    return _one(session, _load(session, user, ts.id))


@router.get("", response_model=list[TeachingSessionOut])
def list_sessions(user: Annotated[User, Depends(current_user)], session: DB, student_id: uuid.UUID | None = None,
                  mine: bool = False, kind: Literal["weekly", "midterm", "final"] | None = None):
    """Students get their own clips. Staff get every clip; mine=true keeps the groups they are in charge of."""
    query = (select(TeachingSession).options(selectinload(TeachingSession.jobs), selectinload(TeachingSession.student),
                                             selectinload(TeachingSession.lesson_plan))
             .order_by(TeachingSession.created_at.desc()))
    if user.role == UserRole.student:
        query = query.where(TeachingSession.student_id == user.id)
    elif mine:
        in_charge = (select(Enrollment.student_id).join(StudentGroup, Enrollment.group_id == StudentGroup.id)
                     .where(StudentGroup.instructor_id == user.id))
        query = query.where(TeachingSession.student_id.in_(in_charge))
    if student_id is not None:
        query = query.where(TeachingSession.student_id == student_id)
    if kind is not None:
        query = query.where(TeachingSession.kind == SessionKind(kind))
    sessions = list(session.scalars(query))
    labels = _group_labels(session, [ts.student_id for ts in sessions])
    return [_out(ts, labels) for ts in sessions]


@router.get("/{session_id}", response_model=TeachingSessionOut)
def get_one(session_id: uuid.UUID, user: Annotated[User, Depends(current_user)], session: DB):
    return _one(session, _load(session, user, session_id))


@router.post("/{session_id}/analyze", response_model=TeachingSessionOut)
def retry(session_id: uuid.UUID, user: Annotated[User, Depends(current_user)], session: DB):
    """Run the analysis again (after a failure, or with a newer model)."""
    ts = _load(session, user, session_id)
    if user.role == UserRole.student and ts.student_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "ไม่มีสิทธิ์ใช้งานส่วนนี้")
    if ts.jobs and ts.jobs[-1].status in ACTIVE:
        raise HTTPException(status.HTTP_409_CONFLICT, "กำลังวิเคราะห์อยู่ รอให้เสร็จก่อน")
    _start_job(session, ts)
    return _one(session, _load(session, user, session_id))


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
