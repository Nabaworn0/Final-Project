"""Dashboards (Part 5): course progress for instructors and the evaluator comparison (scope 1.3.3).

Decided with the user (2026-12-09): every instructor sees all groups of a course; the comparison
counts submitted evaluations only and flags a student whose committee totals differ by 10 marks or more.
The student dashboard reads /me/exam-results and /me/weekly-feedback, so it needs nothing here.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import distinct, func, select
from sqlalchemy.orm import Session, selectinload

from ..auth import require_role
from ..db import get_session
from ..models import (
    AlignmentResult, AnalysisJob, Cohort, Course, Enrollment, Evaluation, EvaluationStatus, ExamKind, JobStatus, LessonPlan,
    LessonPlanVersion, StudentGroup, TeachingSession, Transcript, User, UserRole, WeeklyFeedback,
)
from ..schemas import (
    ComparedStudent, CourseProgress, CriterionTotal, EvaluatorComparison, EvaluatorScore, EvaluatorTendency,
    ExamSummary, PersonOut, PracticePlan, PracticeResult, PracticeStage, PracticeStudent, ProgressStudent, WeeklyFeedbackOut,
)
from ..services.timing import stage_timing, with_plan_minutes
from .evaluations import _totals, active_rubric, exam_judges

router = APIRouter(tags=["dashboard"])
DB = Annotated[Session, Depends(get_session)]
Staff = Annotated[User, Depends(require_role(UserRole.admin, UserRole.instructor))]
Student = Annotated[User, Depends(require_role(UserRole.student))]
FLAG_DIFFERENCE = 10.0


def _course_enrollments(session: Session, course_id: uuid.UUID) -> list[Enrollment]:
    if session.get(Course, course_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบรายวิชา")
    enrollments = list(session.scalars(
        select(Enrollment).join(Cohort, Enrollment.cohort_id == Cohort.id).where(Cohort.course_id == course_id)
        .options(selectinload(Enrollment.student), selectinload(Enrollment.cohort),
                 selectinload(Enrollment.group).selectinload(StudentGroup.instructor))))
    enrollments.sort(key=lambda e: (e.cohort.name, e.group.number if e.group else 99, e.seq))
    return enrollments


def _submitted(session: Session, enrollment_ids: list[uuid.UUID], kind: ExamKind | None = None) -> list[Evaluation]:
    if not enrollment_ids:
        return []
    query = select(Evaluation).where(Evaluation.enrollment_id.in_(enrollment_ids),
                                     Evaluation.status == EvaluationStatus.submitted)
    if kind is not None:
        query = query.where(Evaluation.kind == kind)
    return list(session.scalars(query.options(
        selectinload(Evaluation.scores), selectinload(Evaluation.evaluator), selectinload(Evaluation.rubric))
        .order_by(Evaluation.submitted_at)))


def _course_rubric(session: Session, evaluations: list[Evaluation]) -> uuid.UUID:
    """The form most of these evaluations were scored on (per-point charts need one form);
    the active form when there are none yet."""
    counts: dict[uuid.UUID, int] = {}
    for e in evaluations:
        counts[e.rubric_id] = counts.get(e.rubric_id, 0) + 1
    return max(counts, key=lambda k: counts[k]) if counts else active_rubric(session).id


def _average(values: list[float]) -> float | None:
    return round(sum(values) / len(values), 2) if values else None


def _summary(evaluations: list[Evaluation], committee: set[uuid.UUID], rubric_id: uuid.UUID) -> ExamSummary:
    """Totals average every submitted evaluation; per-point averages only those on the course's form
    (another version can have other points)."""
    if not evaluations:
        return ExamSummary(submitted=0, committee=len(committee), average_total=None, criteria=[])
    per = [_totals(e, e.rubric) for e in evaluations]
    same = [p for e, p in zip(evaluations, per, strict=True) if e.rubric_id == rubric_id]
    criteria = [CriterionTotal(number=c.number, max_score=c.max_score,
                               score=_average([p[1][i].score for p in same if p[1][i].score is not None]))
                for i, c in enumerate(same[0][1])] if same else []
    return ExamSummary(submitted=len(evaluations), committee=len(committee),
                       former=sum(1 for e in evaluations if e.evaluator_id not in committee),
                       average_total=_average([p[0] for p in per if p[0] is not None]), criteria=criteria)


@router.get("/courses/{course_id}/progress", response_model=CourseProgress)
def course_progress(course_id: uuid.UUID, _: Staff, session: DB):
    """Every student of the course: weekly feedback so far and the midterm/final averages."""
    enrollments = _course_enrollments(session, course_id)
    ids = [e.id for e in enrollments]
    submitted = _submitted(session, ids)
    rubric_id = _course_rubric(session, submitted)
    by_student: dict[tuple[uuid.UUID, ExamKind], list[Evaluation]] = {}
    for e in submitted:
        by_student.setdefault((e.enrollment_id, e.kind), []).append(e)
    judges = {kind: exam_judges(session, enrollments, kind) for kind in ExamKind}
    feedback: dict[uuid.UUID, list[WeeklyFeedback]] = {}
    for f in session.scalars(select(WeeklyFeedback).where(WeeklyFeedback.enrollment_id.in_(ids))
                             .options(selectinload(WeeklyFeedback.instructor))
                             .order_by(WeeklyFeedback.week.desc(), WeeklyFeedback.updated_at.desc())) if ids else []:
        feedback.setdefault(f.enrollment_id, []).append(f)

    students = []
    for e in enrollments:
        notes = feedback.get(e.id, [])
        latest = notes[0] if notes else None
        students.append(ProgressStudent(
            enrollment_id=e.id, cohort=e.cohort.name, group_number=e.group.number if e.group else None,
            group_instructor=e.group.instructor.full_name if e.group and e.group.instructor else None,
            seq=e.seq, student_number=e.student.student_number, full_name=e.student.full_name,
            final_team=e.final_team, feedback_weeks=sorted({f.week for f in notes}),
            latest_feedback=WeeklyFeedbackOut(id=latest.id, week=latest.week, comment=latest.comment,
                                              instructor=PersonOut.model_validate(latest.instructor),
                                              updated_at=latest.updated_at) if latest else None,
            midterm=_summary(by_student.get((e.id, ExamKind.midterm), []), judges[ExamKind.midterm][e.id], rubric_id),
            final=_summary(by_student.get((e.id, ExamKind.final), []), judges[ExamKind.final][e.id], rubric_id),
        ))
    return CourseProgress(course_id=course_id, rubric_id=rubric_id, students=students)


@router.get("/courses/{course_id}/evaluator-comparison/{kind}", response_model=EvaluatorComparison)
def evaluator_comparison(course_id: uuid.UUID, kind: ExamKind, _: Staff, session: DB):
    """How committee members scored the same students: per-student spread and each evaluator's tendency
    (how far above or below the student's average they score, over students with two or more evaluators)."""
    enrollments = _course_enrollments(session, course_id)
    submitted = _submitted(session, [e.id for e in enrollments], kind)
    rubric_id = _course_rubric(session, submitted)
    evaluations: dict[uuid.UUID, list[Evaluation]] = {}
    for e in submitted:
        evaluations.setdefault(e.enrollment_id, []).append(e)

    students = []
    differences: dict[uuid.UUID, list[float]] = {}
    given: dict[uuid.UUID, tuple[User, list[float]]] = {}
    for enrollment in enrollments:
        scores = []
        for ev in evaluations.get(enrollment.id, []):
            total, criteria, _ = _totals(ev, ev.rubric)
            scores.append(EvaluatorScore(evaluator=PersonOut.model_validate(ev.evaluator), total=total or 0,
                                         criteria=criteria if ev.rubric_id == rubric_id else []))
            given.setdefault(ev.evaluator_id, (ev.evaluator, []))[1].append(total or 0)
        if not scores:
            continue
        totals = [s.total for s in scores]
        average = _average(totals)
        spread = max(totals) - min(totals) if len(totals) > 1 else None
        if len(totals) > 1:
            for s in scores:
                differences.setdefault(s.evaluator.id, []).append(s.total - average)
        students.append(ComparedStudent(
            enrollment_id=enrollment.id, cohort=enrollment.cohort.name,
            group_number=enrollment.group.number if enrollment.group else None,
            student_number=enrollment.student.student_number, full_name=enrollment.student.full_name,
            scores=scores, average=average, spread=spread, flagged=spread is not None and spread >= FLAG_DIFFERENCE,
        ))
    tendencies = [EvaluatorTendency(
        evaluator=PersonOut.model_validate(person), evaluated=len(totals), mean_total=_average(totals) or 0,
        mean_difference=_average(differences.get(person.id, [])), compared=len(differences.get(person.id, [])),
    ) for person, totals in given.values()]
    tendencies.sort(key=lambda t: t.evaluator.full_name)
    return EvaluatorComparison(course_id=course_id, rubric_id=rubric_id, kind=kind.value, threshold=FLAG_DIFFERENCE,
                               students=students, evaluators=tendencies)


def _practice_results(session: Session, student_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[PracticeResult]]:
    """Each student's practices that were compared with a plan, oldest first; of one analysed again, the latest analysis."""
    out: dict[uuid.UUID, list[PracticeResult]] = {}
    if not student_ids:
        return out
    latest: dict[uuid.UUID, tuple] = {}
    for row in session.execute(
            select(TeachingSession.id, TeachingSession.student_id, TeachingSession.created_at, AlignmentResult.stages,
                   AlignmentResult.segment_stages, Transcript.segments, LessonPlanVersion.structured)
            .join(AnalysisJob, AnalysisJob.session_id == TeachingSession.id)
            .join(AlignmentResult, AlignmentResult.job_id == AnalysisJob.id)
            .outerjoin(Transcript, Transcript.job_id == AnalysisJob.id)
            .outerjoin(LessonPlanVersion, LessonPlanVersion.id == AlignmentResult.plan_version_id)
            .where(TeachingSession.student_id.in_(student_ids), AnalysisJob.status == JobStatus.done)
            .order_by(TeachingSession.created_at, AnalysisJob.created_at)):
        latest[row.id] = row
    for row in latest.values():
        timing = stage_timing(with_plan_minutes(row.stages, row.structured), row.segments or [], row.segment_stages)
        out.setdefault(row.student_id, []).append(PracticeResult(
            practised_at=row.created_at,
            stages=[PracticeStage(code=s["code"], alignment=s["alignment"], timing=t["status"])
                    for s, t in zip(row.stages, timing, strict=True)]))
    return out


@router.get("/me/practice-results", response_model=list[PracticeResult])
def my_practice_results(user: Student, session: DB):
    """What the student's own instructor sees of their practices."""
    return _practice_results(session, [user.id]).get(user.id, [])


@router.get("/courses/{course_id}/practice-activity", response_model=list[PracticeStudent])
def practice_activity(course_id: uuid.UUID, user: Staff, session: DB):
    """Per student of a course: their lesson plans, how much they practised with the AI and, for the instructor of
    their practice group (or an admin), how each practice went. Never the clip or what was said in it."""
    enrollments = _course_enrollments(session, course_id)
    ids = [e.student_id for e in enrollments]
    plans: dict[uuid.UUID, list[PracticePlan]] = {}
    for plan, latest in session.execute(
            select(LessonPlan, func.max(LessonPlanVersion.version_no))
            .join(LessonPlanVersion, LessonPlanVersion.plan_id == LessonPlan.id)
            .where(LessonPlan.owner_id.in_(ids)).group_by(LessonPlan.id)
            .order_by(LessonPlan.updated_at.desc())):
        plans.setdefault(plan.owner_id, []).append(PracticePlan(
            id=plan.id, title=plan.title, latest_version=latest, updated_at=plan.updated_at))
    practice = {row.student_id: row for row in session.execute(
        select(TeachingSession.student_id, func.count(distinct(TeachingSession.id)).label("sessions"),
               func.count(distinct(AnalysisJob.session_id)).filter(AnalysisJob.status == JobStatus.done).label("analyzed"),
               func.max(TeachingSession.created_at).label("last"))
        .outerjoin(AnalysisJob, AnalysisJob.session_id == TeachingSession.id)
        .where(TeachingSession.student_id.in_(ids)).group_by(TeachingSession.student_id))}
    results = _practice_results(session, [
        e.student_id for e in enrollments
        if user.role == UserRole.admin or (e.group and e.group.instructor_id == user.id)])
    out = []
    for e in enrollments:
        p = practice.get(e.student_id)
        out.append(PracticeStudent(
            enrollment_id=e.id, cohort=e.cohort.name, group_number=e.group.number if e.group else None, seq=e.seq,
            student_number=e.student.student_number, full_name=e.student.full_name,
            plans=plans.get(e.student_id, []), sessions=p.sessions if p else 0, analyzed=p.analyzed if p else 0,
            last_practice_at=p.last if p else None, results=results.get(e.student_id, []),
        ))
    return out
