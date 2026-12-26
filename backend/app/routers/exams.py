"""How a class sits its exams, decided with the user (2026-12-25).

Midterm and final: each class splits into two exam groups, in two rooms that start together and end on
their own. The final is taught in pairs, made either by the instructors or by the students themselves;
which one is a setting of the course (it changes from year to year). Scoring is in evaluations.py.
"""

import uuid
from datetime import UTC, datetime, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from ..auth import require_role
from ..db import get_session
from ..models import (
    Cohort, Course, Enrollment, Evaluation, EvaluationStatus, ExamEntry, ExamKind, ExamRoom, ExamRoomJudge, ExamSeat, PairRequest,
    StudentGroup, User, UserRole,
)
from ..schemas import (
    CommitteeIn, ExamBoard, ExamClass, ExamEntriesIn, ExamEntryIn, ExamRoomOut, ExamRoomPatch, ExamStartIn, ExamStudent,
    MyExam, MyExamEntry, MyExamRoom, PairIn, PairModeIn, PairPerson, PairRequestIn, PersonOut, SeatIn,
)
from .evaluations import _person, _term, _totals, exam_judges

router = APIRouter(tags=["exams"])
DB = Annotated[Session, Depends(get_session)]
Staff = Annotated[User, Depends(require_role(UserRole.admin, UserRole.instructor))]
Student = Annotated[User, Depends(require_role(UserRole.student))]
NO_CONTENT = status.HTTP_204_NO_CONTENT
THAI_TIME = timezone(timedelta(hours=7))


def _missing(what: str) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, f"ไม่พบ{what}")


def _conflict(why: str) -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, why)


def _lock_cohort(session: Session, cohort_id: uuid.UUID) -> Cohort:
    """One change of a class's seats and pairs at a time."""
    cohort = session.scalar(select(Cohort).where(Cohort.id == cohort_id).with_for_update())
    if cohort is None:
        raise _missing("ห้องเรียน")
    return cohort


def _rooms(session: Session, cohort_ids: list[uuid.UUID], kind: ExamKind) -> dict[uuid.UUID, list[ExamRoom]]:
    """The two exam rooms of each class, made the first time they are needed."""
    if not cohort_ids:
        return {}
    query = select(ExamRoom).where(ExamRoom.cohort_id.in_(cohort_ids), ExamRoom.kind == kind).order_by(ExamRoom.number)
    found = list(session.scalars(query))
    if len(found) < 2 * len(cohort_ids):
        session.execute(insert(ExamRoom).values([
            {"id": uuid.uuid4(), "cohort_id": c, "kind": kind, "number": n} for c in cohort_ids for n in (1, 2)
        ]).on_conflict_do_nothing())
        session.commit()
        found = list(session.scalars(query))
    out: dict[uuid.UUID, list[ExamRoom]] = {}
    for room in found:
        out.setdefault(room.cohort_id, []).append(room)
    return out


def _status(room: ExamRoom) -> str:
    if room.ended_at:
        return "ended"
    if room.starts_at is None:
        return "unset"
    return "running" if room.starts_at <= datetime.now(UTC) else "waiting"


def _room(session: Session, room_id: uuid.UUID) -> ExamRoom:
    room = session.get(ExamRoom, room_id)
    if room is None:
        raise _missing("ห้องสอบ")
    return room


# --- the board --------------------------------------------------------------------------------


@router.get("/courses/{course_id}/exams/{kind}", response_model=ExamBoard)
def exam_board(course_id: uuid.UUID, kind: ExamKind, user: Staff, session: DB):
    course = session.get(Course, course_id)
    if course is None:
        raise _missing("รายวิชา")
    rooms = _rooms(session, list(session.scalars(select(Cohort.id).where(Cohort.course_id == course_id))), kind)
    cohorts = list(session.scalars(select(Cohort).where(Cohort.course_id == course_id).order_by(Cohort.name).options(
        selectinload(Cohort.enrollments).selectinload(Enrollment.student),
        selectinload(Cohort.enrollments).selectinload(Enrollment.group).selectinload(StudentGroup.instructor))))
    enrollments = [e for c in cohorts for e in c.enrollments]
    ids = [e.id for e in enrollments]
    judges = exam_judges(session, enrollments, kind)
    seats = dict(session.execute(select(ExamSeat.enrollment_id, ExamSeat.room_id).where(
        ExamSeat.kind == kind, ExamSeat.enrollment_id.in_(ids))).all())
    committees: dict[uuid.UUID, list[User]] = {}
    room_ids = [r.id for pair in rooms.values() for r in pair]
    for room_id, person in session.execute(select(ExamRoomJudge.room_id, User).join(User, User.id == ExamRoomJudge.instructor_id)
                                           .where(ExamRoomJudge.room_id.in_(room_ids)).order_by(User.full_name)):
        committees.setdefault(room_id, []).append(person)
    mine: dict[uuid.UUID, Evaluation] = {}
    submitted: dict[uuid.UUID, list[uuid.UUID]] = {}
    for e in session.scalars(select(Evaluation).where(Evaluation.kind == kind, Evaluation.enrollment_id.in_(ids))
                             .options(selectinload(Evaluation.scores))):
        if e.evaluator_id == user.id:
            mine[e.enrollment_id] = e
        if e.status == EvaluationStatus.submitted:
            submitted.setdefault(e.enrollment_id, []).append(e.evaluator_id)

    entries = {x.enrollment_id: x for x in session.scalars(select(ExamEntry).where(
        ExamEntry.kind == kind, ExamEntry.enrollment_id.in_(ids)))}

    def student(e: Enrollment) -> ExamStudent:
        own, sent, entry = mine.get(e.id), submitted.get(e.id, []), entries.get(e.id)
        return ExamStudent(
            enrollment_id=e.id, seq=e.seq, student_id=e.student_id, student_number=e.student.student_number,
            full_name=e.student.full_name, group_number=e.group.number if e.group else None,
            advisor=_person(e.group.instructor) if e.group else None, final_team=e.final_team,
            my_evaluation_id=own.id if own else None, my_status=own.status.value if own else None,
            my_total=_totals(own, own.rubric)[0] if own else None, submitted_count=len(sent),
            former_count=sum(1 for evaluator in sent if evaluator not in judges[e.id]),
            committee_count=len(judges[e.id]), can_evaluate=user.id in judges[e.id],
            subject=entry.subject if entry else None, topic=entry.topic if entry else None,
        )

    classes = []
    for cohort in cohorts:
        by_room: dict[uuid.UUID | None, list[ExamStudent]] = {}
        for e in cohort.enrollments:
            by_room.setdefault(seats.get(e.id), []).append(student(e))
        classes.append(ExamClass(
            cohort_id=cohort.id, cohort=cohort.name, starts_at=rooms[cohort.id][0].starts_at,
            entries_open_at=rooms[cohort.id][0].entries_open_at,
            unseated=by_room.get(None, []),
            rooms=[ExamRoomOut(
                id=r.id, number=r.number, place=r.place, status=_status(r), ended_at=r.ended_at,
                committee=[_person(u) for u in committees.get(r.id, [])],
                i_am_committee=any(u.id == user.id for u in committees.get(r.id, [])),
                students=by_room.get(r.id, []),
            ) for r in rooms[cohort.id]],
        ))
    instructors = session.scalars(
        select(User).where(User.role == UserRole.instructor, User.is_active).order_by(User.full_name))
    return ExamBoard(course_id=course.id, kind=kind.value, pair_mode=course.pair_mode, classes=classes,
                     instructors=[_person(u) for u in instructors])


# --- time and place ---------------------------------------------------------------------------


@router.put("/cohorts/{cohort_id}/exams/{kind}/start", status_code=NO_CONTENT)
def set_start(cohort_id: uuid.UUID, kind: ExamKind, body: ExamStartIn, _: Staff, session: DB):
    """Both rooms start together."""
    _rooms(session, [_lock_cohort(session, cohort_id).id], kind)
    rooms = _rooms(session, [cohort_id], kind)[cohort_id]
    if any(r.ended_at for r in rooms):
        raise _conflict("มีห้องที่จบการสอบแล้ว เปิดการสอบห้องนั้นต่อก่อนจึงเปลี่ยนเวลาเริ่มได้")
    for r in rooms:
        r.starts_at = body.starts_at
    session.commit()


@router.post("/cohorts/{cohort_id}/exams/{kind}/reset", status_code=NO_CONTENT)
def reset_exam(cohort_id: uuid.UUID, kind: ExamKind, _: Staff, session: DB):
    """Start over: both rooms go back to having no start time. Rooms, committees, pairs and scores stay."""
    _lock_cohort(session, cohort_id)
    for r in session.scalars(select(ExamRoom).where(ExamRoom.cohort_id == cohort_id, ExamRoom.kind == kind)):
        r.starts_at = r.ended_at = None
    session.commit()


@router.put("/cohorts/{cohort_id}/exams/{kind}/entries", status_code=NO_CONTENT)
def open_entries(cohort_id: uuid.UUID, kind: ExamKind, body: ExamEntriesIn, _: Staff, session: DB):
    """Let the class fill in what they will teach (about a week before the exam), or stop it. What was
    already sent stays."""
    _rooms(session, [_lock_cohort(session, cohort_id).id], kind)
    for r in _rooms(session, [cohort_id], kind)[cohort_id]:
        r.entries_open_at = (r.entries_open_at or datetime.now(UTC)) if body.open else None
    session.commit()


@router.patch("/exam-rooms/{room_id}", status_code=NO_CONTENT)
def set_place(room_id: uuid.UUID, body: ExamRoomPatch, _: Staff, session: DB):
    _room(session, room_id).place = (body.place or "").strip() or None
    session.commit()


@router.post("/exam-rooms/{room_id}/end", status_code=NO_CONTENT)
def end_room(room_id: uuid.UUID, _: Staff, session: DB):
    """This room is done; the other one goes on. Scores can still be given and sent afterwards."""
    room = _room(session, room_id)
    if room.ended_at:
        return
    if _status(room) != "running":
        raise _conflict("ยังไม่ถึงเวลาเริ่มสอบ" if room.starts_at else "ตั้งเวลาเริ่มสอบก่อน")
    room.ended_at = datetime.now(UTC)
    session.commit()


@router.post("/exam-rooms/{room_id}/resume", status_code=NO_CONTENT)
def resume_room(room_id: uuid.UUID, _: Staff, session: DB):
    """Undo "end" pressed by mistake."""
    _room(session, room_id).ended_at = None
    session.commit()


@router.put("/exam-rooms/{room_id}/committee", response_model=list[PersonOut])
def set_committee(room_id: uuid.UUID, body: CommitteeIn, _: Staff, session: DB):
    """The rooms run at the same time, so nobody sits in both. In the midterm a room is never supervised by
    the advisor of a student in it; in the final any instructor may be chosen."""
    room = _room(session, room_id)
    _lock_cohort(session, room.cohort_id)
    wanted = list(dict.fromkeys(body.instructor_ids))
    people = {u.id: u for u in session.scalars(select(User).where(User.id.in_(wanted)))}
    if any(i not in people or people[i].role != UserRole.instructor for i in wanted):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "ผู้คุมสอบต้องเป็นอาจารย์")
    busy = session.scalar(select(User).join(ExamRoomJudge, ExamRoomJudge.instructor_id == User.id)
                          .join(ExamRoom, ExamRoom.id == ExamRoomJudge.room_id)
                          .where(ExamRoom.cohort_id == room.cohort_id, ExamRoom.kind == room.kind, ExamRoom.id != room.id,
                                 User.id.in_(wanted)).limit(1))
    if busy:
        raise _conflict(f"{busy.full_name} เป็นผู้คุมสอบอีกห้องซึ่งสอบเวลาเดียวกัน")
    if room.kind == ExamKind.midterm:
        advisor = session.scalar(select(User).join(StudentGroup, StudentGroup.instructor_id == User.id)
                                 .join(Enrollment, Enrollment.group_id == StudentGroup.id)
                                 .join(ExamSeat, ExamSeat.enrollment_id == Enrollment.id)
                                 .where(ExamSeat.room_id == room_id, User.id.in_(wanted)).limit(1))
        if advisor:
            raise _conflict(f"{advisor.full_name} เป็นอาจารย์ที่ปรึกษาของนักศึกษาในห้องนี้ กลางภาคต้องให้อาจารย์ท่านอื่นคุมสอบ")
    session.execute(delete(ExamRoomJudge).where(ExamRoomJudge.room_id == room_id))
    session.add_all(ExamRoomJudge(room_id=room_id, instructor_id=i) for i in wanted)
    session.commit()
    return [_person(u) for u in sorted(people.values(), key=lambda u: u.full_name)]


# --- who sits where ---------------------------------------------------------------------------


def _team(session: Session, cohort_id: uuid.UUID, team: int) -> list[Enrollment]:
    return list(session.scalars(select(Enrollment).where(
        Enrollment.cohort_id == cohort_id, Enrollment.final_team == team).order_by(Enrollment.seq)))


def _seat(session: Session, ids: list[uuid.UUID], kind: ExamKind, room_id: uuid.UUID | None) -> None:
    session.execute(delete(ExamSeat).where(ExamSeat.enrollment_id.in_(ids), ExamSeat.kind == kind))
    if room_id:
        session.add_all(ExamSeat(enrollment_id=i, kind=kind, room_id=room_id) for i in ids)
    session.flush()


@router.put("/exams/{kind}/seats/{enrollment_id}", status_code=NO_CONTENT)
def set_seat(kind: ExamKind, enrollment_id: uuid.UUID, body: SeatIn, _: Staff, session: DB):
    """Move a student to the other room, or out of both. In the final the whole pair moves."""
    enrollment = session.get(Enrollment, enrollment_id)
    if enrollment is None:
        raise _missing("นักศึกษา")
    _lock_cohort(session, enrollment.cohort_id)
    if body.room_id:
        room = _room(session, body.room_id)
        if room.cohort_id != enrollment.cohort_id or room.kind != kind:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "ห้องสอบนี้ไม่ใช่ของนักศึกษาห้องนี้")
        if kind == ExamKind.midterm and enrollment.group and session.get(
                ExamRoomJudge, (room.id, enrollment.group.instructor_id)):
            raise _conflict("ผู้คุมสอบห้องนี้เป็นอาจารย์ที่ปรึกษาของนักศึกษาคนนี้ กลางภาคต้องสอบอีกห้อง")
    paired = kind == ExamKind.final and enrollment.final_team is not None
    members = _team(session, enrollment.cohort_id, enrollment.final_team) if paired else [enrollment]
    _seat(session, [e.id for e in members], kind, body.room_id)
    session.commit()


@router.post("/cohorts/{cohort_id}/exams/{kind}/split", status_code=NO_CONTENT)
def split(cohort_id: uuid.UUID, kind: ExamKind, _: Staff, session: DB):
    """Seat everyone who has no room yet, about half in each room; those already seated stay.
    Midterm: students of the same advisor stay together, away from a room that advisor supervises, so each
    advisor can supervise the other room. Final: in roster order, pairs together."""
    _rooms(session, [_lock_cohort(session, cohort_id).id], kind)
    _lock_cohort(session, cohort_id)
    rooms = _rooms(session, [cohort_id], kind)[cohort_id]
    everyone = list(session.scalars(select(Enrollment).where(Enrollment.cohort_id == cohort_id).order_by(Enrollment.seq)
                                    .options(selectinload(Enrollment.group))))
    seated = {s.enrollment_id: s.room_id for s in session.scalars(select(ExamSeat).where(
        ExamSeat.kind == kind, ExamSeat.enrollment_id.in_([e.id for e in everyone])))}
    waiting = [e for e in everyone if e.id not in seated]
    size = {r.id: sum(1 for x in seated.values() if x == r.id) for r in rooms}
    half = (len(everyone) + 1) // 2

    def seat(unit: list[Enrollment], room: ExamRoom) -> None:
        _seat(session, [e.id for e in unit], kind, room.id)
        size[room.id] += len(unit)

    if kind == ExamKind.final:
        pairs: dict[object, list[Enrollment]] = {}
        for e in waiting:
            pairs.setdefault(e.final_team or e.id, []).append(e)
        for unit in pairs.values():
            seat(unit, rooms[0] if size[rooms[0].id] + len(unit) <= half else rooms[1])
    else:
        judges = set(session.execute(select(ExamRoomJudge.room_id, ExamRoomJudge.instructor_id).where(
            ExamRoomJudge.room_id.in_(size))).tuples())
        for unit in sorted(_midterm_units(waiting, half), key=len, reverse=True):
            advisor = unit[0].group.instructor_id if unit[0].group else None
            seat(unit, min((r for r in rooms if (r.id, advisor) not in judges), key=lambda r: size[r.id]))
    session.commit()


def _midterm_units(students: list[Enrollment], half: int) -> list[list[Enrollment]]:
    """Students to keep in one room: those of one advisor; if that is over half the class, of one practice
    group; if that is too, nobody."""
    def split_by(unit: list[Enrollment], keys: list) -> list[list[Enrollment]]:
        if not keys or (len(unit) <= half and unit is not students):
            return [unit]
        parts: dict[object, list[Enrollment]] = {}
        for e in unit:
            parts.setdefault(keys[0](e), []).append(e)
        return [small for part in parts.values() for small in split_by(part, keys[1:])]
    return split_by(students, [
        lambda e: (e.group.instructor_id or e.group_id) if e.group else e.id, lambda e: e.group_id or e.id, lambda e: e.id])


# --- pairs for the final ----------------------------------------------------------------------


@router.put("/courses/{course_id}/pair-mode", status_code=NO_CONTENT)
def set_pair_mode(course_id: uuid.UUID, body: PairModeIn, _: Staff, session: DB):
    """Who makes the pairs this year. Pairs already made stay either way."""
    course = session.get(Course, course_id)
    if course is None:
        raise _missing("รายวิชา")
    course.pair_mode = body.mode
    if body.mode == "instructor":
        session.execute(delete(PairRequest).where(PairRequest.from_id.in_(
            select(Enrollment.id).join(Cohort).where(Cohort.course_id == course_id))))
    session.commit()


def _pair(session: Session, cohort_id: uuid.UUID, ids: list[uuid.UUID]) -> None:
    """Make a pair and put its members in one exam room. The caller holds the class's lock."""
    members = list(session.scalars(select(Enrollment).where(Enrollment.id.in_(ids), Enrollment.cohort_id == cohort_id)
                                   .order_by(Enrollment.seq).options(selectinload(Enrollment.student))
                                   .execution_options(populate_existing=True)))
    if len(members) != len(set(ids)):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "ต้องเป็นนักศึกษาในห้องเรียนเดียวกัน")
    for e in members:
        if e.final_team is not None:
            raise _conflict(f"{e.student.full_name} มีคู่แล้ว")
    used = set(session.scalars(select(Enrollment.final_team).where(
        Enrollment.cohort_id == cohort_id, Enrollment.final_team.is_not(None))))
    number = next(n for n in range(1, len(used) + 2) if n not in used)
    for e in members:
        e.final_team = number
    session.execute(delete(PairRequest).where(or_(PairRequest.from_id.in_(ids), PairRequest.to_id.in_(ids))))
    seats = dict(session.execute(select(ExamSeat.enrollment_id, ExamSeat.room_id).where(
        ExamSeat.kind == ExamKind.final, ExamSeat.enrollment_id.in_(ids))).all())
    room_id = next((seats[e.id] for e in members if e.id in seats), None)
    if room_id:
        _seat(session, [e.id for e in members], ExamKind.final, room_id)


@router.post("/cohorts/{cohort_id}/pairs", status_code=NO_CONTENT)
def make_pair(cohort_id: uuid.UUID, body: PairIn, _: Staff, session: DB):
    """Two students teach together; three when the class has an odd number of students."""
    _lock_cohort(session, cohort_id)
    ids = list(dict.fromkeys(body.enrollment_ids))
    if len(ids) < 2:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "เลือกนักศึกษา 2 คน")
    if len(ids) == 3 and session.scalar(
            select(func.count(Enrollment.id)).where(Enrollment.cohort_id == cohort_id)) % 2 == 0:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "ห้องนี้มีนักศึกษาเป็นจำนวนคู่ จับได้คู่ละ 2 คน")
    _pair(session, cohort_id, ids)
    session.commit()


@router.delete("/cohorts/{cohort_id}/pairs/{number}", status_code=NO_CONTENT)
def undo_pair(cohort_id: uuid.UUID, number: int, _: Staff, session: DB):
    _lock_cohort(session, cohort_id)
    for e in _team(session, cohort_id, number):
        e.final_team = None
    session.commit()


# --- the student's side -----------------------------------------------------------------------


def _pair_person(e: Enrollment) -> PairPerson:
    return PairPerson(enrollment_id=e.id, full_name=e.student.full_name, student_number=e.student.student_number)


def _my_entry(session: Session, me: Enrollment, kind: ExamKind) -> MyExamEntry:
    """Open once the instructor says so, until the room ends or a result is sent. What was sent can be
    changed until the day of the exam; someone who sent nothing can still do so on the day."""
    entry = session.get(ExamEntry, (me.id, kind))
    rooms = list(session.scalars(select(ExamRoom).where(ExamRoom.cohort_id == me.cohort_id, ExamRoom.kind == kind)))
    seat = session.get(ExamSeat, (me.id, kind))
    is_open = any(r.entries_open_at for r in rooms)
    over = any(r.ended_at for r in rooms if seat and r.id == seat.room_id) or session.scalar(
        select(Evaluation.id).where(Evaluation.enrollment_id == me.id, Evaluation.kind == kind,
                                    Evaluation.status == EvaluationStatus.submitted).limit(1)) is not None
    today = datetime.now(THAI_TIME).date()
    exam_day = any(r.starts_at and r.starts_at.astimezone(THAI_TIME).date() <= today for r in rooms)
    return MyExamEntry(kind=kind.value, subject=entry.subject if entry else None, topic=entry.topic if entry else None,
                       open=is_open, can_edit=is_open and not over and not (entry and exam_day))


def _editable(session: Session, user: User, enrollment_id: uuid.UUID, kind: ExamKind) -> Enrollment:
    me = session.get(Enrollment, enrollment_id)
    if me is None or me.student_id != user.id:
        raise _missing("รายวิชาของคุณ")
    state = _my_entry(session, me, kind)
    if not state.can_edit:
        raise _conflict("ถึงวันสอบแล้ว แก้วิชาและเรื่องที่จะสอนไม่ได้" if state.open else "อาจารย์ยังไม่เปิดให้กรอกวิชาและเรื่องที่จะสอน")
    return me


@router.put("/me/exams/{enrollment_id}/{kind}", response_model=MyExamEntry)
def save_entry(enrollment_id: uuid.UUID, kind: ExamKind, body: ExamEntryIn, user: Student, session: DB):
    """The student says what they will teach, so evaluators only give scores."""
    me = _editable(session, user, enrollment_id, kind)
    subject, topic = body.subject.strip(), body.topic.strip()
    if not subject or not topic:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "กรอกวิชาและเรื่องที่จะสอนให้ครบ")
    session.merge(ExamEntry(enrollment_id=enrollment_id, kind=kind, subject=subject, topic=topic))
    session.commit()
    return _my_entry(session, me, kind)


@router.delete("/me/exams/{enrollment_id}/{kind}", response_model=MyExamEntry)
def delete_entry(enrollment_id: uuid.UUID, kind: ExamKind, user: Student, session: DB):
    me = _editable(session, user, enrollment_id, kind)
    session.execute(delete(ExamEntry).where(ExamEntry.enrollment_id == enrollment_id, ExamEntry.kind == kind))
    session.commit()
    return _my_entry(session, me, kind)


@router.get("/me/exams", response_model=list[MyExam])
def my_exams(user: Student, session: DB):
    """When and where this student's exams are, and who they teach the final with."""
    out = []
    for me in session.scalars(select(Enrollment).where(Enrollment.student_id == user.id).options(
            selectinload(Enrollment.cohort).selectinload(Cohort.course))):
        course = me.cohort.course
        rooms = list(session.scalars(select(ExamRoom).join(ExamSeat, ExamSeat.room_id == ExamRoom.id)
                                     .where(ExamSeat.enrollment_id == me.id).order_by(ExamRoom.kind)))
        classmates = list(session.scalars(select(Enrollment).where(
            Enrollment.cohort_id == me.cohort_id, Enrollment.id != me.id).order_by(Enrollment.seq)
            .options(selectinload(Enrollment.student))))
        choosing = course.pair_mode == "student" and me.final_team is None
        requests = list(session.scalars(select(PairRequest).where(
            or_(PairRequest.from_id == me.id, PairRequest.to_id == me.id)))) if choosing else []
        asked = next((r.to_id for r in requests if r.from_id == me.id), None)
        incoming = {r.from_id for r in requests if r.to_id == me.id}
        out.append(MyExam(
            enrollment_id=me.id, course=course.name, term=_term(course), cohort=me.cohort.name,
            pair_mode=course.pair_mode, team=me.final_team,
            partners=[_pair_person(e) for e in classmates if me.final_team is not None and e.final_team == me.final_team],
            asked=next((_pair_person(e) for e in classmates if e.id == asked), None),
            incoming=[_pair_person(e) for e in classmates if e.id in incoming],
            candidates=[_pair_person(e) for e in classmates if e.final_team is None] if choosing else [],
            rooms=[MyExamRoom(kind=r.kind.value, number=r.number, place=r.place, starts_at=r.starts_at,
                              ended_at=r.ended_at, status=_status(r)) for r in rooms],
            entries=[_my_entry(session, me, kind) for kind in ExamKind],
        ))
    return out


def _my_choice(session: Session, user: User, enrollment_id: uuid.UUID) -> Enrollment:
    """The student's own enrollment, while they may still choose a partner."""
    me = session.get(Enrollment, enrollment_id)
    if me is None or me.student_id != user.id:
        raise _missing("รายวิชาของคุณ")
    _lock_cohort(session, me.cohort_id)
    session.refresh(me)
    if me.cohort.course.pair_mode != "student":
        raise _conflict("ปีนี้อาจารย์เป็นผู้จับคู่ให้")
    if me.final_team is not None:
        raise _conflict("คุณมีคู่แล้ว ถ้าต้องการเปลี่ยนให้แจ้งอาจารย์")
    return me


@router.put("/me/pair-request", status_code=NO_CONTENT)
def ask_partner(body: PairRequestIn, user: Student, session: DB):
    """Ask one classmate at a time; asking another replaces the first. Asking someone who already asked
    you makes the pair."""
    me = _my_choice(session, user, body.enrollment_id)
    partner = session.get(Enrollment, body.partner_id, populate_existing=True)
    if partner is None or partner.cohort_id != me.cohort_id or partner.id == me.id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "เลือกเพื่อนในห้องเรียนเดียวกัน")
    if partner.final_team is not None:
        raise _conflict("เพื่อนคนนี้มีคู่แล้ว")
    theirs = session.get(PairRequest, partner.id)
    if theirs and theirs.to_id == me.id:
        _pair(session, me.cohort_id, [me.id, partner.id])
    else:
        session.merge(PairRequest(from_id=me.id, to_id=partner.id))
    session.commit()


@router.delete("/me/pair-request/{from_id}", status_code=NO_CONTENT)
def drop_request(from_id: uuid.UUID, user: Student, session: DB):
    """Take back a request the student sent, or turn down one they got."""
    request = session.get(PairRequest, from_id)
    if request is None:
        return
    if user.id not in {session.get(Enrollment, i).student_id for i in (request.from_id, request.to_id)}:
        raise _missing("คำขอ")
    session.delete(request)
    session.commit()
