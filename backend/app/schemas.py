import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Confidence = Literal["low", "medium", "high"]


class MiapStage(BaseModel):
    """One stage of the M-I-A-P teaching model as written in the plan."""

    code: Literal["M", "I", "A", "P"]
    name: Literal["Motivation", "Information", "Application", "Progress"]
    content: str = Field(description="Activities the plan lists for this stage")
    minutes: float | None = Field(None, description="Planned minutes, when the plan states them")


class StructuredPlan(BaseModel):
    """A lesson plan turned into JSON. This is what the LLM later compares with the transcript."""

    schema_version: Literal["lesson-plan/v1"] = "lesson-plan/v1"
    title: str
    course: str | None
    learner_level: str | None
    duration_minutes: int
    objectives: str
    stages: list[MiapStage]
    assessment: str
    time_source: Literal["stage-table", "total-only", "default"]
    mapping_confidence: Confidence
    warnings: list[str]


class ExtractionMeta(BaseModel):
    page_count: int | None
    confidence: Confidence
    warnings: list[str]
    table_rows: list[list[str]]


class LessonPlanVersionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    version_no: int
    original_filename: str
    file_format: str
    file_size: int
    sha256: str
    extraction_meta: ExtractionMeta
    structured: StructuredPlan
    created_at: datetime


class LessonPlanSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    latest_version: int
    created_at: datetime
    updated_at: datetime


class LessonPlanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    owner_id: uuid.UUID
    title: str
    created_at: datetime
    updated_at: datetime
    versions: list[LessonPlanVersionOut]


class LessonPlanTextOut(BaseModel):
    version_no: int
    extracted_text: str
