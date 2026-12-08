import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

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
    # true once the student has checked and corrected the stages by hand
    edited_by_owner: bool = False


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


class PlanOwner(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    full_name: str
    student_number: str | None


class LessonPlanSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    latest_version: int
    owner: PlanOwner
    stage_count: int
    duration_minutes: int
    edited_by_owner: bool
    created_at: datetime
    updated_at: datetime


class StageEdit(BaseModel):
    code: Literal["M", "I", "A", "P"]
    content: str = Field(max_length=4000)
    minutes: float | None = Field(None, ge=0, le=600)


class StructureEdit(BaseModel):
    """The student's corrections to the stages the extractor found (applied to the latest version)."""

    title: str = Field(min_length=1, max_length=200)
    duration_minutes: int = Field(ge=1, le=600)
    objectives: str = Field("", max_length=4000)
    assessment: str = Field("", max_length=4000)
    stages: list[StageEdit] = Field(min_length=1, max_length=4)


class LessonPlanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    owner_id: uuid.UUID
    owner: PlanOwner
    title: str
    created_at: datetime
    updated_at: datetime
    versions: list[LessonPlanVersionOut]


class LessonPlanTextOut(BaseModel):
    version_no: int
    extracted_text: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    full_name: str
    role: Literal["student", "instructor", "admin"]
    student_number: str | None
    must_change_password: bool
    is_active: bool


class CourseIn(BaseModel):
    code: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=200)
    academic_year: int = Field(ge=2500, le=2700, description="ปีการศึกษา (พ.ศ.)")
    semester: int = Field(ge=1, le=3)


class CourseSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    code: str
    name: str
    academic_year: int
    semester: int
    student_count: int = 0


class GroupOut(BaseModel):
    id: uuid.UUID
    number: int
    room: str | None
    schedule: str | None
    instructor: UserOut | None
    student_count: int


class EnrollmentOut(BaseModel):
    seq: int
    group_number: int | None
    student: UserOut


class CohortOut(BaseModel):
    id: uuid.UUID
    name: str
    groups: list[GroupOut]
    students: list[EnrollmentOut]


class CourseDetail(CourseSummary):
    cohorts: list[CohortOut]


class GroupPatch(BaseModel):
    room: str | None = Field(None, max_length=80)
    schedule: str | None = Field(None, max_length=80)
    instructor_id: uuid.UUID | None = None


class ImportCohortReport(BaseModel):
    name: str
    students: int
    groups: int
    ungrouped: int


class ImportReport(BaseModel):
    dry_run: bool
    cohorts: list[ImportCohortReport]
    new_accounts: int
    existing_accounts: int
    warnings: list[str]


class GroupIn(BaseModel):
    room: str | None = Field(None, max_length=80)
    schedule: str | None = Field(None, max_length=80)


class EnrollmentPatch(BaseModel):
    # None takes the student out of every group
    group_id: uuid.UUID | None


class TeachingSessionIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    youtube_url: str = Field(min_length=1, max_length=300)
    lesson_plan_id: uuid.UUID | None = None
    kind: Literal["weekly", "midterm", "final"] = "weekly"
    week: int | None = Field(None, ge=1, le=20)

    @model_validator(mode="after")
    def week_only_for_weekly(self):
        if self.kind == "weekly" and self.week is None:
            raise ValueError("ระบุสัปดาห์ของการซ้อมสอน")
        if self.kind != "weekly":
            self.week = None
        return self


class JobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    status: Literal["queued", "downloading", "transcribing", "analyzing", "done", "failed"]
    progress: int
    engine: str
    error: str | None
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None


class TeachingSessionOut(BaseModel):
    id: uuid.UUID
    title: str
    youtube_url: str
    youtube_id: str
    kind: Literal["weekly", "midterm", "final"]
    week: int | None
    lesson_plan_id: uuid.UUID | None
    lesson_plan_title: str | None
    group_label: str | None
    student: UserOut
    created_at: datetime
    latest_job: JobOut | None


class TranscriptSegment(BaseModel):
    start: float
    end: float
    text: str


class TranscriptOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    job_id: uuid.UUID
    engine: str
    duration_s: float
    processing_s: float
    segments: list[TranscriptSegment]


class StageAlignment(BaseModel):
    code: Literal["M", "I", "A", "P"]
    planned_min: float | None
    actual_min: float
    start_s: float | None
    end_s: float | None
    segment_count: int
    alignment: Literal["high", "medium", "low", "none"]
    taught: list[str]
    missing: list[str]
    comment: str


class AnalysisOut(BaseModel):
    """LLM advice only: the evaluator makes the decision."""

    model_config = ConfigDict(from_attributes=True)

    job_id: uuid.UUID
    plan_version_id: uuid.UUID | None
    model: str
    processing_s: float
    segment_stages: list[Literal["M", "I", "A", "P", "O"]]
    stages: list[StageAlignment]
    created_at: datetime
