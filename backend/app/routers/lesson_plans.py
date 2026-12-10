import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..auth import current_user, require_role
from ..config import settings
from ..db import get_session
from ..models import LessonPlan, LessonPlanVersion, User, UserRole
from ..schemas import (
    LessonPlanOut, LessonPlanSummary, LessonPlanTextOut, LessonPlanVersionOut, PlanOwner, StructureEdit,
)
from ..services.extraction import ExtractionError, extract_document
from ..services.miap_mapping import structure_plan
from ..services.storage import delete_upload, save_upload

router = APIRouter(prefix="/lesson-plans", tags=["lesson-plans"])

SessionDep = Annotated[Session, Depends(get_session)]
Student = Annotated[User, Depends(require_role(UserRole.student))]
AnyUser = Annotated[User, Depends(current_user)]
MEDIA_TYPES = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


async def _read_limited(file: UploadFile) -> bytes:
    data = await file.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "ไฟล์ต้องไม่เกิน 20 MB")
    if not data:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "ไฟล์ว่าง")
    return data


async def _build_version(user: User, file: UploadFile, version_no: int) -> LessonPlanVersion:
    filename = (file.filename or "plan").strip()[:255]
    data = await _read_limited(file)
    try:
        extraction = extract_document(filename, data)
    except ExtractionError as error:
        code = status.HTTP_415_UNSUPPORTED_MEDIA_TYPE if error.code == "unsupported" else status.HTTP_422_UNPROCESSABLE_ENTITY
        raise HTTPException(code, {"code": error.code, "message": str(error)}) from error
    structured = structure_plan(extraction.text, filename, extraction.table_rows, extraction.stage_grid)
    path, digest = save_upload(user.id, extraction.file_format, data)
    return LessonPlanVersion(
        version_no=version_no,
        original_filename=filename,
        file_format=extraction.file_format,
        file_path=path,
        file_size=len(data),
        sha256=digest,
        extracted_text=extraction.text,
        extraction_meta={
            "page_count": extraction.page_count,
            "confidence": extraction.confidence,
            "warnings": extraction.warnings,
            "table_rows": extraction.table_rows,
            "stage_grid": extraction.stage_grid,
        },
        structured=structured.model_dump(),
    )


def _commit_or_remove_file(session: Session, version: LessonPlanVersion) -> None:
    try:
        session.commit()
    except Exception:
        session.rollback()
        delete_upload(version.file_path)
        raise


def _load_plan(session: Session, plan_id: uuid.UUID, user: User) -> LessonPlan:
    plan = session.scalar(
        select(LessonPlan).where(LessonPlan.id == plan_id)
        .options(selectinload(LessonPlan.versions), selectinload(LessonPlan.owner))
    )
    # Every instructor and admin can read every plan (decided 2026-12-08).
    if plan is None or (user.role == UserRole.student and plan.owner_id != user.id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบแผนการสอน")
    return plan


def _version(plan: LessonPlan, version_no: int) -> LessonPlanVersion:
    version = next((v for v in plan.versions if v.version_no == version_no), None)
    if version is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบเวอร์ชันนี้")
    return version


@router.post("", response_model=LessonPlanOut, status_code=status.HTTP_201_CREATED)
async def upload_lesson_plan(file: UploadFile, user: Student, session: SessionDep) -> LessonPlan:
    """Upload a new lesson plan (PDF or DOCX). Its text is extracted and stored as MIAP JSON."""
    version = await _build_version(user, file, version_no=1)
    plan = LessonPlan(owner_id=user.id, title=version.structured["title"], versions=[version])
    session.add(plan)
    _commit_or_remove_file(session, version)
    return _load_plan(session, plan.id, user)


@router.post("/{plan_id}/versions", response_model=LessonPlanVersionOut, status_code=status.HTTP_201_CREATED)
async def upload_new_version(plan_id: uuid.UUID, file: UploadFile, user: Student, session: SessionDep) -> LessonPlanVersion:
    """Upload a revised file of an existing plan. Earlier versions are kept."""
    plan = _load_plan(session, plan_id, user)
    next_no = (session.scalar(select(func.max(LessonPlanVersion.version_no)).where(LessonPlanVersion.plan_id == plan.id)) or 0) + 1
    version = await _build_version(user, file, version_no=next_no)
    plan.versions.append(version)
    plan.title = version.structured["title"]
    _commit_or_remove_file(session, version)
    return version


@router.get("", response_model=list[LessonPlanSummary])
def list_lesson_plans(user: AnyUser, session: SessionDep) -> list[LessonPlanSummary]:
    # Every instructor and admin sees every plan (decided 2026-12-08); students see their own.
    query = (
        select(LessonPlan)
        .options(selectinload(LessonPlan.versions), selectinload(LessonPlan.owner))
        .order_by(LessonPlan.updated_at.desc())
    )
    if user.role == UserRole.student:
        query = query.where(LessonPlan.owner_id == user.id)
    out = []
    for plan in session.scalars(query):
        latest = plan.versions[-1].structured
        out.append(LessonPlanSummary(
            id=plan.id, title=plan.title, latest_version=plan.versions[-1].version_no,
            owner=PlanOwner.model_validate(plan.owner), stage_count=len(latest.get("stages", [])),
            duration_minutes=latest.get("duration_minutes", 0), edited_by_owner=latest.get("edited_by_owner", False),
            created_at=plan.created_at, updated_at=plan.updated_at,
        ))
    return out


@router.get("/{plan_id}", response_model=LessonPlanOut)
def get_lesson_plan(plan_id: uuid.UUID, user: AnyUser, session: SessionDep) -> LessonPlan:
    return _load_plan(session, plan_id, user)


STAGE_NAMES = {"M": "Motivation", "I": "Information", "A": "Application", "P": "Progress"}


@router.put("/{plan_id}/structure", response_model=LessonPlanOut)
def edit_structure(plan_id: uuid.UUID, body: StructureEdit, user: Student, session: SessionDep) -> LessonPlan:
    """Correct the M-I-A-P stages of the latest version. The LLM compares clips with this."""
    plan = _load_plan(session, plan_id, user)
    codes = [s.code for s in body.stages]
    if len(set(codes)) != len(codes):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "ขั้นการสอนซ้ำกัน")
    order = "MIAP"
    version = plan.versions[-1]
    structured = dict(version.structured)
    structured.update(
        title=body.title.strip(), duration_minutes=body.duration_minutes,
        objectives=body.objectives.strip(), assessment=body.assessment.strip(), edited_by_owner=True,
        time_source="stage-table" if all(s.minutes is not None for s in body.stages) else structured.get("time_source", "default"),
        stages=[{"code": s.code, "name": STAGE_NAMES[s.code], "content": s.content.strip(), "minutes": s.minutes}
                for s in sorted(body.stages, key=lambda s: order.index(s.code))],
    )
    version.structured = structured
    plan.title = structured["title"]
    session.commit()
    return _load_plan(session, plan.id, user)


@router.delete("/{plan_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_plan(plan_id: uuid.UUID, user: Student, session: SessionDep) -> None:
    """Delete a plan and its files. Clips linked to it keep their analyses but lose the link."""
    plan = _load_plan(session, plan_id, user)
    paths = [v.file_path for v in plan.versions]
    session.delete(plan)
    session.commit()
    for path in paths:
        delete_upload(path)


@router.get("/{plan_id}/versions/{version_no}/text", response_model=LessonPlanTextOut)
def get_version_text(plan_id: uuid.UUID, version_no: int, user: AnyUser, session: SessionDep) -> dict:
    version = _version(_load_plan(session, plan_id, user), version_no)
    return {"version_no": version.version_no, "extracted_text": version.extracted_text}


@router.get("/{plan_id}/versions/{version_no}/file")
def download_version_file(plan_id: uuid.UUID, version_no: int, user: AnyUser, session: SessionDep) -> FileResponse:
    version = _version(_load_plan(session, plan_id, user), version_no)
    path = settings.upload_dir / version.file_path
    if not path.is_file():
        raise HTTPException(status.HTTP_410_GONE, "ไฟล์ต้นฉบับถูกลบแล้ว")
    return FileResponse(path, media_type=MEDIA_TYPES[version.file_format], filename=version.original_filename)
