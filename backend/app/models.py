import enum
import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, Enum, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


class UserRole(str, enum.Enum):
    student = "student"
    instructor = "instructor"
    admin = "admin"


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    full_name: Mapped[str] = mapped_column(String(200))
    role: Mapped[UserRole] = mapped_column(Enum(UserRole, name="user_role"))
    student_number: Mapped[str | None] = mapped_column(String(20), unique=True)
    # Local login (until SSO); empty for SSO-only accounts.
    password_hash: Mapped[str | None] = mapped_column(String(255))
    # Subject id from KMUTNB SSO, filled once SSO is connected.
    sso_subject: Mapped[str | None] = mapped_column(String(255), unique=True)
    is_active: Mapped[bool] = mapped_column(default=True)
    # True until the user replaces the initial password (the student number).
    must_change_password: Mapped[bool] = mapped_column(default=False)
    # staff who came in through KMUTNB SSO without an account: new / pending / rejected
    # (inactive until an admin approves; NULL for every ordinary account)
    access_request: Mapped[str | None] = mapped_column(String(10))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class LessonPlan(Base):
    __tablename__ = "lesson_plans"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    owner: Mapped["User"] = relationship()
    versions: Mapped[list["LessonPlanVersion"]] = relationship(
        back_populates="plan", order_by="LessonPlanVersion.version_no", cascade="all, delete-orphan"
    )


class LessonPlanVersion(Base):
    """One uploaded file of a lesson plan. A re-upload adds a version; old ones stay for history."""

    __tablename__ = "lesson_plan_versions"
    __table_args__ = (UniqueConstraint("plan_id", "version_no"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    plan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("lesson_plans.id", ondelete="CASCADE"), index=True)
    version_no: Mapped[int] = mapped_column(Integer)
    original_filename: Mapped[str] = mapped_column(String(255))
    file_format: Mapped[str] = mapped_column(String(8))
    file_path: Mapped[str] = mapped_column(String(500))
    file_size: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    extracted_text: Mapped[str] = mapped_column(Text)
    # page count, confidence, warnings and table rows from the extractor
    extraction_meta: Mapped[dict] = mapped_column(JSONB)
    # the plan as JSON (schemas.StructuredPlan): objectives and M-I-A-P stages
    structured: Mapped[dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    plan: Mapped[LessonPlan] = relationship(back_populates="versions")


class AuthSession(Base):
    """A login session. The cookie holds a random token; only its SHA-256 is stored."""

    __tablename__ = "auth_sessions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    user: Mapped[User] = relationship()


class Course(Base):
    """A section of the teaching practice course in one semester, created by an admin."""

    __tablename__ = "courses"
    __table_args__ = (UniqueConstraint("code", "academic_year", "semester"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(200))
    academic_year: Mapped[int] = mapped_column(Integer)
    semester: Mapped[int] = mapped_column(Integer)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # who makes the pairs of the final this year: "instructor" or "student"
    pair_mode: Mapped[str] = mapped_column(String(10), default="instructor", server_default="instructor")

    cohorts: Mapped[list["Cohort"]] = relationship(
        back_populates="course", order_by="Cohort.name", cascade="all, delete-orphan"
    )


class Cohort(Base):
    """One class of students in a course, e.g. CED-2DERA (one sheet of the roster file)."""

    __tablename__ = "cohorts"
    __table_args__ = (UniqueConstraint("course_id", "name"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    course_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(80))

    course: Mapped[Course] = relationship(back_populates="cohorts")
    groups: Mapped[list["StudentGroup"]] = relationship(
        back_populates="cohort", order_by="StudentGroup.number", cascade="all, delete-orphan"
    )
    enrollments: Mapped[list["Enrollment"]] = relationship(
        back_populates="cohort", order_by="Enrollment.seq", cascade="all, delete-orphan"
    )


class StudentGroup(Base):
    """A practice room: a group of students, its room code and the instructor in charge."""

    __tablename__ = "student_groups"
    __table_args__ = (UniqueConstraint("cohort_id", "number"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cohort_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cohorts.id", ondelete="CASCADE"), index=True)
    number: Mapped[int] = mapped_column(Integer)
    room: Mapped[str | None] = mapped_column(String(80))
    # practice day and time, e.g. "จันทร์ 09:00-12:00"
    schedule: Mapped[str | None] = mapped_column(String(80))
    instructor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    cohort: Mapped[Cohort] = relationship(back_populates="groups")
    instructor: Mapped[User | None] = relationship()


class Enrollment(Base):
    """A student in a cohort, and the group (room) they practise in."""

    __tablename__ = "enrollments"
    __table_args__ = (UniqueConstraint("cohort_id", "student_id"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cohort_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cohorts.id", ondelete="CASCADE"), index=True)
    student_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    group_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("student_groups.id", ondelete="SET NULL"))
    seq: Mapped[int] = mapped_column(Integer)
    # final exam: students who teach together share a team number within their class
    final_team: Mapped[int | None] = mapped_column(Integer)

    cohort: Mapped[Cohort] = relationship(back_populates="enrollments")
    student: Mapped[User] = relationship()
    group: Mapped[StudentGroup | None] = relationship()


class Attendance(Base):
    """Whether a student came to class in a given week; one mark per student and week, changed in place."""

    __tablename__ = "attendance"
    __table_args__ = (UniqueConstraint("enrollment_id", "week"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    enrollment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("enrollments.id", ondelete="CASCADE"), index=True)
    week: Mapped[int] = mapped_column(Integer)
    # present / late / absent / leave
    status: Mapped[str] = mapped_column(String(10))
    marked_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    marked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class JobStatus(str, enum.Enum):
    queued = "queued"
    downloading = "downloading"
    transcribing = "transcribing"
    analyzing = "analyzing"
    done = "done"
    failed = "failed"


class ClipSource(str, enum.Enum):
    """Where the teaching recording comes from."""

    youtube = "youtube"
    audio = "audio"


class TeachingSession(Base):
    """A student's own practice recording (YouTube link or audio file) that AI compares with a lesson plan.

    A self-check tool, not a submission: only the owning student can see it (decided 2026-12-08).
    """

    __tablename__ = "teaching_sessions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    student_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    lesson_plan_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("lesson_plans.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(String(200))
    source: Mapped[ClipSource] = mapped_column(Enum(ClipSource, name="clip_source"), default=ClipSource.youtube)
    youtube_url: Mapped[str | None] = mapped_column(String(300))
    youtube_id: Mapped[str | None] = mapped_column(String(20))
    # uploaded audio, kept for playback (path is relative to UPLOAD_DIR)
    audio_path: Mapped[str | None] = mapped_column(String(500))
    audio_filename: Mapped[str | None] = mapped_column(String(255))
    audio_size: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    student: Mapped[User] = relationship()
    lesson_plan: Mapped[LessonPlan | None] = relationship()
    jobs: Mapped[list["AnalysisJob"]] = relationship(
        back_populates="session", order_by="AnalysisJob.created_at", cascade="all, delete-orphan"
    )


class AnalysisJob(Base):
    """One run of the pipeline on a session (download -> transcribe). A retry adds a new job."""

    __tablename__ = "analysis_jobs"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("teaching_sessions.id", ondelete="CASCADE"), index=True)
    status: Mapped[JobStatus] = mapped_column(Enum(JobStatus, name="job_status"), default=JobStatus.queued)
    # 0-100 within the whole job
    progress: Mapped[int] = mapped_column(Integer, default=0)
    engine: Mapped[str] = mapped_column(String(80))
    # the plan version the student saw when sending (a version added while queued is not used);
    # empty for jobs from before 0010, which take the latest version
    plan_version_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("lesson_plan_versions.id", ondelete="SET NULL"))
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    session: Mapped[TeachingSession] = relationship(back_populates="jobs")
    transcript: Mapped["Transcript | None"] = relationship(back_populates="job", cascade="all, delete-orphan")
    alignment: Mapped["AlignmentResult | None"] = relationship(back_populates="job", cascade="all, delete-orphan")


class Transcript(Base):
    """What the ASR engine heard: timed segments (start/end seconds, text)."""

    __tablename__ = "transcripts"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    job_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("analysis_jobs.id", ondelete="CASCADE"), unique=True)
    engine: Mapped[str] = mapped_column(String(80))
    duration_s: Mapped[float] = mapped_column()
    processing_s: Mapped[float] = mapped_column()
    # [{"start": 0.0, "end": 12.3, "text": "..."}]
    segments: Mapped[list] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    job: Mapped[AnalysisJob] = relationship(back_populates="transcript")


class AlignmentResult(Base):
    """LLM comparison of a transcript with the lesson plan (advisory; the evaluator decides)."""

    __tablename__ = "alignment_results"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    job_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("analysis_jobs.id", ondelete="CASCADE"), unique=True)
    plan_version_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("lesson_plan_versions.id", ondelete="SET NULL"))
    model: Mapped[str] = mapped_column(String(120))
    processing_s: Mapped[float] = mapped_column()
    # stage per transcript segment: "M" | "I" | "A" | "P" | "O"
    segment_stages: Mapped[list] = mapped_column(JSONB)
    # per planned stage: times, planned vs actual minutes, alignment, taught, missing, comment
    stages: Mapped[list] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    job: Mapped[AnalysisJob] = relationship(back_populates="alignment")


# --- Part 4: evaluation ---------------------------------------------------------------------


class ExamKind(str, enum.Enum):
    midterm = "midterm"
    final = "final"


class EvaluationStatus(str, enum.Enum):
    draft = "draft"
    submitted = "submitted"


class Rubric(Base):
    """An evaluation form as data (seeded from app/rubric_data.py). A new form is a new version."""

    __tablename__ = "rubrics"
    __table_args__ = (UniqueConstraint("name", "version"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(200))
    version: Mapped[int] = mapped_column(Integer)
    is_active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    criteria: Mapped[list["RubricCriterion"]] = relationship(
        back_populates="rubric", order_by="RubricCriterion.number", cascade="all, delete-orphan"
    )


class RubricCriterion(Base):
    """One assessment point of the form (จุดประเมิน), e.g. 3. การเรียงลำดับ ... (15 marks)."""

    __tablename__ = "rubric_criteria"
    __table_args__ = (UniqueConstraint("rubric_id", "number"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    rubric_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("rubrics.id", ondelete="CASCADE"), index=True)
    number: Mapped[int] = mapped_column(Integer)
    section: Mapped[str] = mapped_column(String(80))
    # observation sheet it comes from: ก ข ค ง
    form: Mapped[str] = mapped_column(String(4))
    title: Mapped[str] = mapped_column(String(300))
    max_score: Mapped[float] = mapped_column(Numeric(5, 1, asdecimal=False))
    # comments to press instead of typing: {"good": [...], "fair": [...], "improve": [...]}; they carry no score
    phrases: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")

    rubric: Mapped[Rubric] = relationship(back_populates="criteria")
    items: Mapped[list["RubricItem"]] = relationship(
        back_populates="criterion", order_by="RubricItem.position", cascade="all, delete-orphan"
    )


class RubricItem(Base):
    """A sub-item that gets a score, e.g. 3.1 ให้เนื้อหาไม่มีที่ผิด (3 marks)."""

    __tablename__ = "rubric_items"
    __table_args__ = (UniqueConstraint("criterion_id", "position"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    criterion_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("rubric_criteria.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer)
    code: Mapped[str] = mapped_column(String(10))
    title: Mapped[str] = mapped_column(String(300))
    max_score: Mapped[float] = mapped_column(Numeric(4, 1, asdecimal=False))

    criterion: Mapped[RubricCriterion] = relationship(back_populates="items")


class ExamRoom(Base):
    """An exam group of a class with its room (place): two to begin with, more or fewer as the instructors like.
    Each starts and ends on its own."""

    __tablename__ = "exam_rooms"
    __table_args__ = (UniqueConstraint("cohort_id", "kind", "number"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cohort_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cohorts.id", ondelete="CASCADE"))
    kind: Mapped[ExamKind] = mapped_column(Enum(ExamKind, name="exam_kind"))
    number: Mapped[int] = mapped_column(Integer)
    place: Mapped[str | None] = mapped_column(String(80))
    # the planned time, the same for all groups of the class
    starts_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # when one of its supervisors pressed start, and who
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    started_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # the ExamSeat.position called to teach now; null until the first is called
    called_position: Mapped[int | None] = mapped_column(Integer)
    # students may fill in their subject and topic since then; the whole class together
    entries_open_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ExamSeat(Base):
    """The exam room a student is in; unrelated to their practice group."""

    __tablename__ = "exam_seats"

    enrollment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("enrollments.id", ondelete="CASCADE"), primary_key=True)
    kind: Mapped[ExamKind] = mapped_column(Enum(ExamKind, name="exam_kind"), primary_key=True)
    room_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("exam_rooms.id", ondelete="CASCADE"), index=True)
    # when they teach within the group; a pair shares one, and gaps are closed when read. Null until drawn.
    position: Mapped[int | None] = mapped_column(Integer)


class ExamRoomJudge(Base):
    """An instructor on the committee of an exam room."""

    __tablename__ = "exam_room_judges"

    room_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("exam_rooms.id", ondelete="CASCADE"), primary_key=True)
    instructor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)


class ExamEntry(Base):
    """What a student will teach in an exam, filled in by the student before it."""

    __tablename__ = "exam_entries"

    enrollment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("enrollments.id", ondelete="CASCADE"), primary_key=True)
    kind: Mapped[ExamKind] = mapped_column(Enum(ExamKind, name="exam_kind"), primary_key=True)
    subject: Mapped[str] = mapped_column(String(200))
    topic: Mapped[str] = mapped_column(String(300))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class PairRequest(Base):
    """A student asking a classmate to teach the final with them; gone once either has a pair."""

    __tablename__ = "pair_requests"

    from_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("enrollments.id", ondelete="CASCADE"), primary_key=True)
    to_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("enrollments.id", ondelete="CASCADE"), index=True)


class Evaluation(Base):
    """One evaluator's rubric scores for one student in one exam (several evaluators per student)."""

    __tablename__ = "evaluations"
    __table_args__ = (UniqueConstraint("kind", "enrollment_id", "evaluator_id"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    kind: Mapped[ExamKind] = mapped_column(Enum(ExamKind, name="exam_kind"))
    enrollment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("enrollments.id", ondelete="CASCADE"), index=True)
    evaluator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    rubric_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("rubrics.id"))
    status: Mapped[EvaluationStatus] = mapped_column(
        Enum(EvaluationStatus, name="evaluation_status"), default=EvaluationStatus.draft
    )
    # typed by the evaluator before students filled in ExamEntry; only read now
    topic: Mapped[str | None] = mapped_column(String(300))
    taught_on: Mapped[date | None] = mapped_column(Date)
    # ความคิดเห็น per assessment point: {"3": "..."}
    criterion_comments: Mapped[dict] = mapped_column(JSONB, default=dict)
    comment: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    enrollment: Mapped[Enrollment] = relationship()
    evaluator: Mapped[User] = relationship()
    rubric: Mapped[Rubric] = relationship()
    scores: Mapped[list["EvaluationScore"]] = relationship(back_populates="evaluation", cascade="all, delete-orphan")


class EvaluationScore(Base):
    __tablename__ = "evaluation_scores"

    evaluation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("evaluations.id", ondelete="CASCADE"), primary_key=True)
    item_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("rubric_items.id", ondelete="CASCADE"), primary_key=True)
    score: Mapped[float] = mapped_column(Numeric(4, 1, asdecimal=False))

    evaluation: Mapped[Evaluation] = relationship(back_populates="scores")


class CommentPhrase(Base):
    """An instructor's own phrase for a point of the form, kept by the point's title so it follows into later versions."""

    __tablename__ = "comment_phrases"
    __table_args__ = (UniqueConstraint("instructor_id", "criterion", "text"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    instructor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    criterion: Mapped[str] = mapped_column(String(300))
    tone: Mapped[str] = mapped_column(String(10))
    text: Mapped[str] = mapped_column(String(120))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class WeeklyFeedback(Base):
    """The room instructor's feedback on a weekly practice session (no score)."""

    __tablename__ = "weekly_feedback"
    __table_args__ = (UniqueConstraint("enrollment_id", "week", "instructor_id"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    enrollment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("enrollments.id", ondelete="CASCADE"), index=True)
    instructor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    week: Mapped[int] = mapped_column(Integer)
    comment: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    enrollment: Mapped[Enrollment] = relationship()
    instructor: Mapped[User] = relationship()


class AppSetting(Base):
    """Settings an admin changes at run time (AI settings page). Missing keys fall back to config.py."""

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(50), primary_key=True)
    value: Mapped[dict | int | str] = mapped_column(JSONB)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    updated_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
