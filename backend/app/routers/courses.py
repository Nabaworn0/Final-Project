import secrets
import uuid
from dataclasses import replace
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from ..auth import current_user, require_role
from ..config import settings
from ..db import get_session
from ..models import Cohort, Course, Enrollment, Evaluation, StudentGroup, User, UserRole, WeeklyFeedback
from ..schemas import (
    CohortIn, CohortOut, CourseDetail, CourseIn, CoursePatch, CourseSummary, EnrollmentOut, EnrollmentPatch, GroupIn, GroupOut, GroupPatch,
    ImportCohortReport, ImportReport, UserOut,
)
from ..security import hash_password
from ..services.roster_import import RosterError, parse_roster

router = APIRouter(tags=["courses"])
Staff = Annotated[User, Depends(require_role(UserRole.admin, UserRole.instructor))]
DB = Annotated[Session, Depends(get_session)]


def student_email(number: str) -> str:
    return f"s{number}@email.kmutnb.ac.th"


def _student_counts(session: Session) -> dict[uuid.UUID, int]:
    rows = session.execute(
        select(Cohort.course_id, func.count(Enrollment.id)).join(Enrollment).group_by(Cohort.course_id)
    )
    return dict(rows.all())


def _room_counts(session: Session) -> dict[uuid.UUID, int]:
    return dict(session.execute(select(Cohort.course_id, func.count(Cohort.id)).group_by(Cohort.course_id)).all())


def _summary(course: Course, counts: dict, rooms: dict | None = None) -> CourseSummary:
    out = CourseSummary.model_validate(course)
    out.student_count = counts.get(course.id, 0)
    out.cohort_count = (rooms or {}).get(course.id, 0)
    return out


@router.post("/courses", response_model=CourseSummary, status_code=status.HTTP_201_CREATED)
def create_course(body: CourseIn, creator: Staff, session: DB):
    course = Course(**body.model_dump(), created_by=creator.id)
    session.add(course)
    try:
        session.commit()
    except IntegrityError:
        raise HTTPException(status.HTTP_409_CONFLICT, "มีรายวิชานี้ในภาคการศึกษานี้แล้ว") from None
    return _summary(course, {})


@router.get("/courses", response_model=list[CourseSummary])
def list_courses(user: Annotated[User, Depends(current_user)], session: DB):
    query = select(Course).order_by(Course.academic_year.desc(), Course.semester.desc(), Course.code)
    if user.role == UserRole.student:
        query = query.where(
            Course.id.in_(select(Cohort.course_id).join(Enrollment).where(Enrollment.student_id == user.id))
        )
    counts, rooms = _student_counts(session), _room_counts(session)
    return [_summary(c, counts, rooms) for c in session.scalars(query)]


@router.patch("/courses/{course_id}", response_model=CourseSummary)
def update_course(course_id: uuid.UUID, body: CoursePatch, _: Staff, session: DB):
    course = session.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบรายวิชา")
    for key, value in body.model_dump(exclude_unset=True, exclude_none=True).items():
        value = value.strip() if isinstance(value, str) else value
        if value == "":
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "กรอกรหัสและชื่อวิชา")
        setattr(course, key, value)
    try:
        session.commit()
    except IntegrityError:
        raise HTTPException(status.HTTP_409_CONFLICT, "มีรายวิชานี้ในภาคการศึกษานี้แล้ว") from None
    return _summary(course, _student_counts(session), _room_counts(session))


@router.delete("/courses/{course_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_course(course_id: uuid.UUID, _: Staff, session: DB):
    """Remove a course with no students, with its empty rooms; one with students keeps their results."""
    course = session.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบรายวิชา")
    students = _student_counts(session).get(course.id, 0)
    if students:
        raise HTTPException(status.HTTP_409_CONFLICT,
                            f"รายวิชา {course.code} มีนักศึกษา {students} คน ลบได้เฉพาะรายวิชาที่ยังไม่มีนักศึกษา")
    session.delete(course)
    session.commit()


def _load_course(session: Session, course_id: uuid.UUID) -> Course:
    course = session.scalar(
        select(Course).where(Course.id == course_id).options(
            selectinload(Course.cohorts).selectinload(Cohort.groups).selectinload(StudentGroup.instructor),
            selectinload(Course.cohorts).selectinload(Cohort.enrollments).selectinload(Enrollment.student),
            selectinload(Course.cohorts).selectinload(Cohort.enrollments).selectinload(Enrollment.group),
        )
    )
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบรายวิชา")
    return course


@router.get("/courses/{course_id}", response_model=CourseDetail)
def get_course(course_id: uuid.UUID, _: Staff, session: DB):
    course = _load_course(session, course_id)
    cohorts = []
    total = 0
    for cohort in course.cohorts:
        per_group: dict[uuid.UUID, int] = {}
        for e in cohort.enrollments:
            if e.group_id:
                per_group[e.group_id] = per_group.get(e.group_id, 0) + 1
        total += len(cohort.enrollments)
        cohorts.append(CohortOut(
            id=cohort.id, name=cohort.name,
            groups=[
                GroupOut(
                    id=g.id, number=g.number, room=g.room, schedule=g.schedule,
                    instructor=UserOut.model_validate(g.instructor) if g.instructor else None,
                    student_count=per_group.get(g.id, 0),
                ) for g in cohort.groups
            ],
            students=[
                EnrollmentOut(
                    seq=e.seq, group_number=e.group.number if e.group else None,
                    student=UserOut.model_validate(e.student),
                ) for e in cohort.enrollments
            ],
        ))
    return CourseDetail(
        **CourseSummary.model_validate(course).model_dump(exclude={"student_count", "cohort_count"}),
        student_count=total, cohort_count=len(cohorts), cohorts=cohorts,
    )


@router.post("/courses/{course_id}/import", response_model=ImportReport)
async def import_roster(course_id: uuid.UUID, file: UploadFile, _: Staff, session: DB, dry_run: bool = False,
                        cohort: uuid.UUID | None = None):
    """Fill rooms from the department's roster file. With `cohort`, fill only that room: from the sheet
    named like it, or from the file's only roster sheet."""
    course = session.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบรายวิชา")
    data = await file.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "ไฟล์ใหญ่เกินกำหนด")
    try:
        parsed = parse_roster(data)
    except RosterError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from None
    if cohort is not None:
        room = session.get(Cohort, cohort)
        if room is None or room.course_id != course.id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบห้องในรายวิชานี้")
        same = [c for c in parsed if c.name.lower() == room.name.lower()]
        if not same and len(parsed) == 1:
            same = [replace(parsed[0], name=room.name)]
        if not same:
            sheets = ", ".join(c.name for c in parsed)
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                                f"ไม่พบแผ่นงานชื่อ “{room.name}” ในไฟล์ (มี: {sheets})")
        parsed = same

    numbers = {s.student_number for c in parsed for s in c.students}
    existing = {u.student_number: u for u in session.scalars(select(User).where(User.student_number.in_(numbers)))}
    warnings: list[str] = []
    reports = []
    for c in parsed:
        grouped = {n for g in c.groups for n in g.student_numbers}
        reports.append(ImportCohortReport(
            name=c.name, students=len(c.students), groups=len(c.groups),
            ungrouped=sum(1 for s in c.students if s.student_number not in grouped),
        ))
        if c.semester and (c.semester, c.academic_year) != (course.semester, course.academic_year):
            warnings.append(f"ไฟล์เป็นภาคการศึกษา {c.semester}/{c.academic_year} "
                            f"แต่รายวิชานี้คือ {course.semester}/{course.academic_year} ตรวจว่าเลือกไฟล์ถูกเทอม")
        if c.course_code and c.course_code != course.code.replace("-", "").strip():
            warnings.append(f"ไฟล์เป็นรหัสวิชา {c.course_code} แต่รายวิชานี้ใช้รหัส {course.code}")
        if not c.groups:
            warnings.append(f"{c.name}: ไฟล์ไม่มีการแบ่งกลุ่ม นักศึกษาจะยังไม่มีกลุ่ม จัดได้ในเมนู “จัดกลุ่ม”")
    for number, user in existing.items():
        if user.role != UserRole.student:
            warnings.append(f"รหัส {number} เป็นบัญชีที่ไม่ใช่นักศึกษา จะข้ามไป")
    report = ImportReport(
        dry_run=dry_run, cohorts=reports, new_accounts=len(numbers - existing.keys()),
        existing_accounts=len(existing), warnings=warnings,
    )
    if dry_run:
        return report

    for c in parsed:
        cohort = session.scalar(select(Cohort).where(Cohort.course_id == course.id, func.lower(Cohort.name) == c.name.lower()))
        if cohort is None:
            cohort = Cohort(course_id=course.id, name=c.name)
            session.add(cohort)
            session.flush()
        groups: dict[int, StudentGroup] = {g.number: g for g in session.scalars(
            select(StudentGroup).where(StudentGroup.cohort_id == cohort.id))}
        group_of: dict[str, StudentGroup] = {}
        for g in c.groups:
            group = groups.get(g.number)
            if group is None:
                group = groups[g.number] = StudentGroup(cohort_id=cohort.id, number=g.number)
                session.add(group)
            if g.room:
                group.room = g.room
            for n in g.student_numbers:
                group_of[n] = group
        session.flush()
        enrolled = {e.student_id: e for e in session.scalars(select(Enrollment).where(Enrollment.cohort_id == cohort.id))}
        for s in c.students:
            user = existing.get(s.student_number)
            if user is None:
                user = User(
                    email=student_email(s.student_number), full_name=s.full_name or s.student_number,
                    role=UserRole.student, student_number=s.student_number,
                    password_hash=hash_password(s.student_number), must_change_password=True,
                )
                session.add(user)
                session.flush()
                existing[s.student_number] = user
            elif user.role != UserRole.student:
                continue
            group = group_of.get(s.student_number)
            enrollment = enrolled.get(user.id)
            if enrollment is None:
                session.add(Enrollment(cohort_id=cohort.id, student_id=user.id, seq=s.seq,
                                       group_id=group.id if group else None))
            else:
                enrollment.seq = s.seq
                if group:
                    enrollment.group_id = group.id
    session.commit()
    return report


@router.post("/courses/{course_id}/cohorts", response_model=CohortOut, status_code=status.HTTP_201_CREATED)
def add_cohort(course_id: uuid.UUID, body: CohortIn, _: Staff, session: DB):
    """Add an empty classroom; importing a roster file with a sheet of the same name fills it."""
    if session.get(Course, course_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบรายวิชา")
    name = body.name.strip()
    if not name:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "กรอกชื่อห้อง")
    if session.scalar(select(Cohort.id).where(Cohort.course_id == course_id, func.lower(Cohort.name) == name.lower())):
        raise HTTPException(status.HTTP_409_CONFLICT, f"มีห้อง {name} ในรายวิชานี้แล้ว")
    cohort = Cohort(course_id=course_id, name=name)
    session.add(cohort)
    session.commit()
    return CohortOut(id=cohort.id, name=cohort.name, groups=[], students=[])


@router.patch("/cohorts/{cohort_id}", response_model=CohortOut)
def rename_cohort(cohort_id: uuid.UUID, body: CohortIn, _: Staff, session: DB):
    cohort = session.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบห้อง")
    name = body.name.strip()
    if not name:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "กรอกชื่อห้อง")
    if session.scalar(select(Cohort.id).where(Cohort.course_id == cohort.course_id, Cohort.id != cohort.id,
                                              func.lower(Cohort.name) == name.lower())):
        raise HTTPException(status.HTTP_409_CONFLICT, f"มีห้อง {name} ในรายวิชานี้แล้ว")
    cohort.name = name
    session.commit()
    return next(c for c in get_course(cohort.course_id, _, session).cohorts if c.id == cohort.id)


@router.delete("/cohorts/{cohort_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_cohort(cohort_id: uuid.UUID, _: Staff, session: DB):
    """Remove a room that has no students (e.g. one added by mistake). A room with students keeps their
    evaluations and feedback, so it cannot be removed here."""
    cohort = session.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบห้อง")
    if session.scalar(select(func.count(Enrollment.id)).where(Enrollment.cohort_id == cohort.id)):
        raise HTTPException(status.HTTP_409_CONFLICT,
                            f"ห้อง {cohort.name} มีนักศึกษาอยู่ ลบได้เฉพาะห้องที่ยังไม่มีนักศึกษา")
    session.delete(cohort)
    session.commit()


@router.patch("/groups/{group_id}", response_model=GroupOut)
def update_group(group_id: uuid.UUID, body: GroupPatch, _: Staff, session: DB):
    group = session.get(StudentGroup, group_id)
    if group is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบกลุ่ม")
    fields = body.model_dump(exclude_unset=True)
    if "instructor_id" in fields and fields["instructor_id"] is not None:
        instructor = session.get(User, fields["instructor_id"])
        if instructor is None or instructor.role not in (UserRole.instructor, UserRole.admin):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "ผู้ใช้นี้ไม่ใช่อาจารย์")
    for key, value in fields.items():
        setattr(group, key, value.strip() if isinstance(value, str) else value)
    session.commit()
    return _group_out(session, group)


def _group_out(session: Session, group: StudentGroup) -> GroupOut:
    count = session.scalar(select(func.count(Enrollment.id)).where(Enrollment.group_id == group.id))
    return GroupOut(
        id=group.id, number=group.number, room=group.room, schedule=group.schedule,
        instructor=UserOut.model_validate(group.instructor) if group.instructor else None,
        student_count=count,
    )


@router.post("/cohorts/{cohort_id}/groups", response_model=GroupOut, status_code=status.HTTP_201_CREATED)
def add_group(cohort_id: uuid.UUID, body: GroupIn, _: Staff, session: DB):
    """Add the next group to a cohort (the roster file may have fewer groups than the term uses)."""
    if session.get(Cohort, cohort_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบชั้นเรียน")
    last = session.scalar(select(func.max(StudentGroup.number)).where(StudentGroup.cohort_id == cohort_id)) or 0
    group = StudentGroup(cohort_id=cohort_id, number=last + 1, room=body.room, schedule=body.schedule)
    session.add(group)
    session.commit()
    return _group_out(session, group)


@router.delete("/groups/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_group(group_id: uuid.UUID, _: Staff, session: DB):
    group = session.get(StudentGroup, group_id)
    if group is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบกลุ่ม")
    if session.scalar(select(func.count(Enrollment.id)).where(Enrollment.group_id == group.id)):
        raise HTTPException(status.HTTP_409_CONFLICT, "ย้ายนักศึกษาออกจากกลุ่มก่อนลบ")
    session.delete(group)
    session.commit()


@router.patch("/cohorts/{cohort_id}/students/{student_id}", status_code=status.HTTP_204_NO_CONTENT)
def move_student(cohort_id: uuid.UUID, student_id: uuid.UUID, body: EnrollmentPatch, _: Staff, session: DB):
    enrollment = session.scalar(select(Enrollment).where(
        Enrollment.cohort_id == cohort_id, Enrollment.student_id == student_id))
    if enrollment is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบนักศึกษาในชั้นเรียนนี้")
    if body.group_id is not None:
        group = session.get(StudentGroup, body.group_id)
        if group is None or group.cohort_id != cohort_id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "กลุ่มนี้ไม่ได้อยู่ในชั้นเรียนเดียวกัน")
    enrollment.group_id = body.group_id
    session.commit()


@router.post("/cohorts/{cohort_id}/random-groups", status_code=status.HTTP_204_NO_CONTENT)
def random_groups(cohort_id: uuid.UUID, _: Staff, session: DB):
    """Put every student who has no group into one at random, all at once, filling the smallest groups first.
    Students already in a group stay where they are."""
    if session.get(Cohort, cohort_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบชั้นเรียน")
    groups = list(session.scalars(select(StudentGroup.id).where(StudentGroup.cohort_id == cohort_id)))
    if not groups:
        raise HTTPException(status.HTTP_409_CONFLICT, "ห้องนี้ยังไม่มีกลุ่ม เพิ่มกลุ่มก่อนสุ่ม")
    enrollments = list(session.scalars(select(Enrollment).where(Enrollment.cohort_id == cohort_id).with_for_update()))
    sizes = {g: sum(e.group_id == g for e in enrollments) for g in groups}
    waiting = [e for e in enrollments if e.group_id is None]
    rng = secrets.SystemRandom()
    rng.shuffle(waiting)
    for enrollment in waiting:
        smallest = min(sizes.values())
        group_id = rng.choice([g for g, n in sizes.items() if n == smallest])
        enrollment.group_id = group_id
        sizes[group_id] += 1
    session.commit()


@router.delete("/cohorts/{cohort_id}/students/{student_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_student(cohort_id: uuid.UUID, student_id: uuid.UUID, _: Staff, session: DB):
    """Take a student out of a room (a wrong import). Their account, plans and recordings stay; their
    attendance in this room goes. Not possible once they have scores or feedback here."""
    enrollment = session.scalar(select(Enrollment).where(
        Enrollment.cohort_id == cohort_id, Enrollment.student_id == student_id).with_for_update())
    if enrollment is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบนักศึกษาในห้องนี้")
    for model, what in ((Evaluation, "ผลประเมินสอบ"), (WeeklyFeedback, "Feedback รายสัปดาห์")):
        if session.scalar(select(model.id).where(model.enrollment_id == enrollment.id).limit(1)):
            raise HTTPException(status.HTTP_409_CONFLICT, f"นักศึกษาคนนี้มี{what}ในห้องนี้แล้ว จึงนำออกไม่ได้")
    session.delete(enrollment)
    session.commit()
