"""Admin pages (Part 6): rubric versions and AI settings.

Decided with the user (2026-12-09):
- Rubric: see every version, copy one into a new version, edit it (titles, maxima, add/remove items;
  the total must be 100), then activate it. An evaluation keeps the version it was started on.
- AI settings: status only (Ollama, worker, installed models, the analysis queue; never a student's clip),
  the LLM model (one that Ollama has installed) and the longest clip accepted.
"""

import json
import urllib.request
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, selectinload

from ..auth import current_user, require_role
from ..config import settings
from ..db import get_session
from ..models import (
    AnalysisJob, Evaluation, JobStatus, Rubric, RubricCriterion, RubricItem, User, UserRole,
)
from ..schemas import (
    AiSettings, AiStatus, JobFailure, OllamaModel, Phrases, RubricIn, RubricOut, RubricSummary,
)
from ..services import runtime_settings

router = APIRouter(tags=["admin"])
DB = Annotated[Session, Depends(get_session)]
Admin = Annotated[User, Depends(require_role(UserRole.admin))]
TOTAL = 100.0


# --- rubric versions --------------------------------------------------------------------------


def _load(session: Session, rubric_id: uuid.UUID) -> Rubric:
    rubric = session.scalar(select(Rubric).where(Rubric.id == rubric_id)
                            .options(selectinload(Rubric.criteria).selectinload(RubricCriterion.items)))
    if rubric is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบแบบประเมิน")
    return rubric


@router.get("/rubrics", response_model=list[RubricSummary])
def list_rubrics(_: Admin, session: DB):
    rubrics = session.scalars(select(Rubric).options(selectinload(Rubric.criteria).selectinload(RubricCriterion.items))
                              .order_by(Rubric.version.desc()))
    used = dict(session.execute(select(Evaluation.rubric_id, func.count()).group_by(Evaluation.rubric_id)).all())
    return [RubricSummary(
        id=r.id, name=r.name, version=r.version, is_active=r.is_active, created_at=r.created_at,
        criteria_count=len(r.criteria), item_count=sum(len(c.items) for c in r.criteria),
        total=sum(c.max_score for c in r.criteria), evaluation_count=used.get(r.id, 0),
    ) for r in rubrics]


@router.get("/rubrics/{rubric_id}", response_model=RubricOut)
def get_rubric(rubric_id: uuid.UUID, _: Annotated[User, Depends(current_user)], session: DB):
    """Any signed-in user: an evaluation is read against the version it was scored on."""
    return _load(session, rubric_id)


@router.post("/rubrics", response_model=RubricOut, status_code=status.HTTP_201_CREATED)
def create_rubric(body: RubricIn, _: Admin, session: DB):
    """A new, inactive version. Points and sub-items are numbered in order (1, 1.1, 1.2 ...)."""
    for c in body.criteria:
        for item in c.items:
            if item.max_score * 2 != int(item.max_score * 2):
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                                    f"คะแนนเต็มของ \"{item.title}\" ต้องเป็นทีละ 0.5")
    total = sum(i.max_score for c in body.criteria for i in c.items)
    if abs(total - TOTAL) > 1e-9:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"คะแนนเต็มรวมต้องเป็น 100 (ตอนนี้ {total:g})")
    version = (session.scalar(select(func.max(Rubric.version))) or 0) + 1
    rubric = Rubric(name=body.name.strip(), version=version, is_active=False)
    for n, c in enumerate(body.criteria, 1):
        criterion = RubricCriterion(number=n, section=c.section.strip(), form=c.form.strip(), title=c.title.strip(),
                                    max_score=sum(i.max_score for i in c.items), phrases=c.phrases.model_dump())
        criterion.items = [RubricItem(position=k, code=f"{n}.{k}", title=i.title.strip(), max_score=i.max_score)
                           for k, i in enumerate(c.items, 1)]
        rubric.criteria.append(criterion)
    session.add(rubric)
    session.commit()
    return _load(session, rubric.id)


@router.put("/rubrics/{rubric_id}/criteria/{number}/phrases", response_model=RubricOut)
def set_phrases(rubric_id: uuid.UUID, number: int, body: Phrases, _: Admin, session: DB):
    """Phrases carry no score, so they may change on a version that is already in use."""
    criterion = next((c for c in _load(session, rubric_id).criteria if c.number == number), None)
    if criterion is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบข้อประเมิน")
    criterion.phrases = body.model_dump()
    session.commit()
    return _load(session, rubric_id)


@router.post("/rubrics/{rubric_id}/activate", response_model=RubricOut)
def activate_rubric(rubric_id: uuid.UUID, _: Admin, session: DB):
    """New evaluations use this version from now on; ones already started keep theirs."""
    rubric = _load(session, rubric_id)
    session.execute(update(Rubric).where(Rubric.id != rubric.id).values(is_active=False))
    rubric.is_active = True
    session.commit()
    return _load(session, rubric_id)


@router.delete("/rubrics/{rubric_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_rubric(rubric_id: uuid.UUID, _: Admin, session: DB):
    rubric = _load(session, rubric_id)
    if rubric.is_active:
        raise HTTPException(status.HTTP_409_CONFLICT, "ลบแบบประเมินที่ใช้อยู่ไม่ได้")
    if session.scalar(select(func.count()).select_from(Evaluation).where(Evaluation.rubric_id == rubric_id)):
        raise HTTPException(status.HTTP_409_CONFLICT, "มีผลประเมินที่ใช้รุ่นนี้แล้ว จึงลบไม่ได้")
    session.delete(rubric)
    session.commit()


# --- AI settings ------------------------------------------------------------------------------


def ollama_models() -> list[OllamaModel]:
    """Models installed in Ollama. Raises OSError when Ollama cannot be reached."""
    with urllib.request.urlopen(f"{settings.ollama_url}/api/tags", timeout=5) as r:
        tags = json.load(r)
    return sorted((OllamaModel(name=m["name"], size_gb=round(m.get("size", 0) / 1e9, 1))
                   for m in tags.get("models", [])), key=lambda m: m.name)


def worker_alive() -> bool:
    try:
        from ..worker import celery_app
        return bool(celery_app.control.ping(timeout=1.0))
    except Exception:  # broker down
        return False


def _installed(name: str, models: list[OllamaModel]) -> bool:
    names = {m.name for m in models}
    return name in names or f"{name}:latest" in names


@router.get("/admin/ai", response_model=AiStatus)
def ai_status(_: Admin, session: DB):
    try:
        models, error = ollama_models(), None
    except OSError as exc:
        models, error = [], str(exc)
    counts = {s.value: 0 for s in JobStatus}
    counts.update({s.value: n for s, n in session.execute(
        select(AnalysisJob.status, func.count()).group_by(AnalysisJob.status)).all()})
    failures = session.execute(select(AnalysisJob.finished_at, AnalysisJob.error)
                               .where(AnalysisJob.status == JobStatus.failed)
                               .order_by(AnalysisJob.finished_at.desc().nulls_last()).limit(5)).all()
    return AiStatus(
        ollama_ok=error is None, ollama_error=error, models=models, worker_ok=worker_alive(), jobs=counts,
        recent_failures=[JobFailure(finished_at=f, error=e) for f, e in failures],
        settings=AiSettings(**runtime_settings.load(session)), defaults=AiSettings(**runtime_settings.defaults()),
        asr_engine=settings.asr_engine,
    )


@router.put("/admin/ai/settings", response_model=AiSettings)
def save_ai_settings(body: AiSettings, user: Admin, session: DB):
    """Takes effect from the next analysis job; a job already running keeps its settings."""
    try:
        models = ollama_models()
    except OSError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, f"ติดต่อ Ollama ไม่ได้ จึงตรวจโมเดลไม่ได้: {exc}") from exc
    if not _installed(body.llm_model, models):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"ยังไม่ได้ติดตั้งโมเดล {body.llm_model} ใน Ollama")
    runtime_settings.save(session, body.model_dump(), user.id)
    return AiSettings(**runtime_settings.load(session))
