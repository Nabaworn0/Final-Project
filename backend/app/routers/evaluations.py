"""Evaluation (Part 4): rubric scores for the midterm and final exams, weekly feedback.

Rules decided with the user (2026-12-08/09):
- Midterm and final use the department form (rubric, 65 sub-items, 100 marks), scored per sub-item.
- The exam committee of a group is instructors who do NOT supervise that group; each member scores
  each student separately (several evaluators per student). Staff assign the committee.
- Final exam: students teach in teams they choose; staff enter the team numbers.
- A student sees each committee member's submitted evaluation and the average.
- Weekly practice: the group's own instructor writes feedback per week, no score.
"""

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..auth import current_user, require_role
from ..db import get_session
from ..models import (
    Cohort, Course, Enrollment, Evaluation, EvaluationScore, EvaluationStatus, ExamCommittee, ExamKind, Rubric,
    RubricCriterion, StudentGroup, User, UserRole, WeeklyFeedback,
)
from ..schemas import (
    CommitteeIn, CriterionTotal, EvaluationIn, EvaluationOut, ExamBoard, ExamGroup, ExamKindLit, ExamResult,
    ExamStudent, FinalTeamIn, MyWeeklyFeedback, PersonOut, RubricOut, WeeklyFeedbackIn, WeeklyFeedbackOut,
    WeeklyStudent,
)

router = APIRouter(tags=["evaluations"])
DB = Annotated[Session, Depends(get_session)]
Staff = Annotated[User, Depends(require_role(UserRole.admin, UserRole.instructor))]
Instructor = Annotated[User, Depends(require_role(UserRole.instructor))]
Student = Annotated[User, Depends(require_role(UserRole.student))]
Week = Annotated[int, Path(ge=1, le=20)]


# --- rubric -----------------------------------------------------------------------------------


def active_rubric(session: Session) -> Rubric:
    rubric = session.scalar(
        select(Rubric).where(Rubric.is_active).order_by(Rubric.version.desc()).limit(1)
        .options(selectinload(Rubric.criteria).selectinload(RubricCriterion.items))
    )
    if rubric is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "ยังไม่มีแบบประเมินในระบบ")
    return rubric


def round_rubric(session: Session, course_id: uuid.UUID, kind: ExamKind) -> Rubric:
    """The form of one exam round (a course's midterm or final). The first evaluation started in the round
    fixes it, so every committee member scores the same items even if admin activates a new version
    mid-way; a round nobody has started uses the active version."""
    first = session.scalar(
        select(Evaluation).join(Enrollment, Enrollment.id == Evaluation.enrollment_id)
        .join(Cohort, Cohort.id == Enrollment.cohort_id)
        .where(Cohort.course_id == course_id, Evaluation.kind == kind)
        .order_by(Evaluation.created_at, Evaluation.id).limit(1)
    )
    return first.rubric if first else active_rubric(session)


@router.get("/rubrics/active", response_model=RubricOut)
def get_active_rubric(_: Annotated[User, Depends(current_user)], session: DB):
    """The form itself is not secret: students read it to see what their scores refer to."""
    return active_rubric(session)


# --- exam board: committees and final teams -----------------------------------------------------


def _term(course: Course) -> str:
    return f"{course.semester}/{course.academic_year}"


def _person(user: User | None) -> PersonOut | None:
    return PersonOut.model_validate(user) if user else None


def _committee(session: Session, group_id: uuid.UUID, kind: ExamKind) -> list[User]:
    return list(session.scalars(
        select(User).join(ExamCommittee, ExamCommittee.instructor_id == User.id)
        .where(ExamCommittee.group_id == group_id, ExamCommittee.kind == kind).order_by(User.full_name)
    ))


def _totals(evaluation: Evaluation | None, rubric: Rubric) -> tuple[float | None, list[CriterionTotal], int]:
    scores = {s.item_id: s.score for s in evaluation.scores} if evaluation else {}
    criteria = []
    for c in rubric.criteria:
        got = [scores[i.id] for i in c.items if i.id in scores]
        criteria.append(CriterionTotal(number=c.number, score=sum(got) if got else None, max_score=c.max_score))
    return (sum(scores.values()) if scores else None), criteria, len(scores)


@router.get("/courses/{course_id}/exams/{kind}", response_model=ExamBoard)
def exam_board(course_id: uuid.UUID, kind: ExamKind, user: Staff, session: DB):
    course = session.scalar(select(Course).where(Course.id == course_id).options(
        selectinload(Course.cohorts).selectinload(Cohort.groups).selectinload(StudentGroup.instructor),
        selectinload(Course.cohorts).selectinload(Cohort.enrollments).selectinload(Enrollment.student),
    ))
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบรายวิชา")
    rubric = round_rubric(session, course_id, kind)
    enrollment_ids = [e.id for c in course.cohorts for e in c.enrollments]
    evaluations = list(session.scalars(
        select(Evaluation).where(Evaluation.kind == kind, Evaluation.enrollment_id.in_(enrollment_ids))
        .options(selectinload(Evaluation.scores))
    )) if enrollment_ids else []
    mine = {e.enrollment_id: e for e in evaluations if e.evaluator_id == user.id}
    submitted: dict[uuid.UUID, list[uuid.UUID]] = {}
    for e in evaluations:
        if e.status == EvaluationStatus.submitted:
            submitted.setdefault(e.enrollment_id, []).append(e.evaluator_id)

    groups = []
    for cohort in course.cohorts:
        for group in cohort.groups:
            committee = _committee(session, group.id, kind)
            members = {u.id for u in committee}
            students = []
            for e in cohort.enrollments:
                if e.group_id != group.id:
                    continue
                own = mine.get(e.id)
                sent = submitted.get(e.id, [])
                students.append(ExamStudent(
                    enrollment_id=e.id, seq=e.seq, student_id=e.student_id, student_number=e.student.student_number,
                    full_name=e.student.full_name, final_team=e.final_team,
                    my_evaluation_id=own.id if own else None, my_status=own.status.value if own else None,
                    my_total=_totals(own, own.rubric)[0] if own else None, submitted_count=len(sent),
                    former_count=sum(1 for evaluator in sent if evaluator not in members),
                ))
            groups.append(ExamGroup(
                group_id=group.id, cohort=cohort.name, number=group.number, room=group.room,
                schedule=group.schedule, instructor=_person(group.instructor),
                committee=[_person(u) for u in committee], i_am_committee=any(u.id == user.id for u in committee),
                students=students,
            ))
    instructors = session.scalars(
        select(User).where(User.role == UserRole.instructor, User.is_active).order_by(User.full_name))
    return ExamBoard(course_id=course.id, kind=kind.value, groups=groups,
                     instructors=[_person(u) for u in instructors])


@router.put("/groups/{group_id}/committee/{kind}", response_model=list[PersonOut])
def set_committee(group_id: uuid.UUID, kind: ExamKind, body: CommitteeIn, _: Staff, session: DB):
    group = session.get(StudentGroup, group_id)
    if group is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบกลุ่ม")
    wanted = list(dict.fromkeys(body.instructor_ids))
    for instructor_id in wanted:
        person = session.get(User, instructor_id)
        if person is None or person.role != UserRole.instructor:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "กรรมการต้องเป็นอาจารย์")
        if instructor_id == group.instructor_id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                                f"{person.full_name} เป็นอาจารย์ประจำกลุ่มนี้ จึงเป็นกรรมการสอบของกลุ่มนี้ไม่ได้")
    current = {c.instructor_id: c for c in session.scalars(
        select(ExamCommittee).where(ExamCommittee.group_id == group_id, ExamCommittee.kind == kind))}
    for instructor_id, row in current.items():
        if instructor_id not in wanted:
            session.delete(row)
    for instructor_id in wanted:
        if instructor_id not in current:
            session.add(ExamCommittee(group_id=group_id, kind=kind, instructor_id=instructor_id))
    session.commit()
    return [_person(u) for u in _committee(session, group_id, kind)]


@router.put("/enrollments/{enrollment_id}/final-team", status_code=status.HTTP_204_NO_CONTENT)
def set_final_team(enrollment_id: uuid.UUID, body: FinalTeamIn, _: Staff, session: DB):
    """Students choose who they teach the final exam with; staff record it as a team number."""
    enrollment = session.get(Enrollment, enrollment_id)
    if enrollment is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบนักศึกษา")
    if body.team is not None and enrollment.group_id is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "จัดนักศึกษาเข้ากลุ่มก่อนจับคู่")
    enrollment.final_team = body.team
    session.commit()


# --- one evaluation ---------------------------------------------------------------------------


def _enrollment(session: Session, enrollment_id: uuid.UUID) -> Enrollment:
    enrollment = session.scalar(select(Enrollment).where(Enrollment.id == enrollment_id).options(
        selectinload(Enrollment.student), selectinload(Enrollment.group), selectinload(Enrollment.cohort)))
    if enrollment is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบนักศึกษา")
    return enrollment


def _require_committee(session: Session, enrollment: Enrollment, kind: ExamKind, user: User) -> None:
    if enrollment.group_id is None or session.scalar(select(ExamCommittee.id).where(
            ExamCommittee.group_id == enrollment.group_id, ExamCommittee.kind == kind,
            ExamCommittee.instructor_id == user.id)) is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "คุณไม่ได้เป็นกรรมการสอบของกลุ่มนี้")


def _find(session: Session, kind: ExamKind, enrollment_id: uuid.UUID, evaluator_id: uuid.UUID) -> Evaluation | None:
    return session.scalar(select(Evaluation).where(
        Evaluation.kind == kind, Evaluation.enrollment_id == enrollment_id, Evaluation.evaluator_id == evaluator_id
    ).options(selectinload(Evaluation.scores)))


def _teammates(session: Session, enrollment: Enrollment) -> list[User]:
    if enrollment.final_team is None or enrollment.group_id is None:
        return []
    return list(session.scalars(
        select(User).join(Enrollment, Enrollment.student_id == User.id).where(
            Enrollment.group_id == enrollment.group_id, Enrollment.final_team == enrollment.final_team,
            Enrollment.id != enrollment.id).order_by(Enrollment.seq)))


def _out(session: Session, kind: ExamKind, enrollment: Enrollment, evaluator: User, evaluation: Evaluation | None,
         rubric: Rubric) -> EvaluationOut:
    total, criteria, scored = _totals(evaluation, rubric)
    return EvaluationOut(
        id=evaluation.id if evaluation else None, rubric_id=rubric.id, kind=kind.value, enrollment_id=enrollment.id,
        student=_person(enrollment.student), student_number=enrollment.student.student_number,
        group_number=enrollment.group.number if enrollment.group else None, cohort=enrollment.cohort.name,
        final_team=enrollment.final_team,
        teammates=[_person(u) for u in _teammates(session, enrollment)] if kind == ExamKind.final else [],
        evaluator=_person(evaluator), status=evaluation.status.value if evaluation else None,
        topic=evaluation.topic if evaluation else None, taught_on=evaluation.taught_on if evaluation else None,
        scores={str(s.item_id): s.score for s in evaluation.scores} if evaluation else {},
        criterion_comments=dict(evaluation.criterion_comments or {}) if evaluation else {},
        comment=evaluation.comment if evaluation else None, total=total, criteria=criteria, scored_items=scored,
        item_count=sum(len(c.items) for c in rubric.criteria),
        updated_at=evaluation.updated_at if evaluation else None,
        submitted_at=evaluation.submitted_at if evaluation else None,
    )


@router.get("/evaluations/{kind}/{enrollment_id}", response_model=EvaluationOut)
def get_evaluation(kind: ExamKind, enrollment_id: uuid.UUID, user: Instructor, session: DB):
    """This instructor's evaluation of the student (empty if not started yet)."""
    enrollment = _enrollment(session, enrollment_id)
    _require_committee(session, enrollment, kind, user)
    evaluation = _find(session, kind, enrollment_id, user.id)
    rubric = evaluation.rubric if evaluation else round_rubric(session, enrollment.cohort.course_id, kind)
    return _out(session, kind, enrollment, user, evaluation, rubric)


@router.put("/evaluations/{kind}/{enrollment_id}", response_model=EvaluationOut)
def save_evaluation(kind: ExamKind, enrollment_id: uuid.UUID, body: EvaluationIn, user: Instructor, session: DB):
    """Save a draft. Scores are per sub-item, 0 to the item's maximum in steps of 0.5."""
    enrollment = _enrollment(session, enrollment_id)
    _require_committee(session, enrollment, kind, user)
    evaluation = _find(session, kind, enrollment_id, user.id)
    if evaluation and evaluation.status == EvaluationStatus.submitted:
        raise HTTPException(status.HTTP_409_CONFLICT, "ส่งผลแล้ว ถ้าจะแก้ให้ดึงกลับเป็นร่างก่อน")
    rubric = evaluation.rubric if evaluation else round_rubric(session, enrollment.cohort.course_id, kind)
    items = {i.id: i for c in rubric.criteria for i in c.items}
    numbers = {str(c.number) for c in rubric.criteria}
    for s in body.scores:
        item = items.get(s.item_id)
        if item is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "ข้อประเมินไม่อยู่ในแบบประเมินนี้")
        if s.score > item.max_score or (s.score * 2) != int(s.score * 2):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                                f"ข้อ {item.code} ให้คะแนนได้ 0–{item.max_score:g} (ทีละ 0.5)")
    comments = {k: v.strip()[:2000] for k, v in body.criterion_comments.items() if k in numbers and v.strip()}

    if evaluation is None:
        evaluation = Evaluation(kind=kind, enrollment_id=enrollment_id, evaluator_id=user.id, rubric_id=rubric.id,
                                status=EvaluationStatus.draft)
        session.add(evaluation)
    evaluation.topic = (body.topic or "").strip() or None
    evaluation.taught_on = body.taught_on
    evaluation.comment = (body.comment or "").strip() or None
    evaluation.criterion_comments = comments
    # update rows in place: replacing the list would insert before deleting and hit the primary key
    wanted = {s.item_id: s.score for s in body.scores}
    for row in list(evaluation.scores):
        if row.item_id in wanted:
            row.score = wanted.pop(row.item_id)
        else:
            evaluation.scores.remove(row)
    evaluation.scores.extend(EvaluationScore(item_id=i, score=v) for i, v in wanted.items())
    evaluation.updated_at = datetime.now(UTC)
    session.commit()
    session.refresh(evaluation)
    return _out(session, kind, enrollment, user, evaluation, rubric)


@router.post("/evaluations/{kind}/{enrollment_id}/submit", response_model=EvaluationOut)
def submit_evaluation(kind: ExamKind, enrollment_id: uuid.UUID, user: Instructor, session: DB):
    """Send the result to the student. Every sub-item needs a score."""
    enrollment = _enrollment(session, enrollment_id)
    _require_committee(session, enrollment, kind, user)
    evaluation = _find(session, kind, enrollment_id, user.id)
    if evaluation is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "ยังไม่ได้ให้คะแนน")
    rubric = evaluation.rubric
    missing = [i.code for c in rubric.criteria for i in c.items if i.id not in {s.item_id for s in evaluation.scores}]
    if missing:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            f"ยังไม่ได้ให้คะแนน {len(missing)} ข้อ: {', '.join(missing[:8])}{' …' if len(missing) > 8 else ''}")
    evaluation.status = EvaluationStatus.submitted
    evaluation.submitted_at = datetime.now(UTC)
    session.commit()
    return _out(session, kind, enrollment, user, evaluation, rubric)


@router.post("/evaluations/{kind}/{enrollment_id}/reopen", response_model=EvaluationOut)
def reopen_evaluation(kind: ExamKind, enrollment_id: uuid.UUID, user: Instructor, session: DB):
    """Take a submitted evaluation back to draft to correct it (the student no longer sees it until resent).
    Only while still on the committee: someone taken off it can no longer hide their result."""
    enrollment = _enrollment(session, enrollment_id)
    _require_committee(session, enrollment, kind, user)
    evaluation = _find(session, kind, enrollment_id, user.id)
    if evaluation is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบผลการประเมิน")
    evaluation.status = EvaluationStatus.draft
    evaluation.submitted_at = None
    session.commit()
    return _out(session, kind, enrollment, user, evaluation, evaluation.rubric)


# --- student view -----------------------------------------------------------------------------


@router.get("/me/exam-results", response_model=list[ExamResult])
def my_exam_results(user: Student, session: DB):
    enrollments = list(session.scalars(select(Enrollment).where(Enrollment.student_id == user.id).options(
        selectinload(Enrollment.student), selectinload(Enrollment.group),
        selectinload(Enrollment.cohort).selectinload(Cohort.course))))
    results = []
    for enrollment in enrollments:
        for kind in ExamKind:
            submitted = list(session.scalars(select(Evaluation).where(
                Evaluation.kind == kind, Evaluation.enrollment_id == enrollment.id,
                Evaluation.status == EvaluationStatus.submitted,
            ).options(selectinload(Evaluation.scores), selectinload(Evaluation.evaluator)).order_by(Evaluation.submitted_at)))
            if not submitted:
                continue
            outs = [_out(session, kind, enrollment, e.evaluator, e, e.rubric) for e in submitted]
            # per-point averages only over evaluations on the first one's form: another version can have
            # other points (older data from before rounds were fixed to one form); totals are all out of 100
            same = [o for o in outs if o.rubric_id == outs[0].rubric_id]
            avg_criteria = []
            for i, c in enumerate(outs[0].criteria):
                values = [o.criteria[i].score for o in same if o.criteria[i].score is not None]
                avg_criteria.append(CriterionTotal(number=c.number, max_score=c.max_score,
                                                   score=round(sum(values) / len(values), 2) if values else None))
            totals = [o.total for o in outs if o.total is not None]
            results.append(ExamResult(
                kind=kind.value, enrollment_id=enrollment.id, course_id=enrollment.cohort.course_id,
                course=enrollment.cohort.course.name, term=_term(enrollment.cohort.course), cohort=enrollment.cohort.name,
                evaluations=outs, average_total=round(sum(totals) / len(totals), 2) if totals else None,
                average_criteria=avg_criteria,
            ))
    return results


# --- weekly feedback --------------------------------------------------------------------------


def _feedback_out(f: WeeklyFeedback) -> WeeklyFeedbackOut:
    return WeeklyFeedbackOut(id=f.id, week=f.week, comment=f.comment, instructor=_person(f.instructor),
                             updated_at=f.updated_at)


def _feedback_for(session: Session, enrollment_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[WeeklyFeedback]]:
    rows = session.scalars(select(WeeklyFeedback).where(WeeklyFeedback.enrollment_id.in_(enrollment_ids))
                           .options(selectinload(WeeklyFeedback.instructor))
                           .order_by(WeeklyFeedback.week.desc(), WeeklyFeedback.updated_at.desc())) if enrollment_ids else []
    out: dict[uuid.UUID, list[WeeklyFeedback]] = {}
    for f in rows:
        out.setdefault(f.enrollment_id, []).append(f)
    return out


@router.get("/weekly-feedback/students", response_model=list[WeeklyStudent])
def weekly_students(user: Staff, session: DB):
    """Instructors: the students in the groups they supervise. Admin: everyone."""
    query = select(Enrollment).join(StudentGroup, Enrollment.group_id == StudentGroup.id).options(
        selectinload(Enrollment.student), selectinload(Enrollment.group),
        selectinload(Enrollment.cohort).selectinload(Cohort.course))
    if user.role == UserRole.instructor:
        query = query.where(StudentGroup.instructor_id == user.id)
    enrollments = list(session.scalars(query))
    enrollments.sort(key=lambda e: (-e.cohort.course.academic_year, -e.cohort.course.semester, e.cohort.course.name,
                                    e.cohort.name, e.group.number, e.seq))
    feedback = _feedback_for(session, [e.id for e in enrollments])
    return [WeeklyStudent(
        enrollment_id=e.id, course_id=e.cohort.course_id, course=e.cohort.course.name, term=_term(e.cohort.course), cohort=e.cohort.name,
        group_id=e.group_id, group_number=e.group.number,
        seq=e.seq, student_number=e.student.student_number, full_name=e.student.full_name,
        feedback=[_feedback_out(f) for f in feedback.get(e.id, [])],
    ) for e in enrollments]


def _supervised(session: Session, enrollment_id: uuid.UUID, user: User) -> Enrollment:
    enrollment = _enrollment(session, enrollment_id)
    if enrollment.group is None or enrollment.group.instructor_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "ให้ Feedback ได้เฉพาะนักศึกษาในกลุ่มที่คุณดูแล")
    return enrollment


@router.put("/weekly-feedback/{enrollment_id}/{week}", response_model=WeeklyFeedbackOut)
def save_weekly_feedback(enrollment_id: uuid.UUID, week: Week, body: WeeklyFeedbackIn, user: Instructor, session: DB):
    _supervised(session, enrollment_id, user)
    row = session.scalar(select(WeeklyFeedback).where(
        WeeklyFeedback.enrollment_id == enrollment_id, WeeklyFeedback.week == week,
        WeeklyFeedback.instructor_id == user.id))
    if row is None:
        row = WeeklyFeedback(enrollment_id=enrollment_id, week=week, instructor_id=user.id, comment="")
        session.add(row)
    row.comment = body.comment.strip()
    row.updated_at = datetime.now(UTC)
    session.commit()
    session.refresh(row)
    return _feedback_out(row)


@router.delete("/weekly-feedback/{enrollment_id}/{week}", status_code=status.HTTP_204_NO_CONTENT)
def delete_weekly_feedback(enrollment_id: uuid.UUID, week: Week, user: Instructor, session: DB):
    _supervised(session, enrollment_id, user)  # only the current group instructor, as for writing it
    row = session.scalar(select(WeeklyFeedback).where(
        WeeklyFeedback.enrollment_id == enrollment_id, WeeklyFeedback.week == week,
        WeeklyFeedback.instructor_id == user.id))
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบ Feedback")
    session.delete(row)
    session.commit()


@router.get("/me/weekly-feedback", response_model=list[MyWeeklyFeedback])
def my_weekly_feedback(user: Student, session: DB):
    enrollments = list(session.scalars(select(Enrollment).where(Enrollment.student_id == user.id).options(
        selectinload(Enrollment.cohort).selectinload(Cohort.course))))
    feedback = _feedback_for(session, [e.id for e in enrollments])
    return [MyWeeklyFeedback(enrollment_id=e.id, course_id=e.cohort.course_id, course=e.cohort.course.name,
                             term=_term(e.cohort.course), cohort=e.cohort.name,
                             feedback=[_feedback_out(f) for f in feedback.get(e.id, [])]) for e in enrollments]
