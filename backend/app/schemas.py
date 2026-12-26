import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, BeforeValidator, ConfigDict, Field, computed_field, model_validator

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
    access_request: str | None = None
    # signed in through KMUTNB SSO: the top bar then shows the person's name
    sso_subject: str | None = Field(default=None, exclude=True)

    @computed_field
    @property
    def sso(self) -> bool:
        return self.sso_subject is not None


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
    cohort_count: int = 0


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


class CoursePatch(BaseModel):
    code: str | None = Field(None, min_length=1, max_length=40)
    name: str | None = Field(None, min_length=1, max_length=200)
    academic_year: int | None = Field(None, ge=2500, le=2700)
    semester: int | None = Field(None, ge=1, le=3)


class CohortIn(BaseModel):
    name: str = Field(min_length=1, max_length=80, description="ชื่อห้องตรงกับชื่อแผ่นงานในไฟล์รายชื่อ เช่น CED-3DERA")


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
    source: Literal["youtube", "audio"]
    youtube_url: str | None
    youtube_id: str | None
    audio_filename: str | None
    audio_size: int | None
    lesson_plan_id: uuid.UUID | None
    lesson_plan_title: str | None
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


class StageTiming(BaseModel):
    """Time in a stage against the plan (computed from the stored labels, see services/timing.py)."""

    code: Literal["M", "I", "A", "P"]
    planned_min: float | None
    actual_min: float
    diff_min: float | None
    status: Literal["on_time", "over", "under", "missing", "no_plan"]
    start_s: float | None


class AnalysisOut(BaseModel):
    """LLM advice only: the evaluator makes the decision."""

    model_config = ConfigDict(from_attributes=True)

    job_id: uuid.UUID
    plan_version_id: uuid.UUID | None
    plan_version_no: int | None = None  # "เทียบกับแผนฉบับที่ 3"
    analyzed_at: datetime | None = None  # when the job finished
    model: str
    processing_s: float
    segment_stages: list[Literal["M", "I", "A", "P", "O"]]
    stages: list[StageAlignment]
    timing: list[StageTiming] = []
    created_at: datetime


# --- Part 4: evaluation ---------------------------------------------------------------------

ExamKindLit = Literal["midterm", "final"]


class RubricItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    code: str
    title: str
    max_score: float


# one line of a comment, spaces tidied
Phrase = Annotated[str, BeforeValidator(lambda v: " ".join(v.split()) if isinstance(v, str) else v),
                   Field(min_length=1, max_length=120)]


class Phrases(BaseModel):
    """Comments an evaluator can press for a point of the form."""

    good: list[Phrase] = Field(default=[], max_length=20)
    fair: list[Phrase] = Field(default=[], max_length=20)
    improve: list[Phrase] = Field(default=[], max_length=20)

    @model_validator(mode="after")
    def once_each(self):
        seen: set[str] = set()
        for tone in ("good", "fair", "improve"):
            setattr(self, tone, [p for p in getattr(self, tone) if not (p in seen or seen.add(p))])
        return self


class CommentPhraseIn(BaseModel):
    criterion: str = Field(min_length=1, max_length=300)
    tone: Literal["good", "fair", "improve"]
    text: Phrase


class CommentPhraseOut(CommentPhraseIn):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID


class FrequentPhrases(BaseModel):
    criterion: str  # the title of the point
    texts: list[str]


class RubricCriterionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    number: int
    section: str
    form: str
    title: str
    max_score: float
    items: list[RubricItemOut]
    phrases: Phrases


class RubricOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    version: int
    criteria: list[RubricCriterionOut]


class PersonOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    full_name: str


class CommitteeIn(BaseModel):
    instructor_ids: list[uuid.UUID] = Field(max_length=10)


class ExamStartIn(BaseModel):
    starts_at: AwareDatetime | None


class ExamEntriesIn(BaseModel):
    open: bool


class ExamRoomPatch(BaseModel):
    place: str | None = Field(None, max_length=80)


class SeatIn(BaseModel):
    room_id: uuid.UUID | None


class ExamCallIn(BaseModel):
    enrollment_id: uuid.UUID | None  # whose turn it is; null: nobody has been called


class ExamOrderIn(BaseModel):
    enrollment_ids: list[uuid.UUID] = Field(max_length=200)  # first to teach first; empty clears the order


PairMode = Literal["instructor", "student", "score"]
ExamRoomStatus = Literal["waiting", "running", "ended"]


class PairModeIn(BaseModel):
    mode: PairMode


class PairIn(BaseModel):
    enrollment_ids: list[uuid.UUID] = Field(min_length=2, max_length=3)


class PairRequestIn(BaseModel):
    enrollment_id: uuid.UUID  # the student's own
    partner_id: uuid.UUID


class ExamStudent(BaseModel):
    enrollment_id: uuid.UUID
    seq: int
    student_id: uuid.UUID
    student_number: str | None
    full_name: str
    group_number: int | None
    final_team: int | None
    # this instructor's own evaluation of the student, if started
    my_evaluation_id: uuid.UUID | None = None
    my_status: Literal["draft", "submitted"] | None = None
    my_total: float | None = None
    submitted_count: int = 0
    # of those, by someone no longer on the student's committee (the student changed room, or it was edited)
    former_count: int = 0
    advisor: PersonOut | None  # the instructor of their practice group
    # who scores this student: the room's committee (in the midterm, without the advisor)
    committee_count: int
    can_evaluate: bool
    subject: str | None
    topic: str | None
    order: int | None  # when they teach in their exam group


class ExamRoomOut(BaseModel):
    id: uuid.UUID
    number: int
    place: str | None
    status: ExamRoomStatus
    started_at: datetime | None
    started_by: PersonOut | None
    ended_at: datetime | None
    now_order: int | None  # the place in the order that is teaching now
    committee: list[PersonOut]
    i_am_committee: bool
    students: list[ExamStudent]


class ExamClass(BaseModel):
    cohort_id: uuid.UUID
    cohort: str
    starts_at: datetime | None
    entries_open_at: datetime | None
    rooms: list[ExamRoomOut]
    unseated: list[ExamStudent]


class ExamBoard(BaseModel):
    course_id: uuid.UUID
    kind: ExamKindLit
    pair_mode: PairMode
    classes: list[ExamClass]
    instructors: list[PersonOut]


class PairPerson(BaseModel):
    enrollment_id: uuid.UUID
    full_name: str
    student_number: str | None


class ScoredPerson(PairPerson):
    score: float | None  # the average of the midterm results sent so far


class ScorePairs(BaseModel):
    """The pairs the midterm scores suggest, the stronger student first, and who is left out of them."""

    pairs: list[list[ScoredPerson]]
    waiting: list[ScoredPerson]


class QueuePlace(BaseModel):
    order: int
    names: list[str]  # a pair in the final


class MyExamRoom(BaseModel):
    kind: ExamKindLit
    number: int
    place: str | None
    starts_at: datetime | None
    ended_at: datetime | None
    status: ExamRoomStatus
    order: int | None
    now_order: int | None  # the place that is teaching now
    queue: list[QueuePlace]


class ExamEntryIn(BaseModel):
    subject: str = Field(min_length=1, max_length=200)
    topic: str = Field(min_length=1, max_length=300)


class MyExamEntry(BaseModel):
    kind: ExamKindLit
    subject: str | None
    topic: str | None
    open: bool  # the instructor lets students fill it in
    can_edit: bool


class MyExam(BaseModel):
    enrollment_id: uuid.UUID
    course: str
    term: str
    cohort: str
    pair_mode: PairMode
    team: int | None
    partners: list[PairPerson]
    asked: PairPerson | None  # waiting for this classmate to accept
    incoming: list[PairPerson]
    candidates: list[PairPerson]
    rooms: list[MyExamRoom]
    entries: list[MyExamEntry]


class ScoreIn(BaseModel):
    item_id: uuid.UUID
    score: float = Field(ge=0)


class EvaluationIn(BaseModel):
    scores: list[ScoreIn] = Field(default_factory=list, max_length=200)
    criterion_comments: dict[str, str] = Field(default_factory=dict)
    comment: str | None = Field(None, max_length=4000)


class CriterionTotal(BaseModel):
    number: int
    score: float | None
    max_score: float


class EvaluationOut(BaseModel):
    id: uuid.UUID | None
    rubric_id: uuid.UUID
    kind: ExamKindLit
    enrollment_id: uuid.UUID
    student: PersonOut
    student_number: str | None
    group_number: int | None
    cohort: str
    final_team: int | None
    teammates: list[PersonOut]
    evaluator: PersonOut
    status: Literal["draft", "submitted"] | None
    subject: str | None  # filled in by the student
    topic: str | None
    taught_on: date | None  # older evaluations only
    scores: dict[str, float]  # item_id -> score
    criterion_comments: dict[str, str]
    comment: str | None
    total: float | None
    criteria: list[CriterionTotal]
    scored_items: int
    item_count: int
    updated_at: datetime | None
    submitted_at: datetime | None


class ExamResult(BaseModel):
    """What the student sees for one exam: each submitted evaluation and the average."""

    kind: ExamKindLit
    enrollment_id: uuid.UUID  # the key that ties results and feedback together (names repeat across terms)
    course_id: uuid.UUID
    course: str
    term: str  # "1/2569"
    cohort: str
    evaluations: list[EvaluationOut]
    average_total: float | None
    average_criteria: list[CriterionTotal]


class WeeklyFeedbackIn(BaseModel):
    comment: str = Field(min_length=1, max_length=4000)


class WeeklyFeedbackOut(BaseModel):
    id: uuid.UUID
    week: int
    comment: str
    instructor: PersonOut
    updated_at: datetime


class WeeklyStudent(BaseModel):
    enrollment_id: uuid.UUID
    course_id: uuid.UUID
    course: str
    term: str
    cohort: str
    group_id: uuid.UUID | None
    group_number: int | None
    seq: int
    student_number: str | None
    full_name: str
    feedback: list[WeeklyFeedbackOut]


class MyWeeklyFeedback(BaseModel):
    enrollment_id: uuid.UUID
    course_id: uuid.UUID
    course: str
    term: str
    cohort: str
    feedback: list[WeeklyFeedbackOut]


# --- dashboards (Part 5) ------------------------------------------------------------------------


class ExamSummary(BaseModel):
    """One student's exam: the average of the submitted evaluations."""

    submitted: int
    # of those, by someone not on the student's present committee; they still count in the average
    former: int = 0
    committee: int
    average_total: float | None
    criteria: list[CriterionTotal]


class ProgressStudent(BaseModel):
    enrollment_id: uuid.UUID
    cohort: str
    group_number: int | None
    group_instructor: str | None
    seq: int
    student_number: str | None
    full_name: str
    final_team: int | None
    feedback_weeks: list[int]
    latest_feedback: WeeklyFeedbackOut | None
    midterm: ExamSummary
    final: ExamSummary


class CourseProgress(BaseModel):
    course_id: uuid.UUID
    rubric_id: uuid.UUID
    students: list[ProgressStudent]


class EvaluatorScore(BaseModel):
    evaluator: PersonOut
    total: float
    criteria: list[CriterionTotal]


class ComparedStudent(BaseModel):
    enrollment_id: uuid.UUID
    cohort: str
    group_number: int | None
    student_number: str | None
    full_name: str
    scores: list[EvaluatorScore]
    average: float | None
    spread: float | None
    flagged: bool


class EvaluatorTendency(BaseModel):
    evaluator: PersonOut
    evaluated: int
    mean_total: float
    mean_difference: float | None
    compared: int


class EvaluatorComparison(BaseModel):
    course_id: uuid.UUID
    rubric_id: uuid.UUID
    kind: ExamKindLit
    threshold: float
    students: list[ComparedStudent]
    evaluators: list[EvaluatorTendency]


# --- admin: rubric versions and AI settings (Part 6) ---------------------------------------------


class RubricSummary(BaseModel):
    id: uuid.UUID
    name: str
    version: int
    is_active: bool
    created_at: datetime
    criteria_count: int
    item_count: int
    total: float
    evaluation_count: int


class RubricItemIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    max_score: float = Field(gt=0, le=50)


class RubricCriterionIn(BaseModel):
    section: str = Field(min_length=1, max_length=80)
    form: str = Field(default="", max_length=4)
    title: str = Field(min_length=1, max_length=300)
    items: list[RubricItemIn] = Field(min_length=1, max_length=30)
    phrases: Phrases = Phrases()


class RubricIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    criteria: list[RubricCriterionIn] = Field(min_length=1, max_length=30)


class OllamaModel(BaseModel):
    name: str
    size_gb: float


class JobFailure(BaseModel):
    finished_at: datetime | None
    error: str | None


class AiSettings(BaseModel):
    llm_model: str = Field(min_length=1, max_length=200)
    max_video_minutes: int = Field(ge=10, le=180)


class AiStatus(BaseModel):
    ollama_ok: bool
    ollama_error: str | None
    models: list[OllamaModel]
    worker_ok: bool
    jobs: dict[str, int]
    recent_failures: list[JobFailure]
    settings: AiSettings
    defaults: AiSettings
    asr_engine: str


class PracticePlan(BaseModel):
    id: uuid.UUID
    title: str
    latest_version: int
    updated_at: datetime


class PracticeStage(BaseModel):
    code: Literal["M", "I", "A", "P"]
    alignment: Literal["high", "medium", "low", "none"]
    timing: Literal["on_time", "over", "under", "missing", "no_plan"]


class PracticeResult(BaseModel):
    """How one practice went, stage by stage: levels only, no clip, title, transcript or comments."""

    practised_at: datetime
    stages: list[PracticeStage]


class PracticeStudent(BaseModel):
    """What a student has done to practise: plans uploaded and how often they checked a clip with the AI.

    The clips and the AI's text stay the student's own (decided 2026-12-08). The instructor of their practice group
    also gets the levels of each practice, to see who is improving (2026-12-26).
    """

    enrollment_id: uuid.UUID
    cohort: str
    group_number: int | None
    seq: int
    student_number: str | None
    full_name: str
    plans: list[PracticePlan]
    sessions: int
    analyzed: int
    last_practice_at: datetime | None
    results: list[PracticeResult]  # oldest first; empty for another instructor's students


AttendanceStatus = Literal["present", "late", "absent", "leave"]


class AttendanceMark(BaseModel):
    student_id: uuid.UUID
    week: int = Field(ge=1, le=20)
    # null clears the mark
    status: AttendanceStatus | None


class AttendanceRow(BaseModel):
    seq: int
    group_number: int | None
    student: UserOut
    status: AttendanceStatus | None
    marked_at: datetime | None
    # the student's marks over all weeks so far, e.g. {"present": 3, "absent": 1}
    totals: dict[str, int]


class AttendanceSheet(BaseModel):
    cohort_id: uuid.UUID
    week: int
    rows: list[AttendanceRow]
