"""How a class sits its exams, decided with the user (2026-12-25, 2026-12-26).

Midterm and final: each class splits into exam groups (ExamRoom), two to begin with. Each has its own
supervisors and place, and starts and ends when one of its supervisors says so. The final is taught in pairs, made by the instructors, by the students themselves, or from
the midterm scores (a strong student with a weak one); which one is a setting of the course (it changes from year to year). Scoring is in evaluations.py.
"""

import uuid
from datetime import UTC, datetime, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from ..auth import require_role
from ..db import get_session
from ..models import (
    Cohort, Course, Enrollment, Evaluation, EvaluationStatus, ExamEntry, ExamKind, ExamRoom, ExamRoomJudge, ExamSeat, PairRequest,
    StudentGroup, User, UserRole,
)
from ..schemas import (
    CommitteeIn, ExamBoard, ExamCallIn, ExamClass, ExamEntriesIn, ExamEntryIn, ExamOrderIn, ExamRoomOut, ExamRoomPatch, ExamStartIn, ExamStudent,
    MyExam, MyExamEntry, MyExamRoom, PairIn, PairModeIn, PairPerson, PairRequestIn, PersonOut, QueuePlace, ScoredPerson, ScorePairs,
    SeatIn,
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
    """The exam groups of each class; the first two are made the first time they are needed."""
    if not cohort_ids:
        return {}
    query = select(ExamRoom).where(ExamRoom.cohort_id.in_(cohort_ids), ExamRoom.kind == kind).order_by(ExamRoom.number)
    found = list(session.scalars(query))
    new = set(cohort_ids) - {r.cohort_id for r in found}
    if new:
        session.execute(insert(ExamRoom).values([
            {"id": uuid.uuid4(), "cohort_id": c, "kind": kind, "number": n} for c in new for n in (1, 2)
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
    return "running" if room.started_at else "waiting"


def _room(session: Session, room_id: uuid.UUID) -> ExamRoom:
    room = session.get(ExamRoom, room_id)
    if room is None:
        raise _missing("กลุ่มสอบ")
    return room


def _my_room(session: Session, room_id: uuid.UUID, user: User) -> ExamRoom:
    """The group, locked, for one of its supervisors: only they start and end its exam (or an admin)."""
    room = session.scalar(select(ExamRoom).where(ExamRoom.id == room_id).with_for_update().execution_options(populate_existing=True))
    if room is None:
        raise _missing("กลุ่มสอบ")
    if user.role != UserRole.admin and session.get(ExamRoomJudge, (room_id, user.id)) is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "เฉพาะผู้คุมสอบของกลุ่มนี้ที่เริ่มสอบ เรียกคิว หรือจบการสอบได้")
    return room


def _orders(session: Session, room_ids: list[uuid.UUID]) -> dict[tuple[uuid.UUID, uuid.UUID], int]:
    """By (exam group, enrollment): when each student teaches: 1, 2, 3 ... without gaps, the same for a pair."""
    rows = session.execute(
        select(ExamSeat.room_id, ExamSeat.enrollment_id, func.dense_rank().over(partition_by=ExamSeat.room_id, order_by=ExamSeat.position))
        .where(ExamSeat.room_id.in_(room_ids), ExamSeat.position.is_not(None)))
    return {(room_id, enrollment_id): rank for room_id, enrollment_id, rank in rows}


def _now(session: Session, room_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
    """By exam group: which place in the order (as in _orders) is teaching now. Groups that called nobody are left out."""
    return dict(session.execute(
        select(ExamRoom.id, func.count(func.distinct(ExamSeat.position))).join(ExamSeat, ExamSeat.room_id == ExamRoom.id)
        .where(ExamRoom.id.in_(room_ids), ExamSeat.position <= ExamRoom.called_position).group_by(ExamRoom.id)).all())


def _units(session: Session, room: ExamRoom) -> list[tuple[ExamSeat, uuid.UUID | int]]:
    """The group's seats in class order, each with who teaches together: the pair in the final, else the student alone."""
    return [(seat, team if room.kind == ExamKind.final and team is not None else seat.enrollment_id)
            for seat, team in session.execute(
                select(ExamSeat, Enrollment.final_team).join(Enrollment, Enrollment.id == ExamSeat.enrollment_id)
                .where(ExamSeat.room_id == room.id).order_by(Enrollment.seq))]


def _complete_order(session: Session, room: ExamRoom) -> None:
    """Once the exam runs everyone has a place: those who drew none, or joined late, come last, in class order."""
    seats = _units(session, room)
    places = {unit: seat.position for seat, unit in seats if seat.position is not None}
    last = max([*places.values(), room.called_position or 0], default=0)
    for seat, unit in seats:
        if seat.position is None:
            if unit not in places:
                last += 1
                places[unit] = last
            seat.position = places[unit]
    session.flush()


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
    room_ids = [r.id for group in rooms.values() for r in group]
    orders, now = _orders(session, room_ids), _now(session, room_ids)
    starters = {u.id: u for u in session.scalars(select(User).where(
        User.id.in_({r.started_by_id for group in rooms.values() for r in group if r.started_by_id})))}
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
            order=orders.get((seats.get(e.id), e.id)),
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
                id=r.id, number=r.number, place=r.place, status=_status(r), started_at=r.started_at,
                started_by=_person(starters.get(r.started_by_id)), ended_at=r.ended_at,
                now_order=now.get(r.id),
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
    """The planned time, shown to students. Each group really starts when a supervisor presses start."""
    _rooms(session, [_lock_cohort(session, cohort_id).id], kind)
    for r in _rooms(session, [cohort_id], kind)[cohort_id]:
        r.starts_at = body.starts_at
    session.commit()


@router.put("/cohorts/{cohort_id}/exams/{kind}/entries", status_code=NO_CONTENT)
def open_entries(cohort_id: uuid.UUID, kind: ExamKind, body: ExamEntriesIn, _: Staff, session: DB):
    """Let the class fill in what they will teach (about a week before the exam), or stop it. What was
    already sent stays."""
    _rooms(session, [_lock_cohort(session, cohort_id).id], kind)
    for r in _rooms(session, [cohort_id], kind)[cohort_id]:
        r.entries_open_at = (r.entries_open_at or datetime.now(UTC)) if body.open else None
    session.commit()


@router.post("/cohorts/{cohort_id}/exams/{kind}/rooms", status_code=NO_CONTENT)
def add_room(cohort_id: uuid.UUID, kind: ExamKind, _: Staff, session: DB):
    """One more exam group, with the first free number."""
    _rooms(session, [_lock_cohort(session, cohort_id).id], kind)
    _lock_cohort(session, cohort_id)
    rooms = _rooms(session, [cohort_id], kind)[cohort_id]
    used = {r.number for r in rooms}
    session.add(ExamRoom(cohort_id=cohort_id, kind=kind, number=next(n for n in range(1, len(used) + 2) if n not in used),
                         starts_at=rooms[0].starts_at, entries_open_at=rooms[0].entries_open_at))
    session.commit()


@router.delete("/exam-rooms/{room_id}", status_code=NO_CONTENT)
def delete_room(room_id: uuid.UUID, _: Staff, session: DB):
    """Its students go back to having no exam group; scores already given stay."""
    room = _room(session, room_id)
    _lock_cohort(session, room.cohort_id)
    session.refresh(room, with_for_update=True)
    if room.started_at:
        raise _conflict("กลุ่มนี้เริ่มสอบแล้ว กดรีเซ็ตก่อนจึงลบได้")
    if session.scalar(select(func.count(ExamRoom.id)).where(
            ExamRoom.cohort_id == room.cohort_id, ExamRoom.kind == room.kind)) == 1:
        raise _conflict("ต้องมีกลุ่มสอบอย่างน้อย 1 กลุ่ม")
    session.delete(room)
    session.commit()


@router.patch("/exam-rooms/{room_id}", status_code=NO_CONTENT)
def set_place(room_id: uuid.UUID, body: ExamRoomPatch, _: Staff, session: DB):
    _room(session, room_id).place = (body.place or "").strip() or None
    session.commit()


@router.post("/exam-rooms/{room_id}/start", status_code=NO_CONTENT)
def start_room(room_id: uuid.UUID, user: Staff, session: DB):
    """One supervisor starts the exam for the whole group; if two press, the first one counts."""
    _lock_cohort(session, _room(session, room_id).cohort_id)
    room = _my_room(session, room_id, user)
    if room.started_at is None:
        room.started_at, room.started_by_id = datetime.now(UTC), user.id
        _complete_order(session, room)
        session.commit()


@router.put("/exam-rooms/{room_id}/call", status_code=NO_CONTENT)
def call(room_id: uuid.UUID, body: ExamCallIn, user: Staff, session: DB):
    """Whose turn it is to teach; the students of the group see it. It names the student, not "the next one", so two
    supervisors pressing at once do not skip anybody."""
    _lock_cohort(session, _room(session, room_id).cohort_id)
    room = _my_room(session, room_id, user)
    if _status(room) != "running":
        raise _conflict("กลุ่มนี้ไม่ได้กำลังสอบอยู่")
    _complete_order(session, room)
    if body.enrollment_id is None:
        room.called_position = None
    else:
        seat = session.scalar(select(ExamSeat).where(ExamSeat.room_id == room_id, ExamSeat.enrollment_id == body.enrollment_id))
        if seat is None:
            raise _conflict("นักศึกษาคนนี้ไม่ได้อยู่ในกลุ่มแล้ว")
        room.called_position = seat.position
    session.commit()


@router.post("/exam-rooms/{room_id}/end", status_code=NO_CONTENT)
def end_room(room_id: uuid.UUID, user: Staff, session: DB):
    """This group is done; the others go on. Scores can still be given and sent afterwards."""
    room = _my_room(session, room_id, user)
    if room.ended_at:
        return
    if room.started_at is None:
        raise _conflict("กลุ่มนี้ยังไม่เริ่มสอบ")
    room.ended_at = datetime.now(UTC)
    session.commit()


@router.post("/exam-rooms/{room_id}/resume", status_code=NO_CONTENT)
def resume_room(room_id: uuid.UUID, user: Staff, session: DB):
    """Undo "end" pressed by mistake."""
    _my_room(session, room_id, user).ended_at = None
    session.commit()


@router.post("/exam-rooms/{room_id}/reset", status_code=NO_CONTENT)
def reset_room(room_id: uuid.UUID, user: Staff, session: DB):
    """Back to not started. Place, supervisors, students and scores stay."""
    room = _my_room(session, room_id, user)
    room.started_at = room.started_by_id = room.ended_at = room.called_position = None
    session.commit()


@router.put("/exam-rooms/{room_id}/committee", response_model=list[PersonOut])
def set_committee(room_id: uuid.UUID, body: CommitteeIn, _: Staff, session: DB):
    """Any instructor may be chosen, but the groups sit at about the same time, so nobody is in two of them."""
    room = _room(session, room_id)
    _lock_cohort(session, room.cohort_id)
    wanted = list(dict.fromkeys(body.instructor_ids))
    people = {u.id: u for u in session.scalars(select(User).where(User.id.in_(wanted)))}
    if any(i not in people or people[i].role != UserRole.instructor for i in wanted):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "ผู้คุมสอบต้องเป็นอาจารย์")
    busy = session.execute(select(User.full_name, ExamRoom.number).join(ExamRoomJudge, ExamRoomJudge.instructor_id == User.id)
                           .join(ExamRoom, ExamRoom.id == ExamRoomJudge.room_id)
                           .where(ExamRoom.cohort_id == room.cohort_id, ExamRoom.kind == room.kind, ExamRoom.id != room.id,
                                  User.id.in_(wanted)).limit(1)).first()
    if busy:
        raise _conflict(f"{busy.full_name} เป็นผู้คุมสอบกลุ่ม {busy.number} อยู่แล้ว")
    session.execute(delete(ExamRoomJudge).where(ExamRoomJudge.room_id == room_id))
    session.add_all(ExamRoomJudge(room_id=room_id, instructor_id=i) for i in wanted)
    session.commit()
    return [_person(u) for u in sorted(people.values(), key=lambda u: u.full_name)]


# --- who sits where ---------------------------------------------------------------------------


def _team(session: Session, cohort_id: uuid.UUID, team: int) -> list[Enrollment]:
    return list(session.scalars(select(Enrollment).where(
        Enrollment.cohort_id == cohort_id, Enrollment.final_team == team).order_by(Enrollment.seq)))


def _seat(session: Session, ids: list[uuid.UUID], kind: ExamKind, room_id: uuid.UUID | None) -> None:
    """Whoever was already in the group keeps the place in its order, and a partner joining them shares it."""
    mine = (ExamSeat.enrollment_id.in_(ids), ExamSeat.kind == kind)
    position = session.scalar(select(func.min(ExamSeat.position)).where(*mine, ExamSeat.room_id == room_id)) if room_id else None
    session.execute(delete(ExamSeat).where(*mine))
    if room_id:
        session.add_all(ExamSeat(enrollment_id=i, kind=kind, room_id=room_id, position=position) for i in ids)
    session.flush()


@router.put("/exam-rooms/{room_id}/order", status_code=NO_CONTENT)
def set_order(room_id: uuid.UUID, body: ExamOrderIn, _: Staff, session: DB):
    """The order in which the group teaches. One member stands for the pair in the final; whoever is not listed has none yet."""
    room = _room(session, room_id)
    _lock_cohort(session, room.cohort_id)
    session.refresh(room, with_for_update=True)
    if room.started_at:
        raise _conflict("กลุ่มนี้เริ่มสอบแล้ว เปลี่ยนลำดับไม่ได้")
    seats = _units(session, room)
    units = {seat.enrollment_id: unit for seat, unit in seats}
    if any(i not in units for i in body.enrollment_ids):
        raise _conflict("รายชื่อในกลุ่มเปลี่ยนไปแล้ว ปิดหน้าต่างแล้วลองใหม่")
    places = {u: n for n, u in enumerate(dict.fromkeys(units[i] for i in body.enrollment_ids), 1)}
    for seat, unit in seats:
        seat.position = places.get(unit)
    session.commit()


@router.put("/exams/{kind}/seats/{enrollment_id}", status_code=NO_CONTENT)
def set_seat(kind: ExamKind, enrollment_id: uuid.UUID, body: SeatIn, _: Staff, session: DB):
    """Move a student to an exam group, or out of all of them. In the final the whole pair moves."""
    enrollment = session.get(Enrollment, enrollment_id)
    if enrollment is None:
        raise _missing("นักศึกษา")
    _lock_cohort(session, enrollment.cohort_id)
    if body.room_id:
        room = _room(session, body.room_id)
        if room.cohort_id != enrollment.cohort_id or room.kind != kind:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "กลุ่มสอบนี้ไม่ใช่ของนักศึกษาห้องนี้")
    paired = kind == ExamKind.final and enrollment.final_team is not None
    members = _team(session, enrollment.cohort_id, enrollment.final_team) if paired else [enrollment]
    _seat(session, [e.id for e in members], kind, body.room_id)
    session.commit()


# --- pairs for the final ----------------------------------------------------------------------


@router.put("/courses/{course_id}/pair-mode", status_code=NO_CONTENT)
def set_pair_mode(course_id: uuid.UUID, body: PairModeIn, _: Staff, session: DB):
    """How the pairs are made this year. Pairs already made stay, and so do the students' requests, which wait
    until they may choose again: looking at another way loses nothing."""
    course = session.get(Course, course_id)
    if course is None:
        raise _missing("รายวิชา")
    course.pair_mode = body.mode
    session.commit()


def _pair(session: Session, cohort_id: uuid.UUID, ids: list[uuid.UUID]) -> None:
    """Make a pair and put its members in one exam group. The caller holds the class's lock."""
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


def _by_score(session: Session, cohort_id: uuid.UUID) -> tuple[list[list[Enrollment]], list[Enrollment], dict[uuid.UUID, float]]:
    """Pairs for the students still without one: the best midterm score with the lowest, the next best with the
    next lowest. Someone without a score waits, and so does the middle one of an odd number, unless the class is
    odd and nobody else waits: then the last pair is a three."""
    everyone = list(session.scalars(select(Enrollment).where(Enrollment.cohort_id == cohort_id).order_by(Enrollment.seq)
                                    .options(selectinload(Enrollment.student))))
    totals: dict[uuid.UUID, list[float]] = {}
    for e in session.scalars(select(Evaluation).where(
            Evaluation.kind == ExamKind.midterm, Evaluation.status == EvaluationStatus.submitted,
            Evaluation.enrollment_id.in_([x.id for x in everyone])).options(selectinload(Evaluation.scores))):
        totals.setdefault(e.enrollment_id, []).append(sum(x.score for x in e.scores))
    scores = {i: round(sum(t) / len(t), 2) for i, t in totals.items()}
    free = [e for e in everyone if e.final_team is None]
    waiting = [e for e in free if e.id not in scores]
    ranked = sorted((e for e in free if e.id in scores), key=lambda e: (-scores[e.id], e.seq))
    half = len(ranked) // 2
    pairs = [[ranked[n], ranked[-1 - n]] for n in range(half)]
    if len(ranked) % 2:
        if pairs and not waiting and len(everyone) % 2:
            pairs[-1].append(ranked[half])
        else:
            waiting.append(ranked[half])
    return pairs, waiting, scores


@router.get("/cohorts/{cohort_id}/pairs/by-score", response_model=ScorePairs)
def suggest_pairs(cohort_id: uuid.UUID, _: Staff, session: DB):
    if session.get(Cohort, cohort_id) is None:
        raise _missing("ห้องเรียน")
    pairs, waiting, scores = _by_score(session, cohort_id)

    def person(e: Enrollment) -> ScoredPerson:
        return ScoredPerson(enrollment_id=e.id, full_name=e.student.full_name, student_number=e.student.student_number,
                            score=scores.get(e.id))
    return ScorePairs(pairs=[[person(e) for e in pair] for pair in pairs], waiting=[person(e) for e in waiting])


@router.post("/cohorts/{cohort_id}/pairs/by-score", status_code=NO_CONTENT)
def make_pairs_by_score(cohort_id: uuid.UUID, _: Staff, session: DB):
    """Make the suggested pairs. Pairs already made stay."""
    _lock_cohort(session, cohort_id)
    pairs, _waiting, _scores = _by_score(session, cohort_id)
    if not pairs:
        raise _conflict("ยังไม่มีคะแนนกลางภาคพอให้จับคู่")
    for pair in pairs:
        _pair(session, cohort_id, [e.id for e in pair])
        session.flush()
    session.commit()


@router.delete("/cohorts/{cohort_id}/pairs/{number}", status_code=NO_CONTENT)
def undo_pair(cohort_id: uuid.UUID, number: int, _: Staff, session: DB):
    _lock_cohort(session, cohort_id)
    members = _team(session, cohort_id, number)
    for e in members:
        e.final_team = None
    # they teach separately now, so each needs a place of their own in the order
    session.execute(update(ExamSeat).where(ExamSeat.kind == ExamKind.final, ExamSeat.enrollment_id.in_([e.id for e in members]))
                    .values(position=None))
    session.commit()


# --- the student's side -----------------------------------------------------------------------


def _pair_person(e: Enrollment) -> PairPerson:
    return PairPerson(enrollment_id=e.id, full_name=e.student.full_name, student_number=e.student.student_number)


def _queues(orders: dict[tuple[uuid.UUID, uuid.UUID], int], room_id: uuid.UUID, people: list[Enrollment]) -> list[QueuePlace]:
    """Who teaches in which place of the exam group, for the students waiting in it."""
    names: dict[int, list[str]] = {}
    for e in people:
        if (order := orders.get((room_id, e.id))) is not None:
            names.setdefault(order, []).append(e.student.full_name)
    return [QueuePlace(order=order, names=names[order]) for order in sorted(names)]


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
    exam_day = any((r.starts_at and r.starts_at.astimezone(THAI_TIME).date() <= today)
                   or (r.started_at and seat and r.id == seat.room_id) for r in rooms)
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
        room_ids = [r.id for r in rooms]
        orders, now = _orders(session, room_ids), _now(session, room_ids)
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
            pair_mode="student" if course.pair_mode == "student" else "instructor",  # not told that scores were used
            team=me.final_team,
            partners=[_pair_person(e) for e in classmates if me.final_team is not None and e.final_team == me.final_team],
            asked=next((_pair_person(e) for e in classmates if e.id == asked), None),
            incoming=[_pair_person(e) for e in classmates if e.id in incoming],
            candidates=[_pair_person(e) for e in classmates if e.final_team is None] if choosing else [],
            rooms=[MyExamRoom(kind=r.kind.value, number=r.number, place=r.place, starts_at=r.starts_at,
                              ended_at=r.ended_at, status=_status(r),
                              order=orders.get((r.id, me.id)), now_order=now.get(r.id),
                              queue=_queues(orders, r.id, [me, *classmates])) for r in rooms],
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
