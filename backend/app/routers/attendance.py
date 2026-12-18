"""Weekly attendance for a room: the instructor marks each student present, late, absent or on leave.

Several instructors (one per practice group) may mark the same room at once; the page polls the sheet,
so each sees the others' marks within seconds.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..auth import require_role
from ..db import get_session
from ..models import Attendance, Cohort, Enrollment, User, UserRole
from ..schemas import AttendanceMark, AttendanceRow, AttendanceSheet, UserOut

router = APIRouter(tags=["attendance"])
Staff = Annotated[User, Depends(require_role(UserRole.admin, UserRole.instructor))]
DB = Annotated[Session, Depends(get_session)]


def _cohort(session: Session, cohort_id: uuid.UUID) -> Cohort:
    cohort = session.get(Cohort, cohort_id)
    if cohort is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบห้อง")
    return cohort


@router.get("/cohorts/{cohort_id}/attendance", response_model=AttendanceSheet)
def attendance_sheet(cohort_id: uuid.UUID, _: Staff, session: DB, week: Annotated[int, Query(ge=1, le=20)]):
    _cohort(session, cohort_id)
    enrollments = session.scalars(
        select(Enrollment).where(Enrollment.cohort_id == cohort_id)
        .options(selectinload(Enrollment.student), selectinload(Enrollment.group))
        .order_by(Enrollment.seq)
    ).all()
    ids = [e.id for e in enrollments]
    marks = {a.enrollment_id: a for a in session.scalars(
        select(Attendance).where(Attendance.enrollment_id.in_(ids), Attendance.week == week))} if ids else {}
    totals: dict[uuid.UUID, dict[str, int]] = {}
    if ids:
        for enrollment_id, mark, count in session.execute(
            select(Attendance.enrollment_id, Attendance.status, func.count())
            .where(Attendance.enrollment_id.in_(ids)).group_by(Attendance.enrollment_id, Attendance.status)
        ):
            totals.setdefault(enrollment_id, {})[mark] = count
    return AttendanceSheet(cohort_id=cohort_id, week=week, rows=[
        AttendanceRow(
            seq=e.seq, group_number=e.group.number if e.group else None,
            student=UserOut.model_validate(e.student),
            status=marks[e.id].status if e.id in marks else None,
            marked_at=marks[e.id].marked_at if e.id in marks else None,
            totals=totals.get(e.id, {}),
        ) for e in enrollments
    ])


@router.put("/cohorts/{cohort_id}/attendance", status_code=status.HTTP_204_NO_CONTENT)
def mark_attendance(cohort_id: uuid.UUID, body: list[AttendanceMark], user: Staff, session: DB):
    """Set (or clear, with status null) the marks of one or more students; the last write wins."""
    _cohort(session, cohort_id)
    by_student = {e.student_id: e for e in session.scalars(select(Enrollment).where(Enrollment.cohort_id == cohort_id))}
    for mark in body:
        enrollment = by_student.get(mark.student_id)
        if enrollment is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "นักศึกษาคนนี้ไม่ได้อยู่ในห้องนี้")
        row = session.scalar(select(Attendance).where(Attendance.enrollment_id == enrollment.id, Attendance.week == mark.week))
        if mark.status is None:
            if row is not None:
                session.delete(row)
        elif row is None:
            session.add(Attendance(enrollment_id=enrollment.id, week=mark.week, status=mark.status, marked_by=user.id))
        else:
            row.status, row.marked_by = mark.status, user.id
    session.commit()
