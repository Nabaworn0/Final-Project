import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..auth import require_role
from ..db import get_session
from ..models import AuthSession, User, UserRole
from ..schemas import UserOut
from ..security import hash_password

router = APIRouter(prefix="/users", tags=["users"])


class InstructorIn(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=1, max_length=200)
    # given to the instructor once; they must change it at first login
    initial_password: str = Field(min_length=8, max_length=200)


@router.post("/instructors", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_instructor(
    body: InstructorIn,
    # instructors may add a colleague too, from the grouping page
    _: Annotated[User, Depends(require_role(UserRole.admin, UserRole.instructor))],
    session: Annotated[Session, Depends(get_session)],
) -> User:
    email = body.email.lower()
    if session.scalar(select(User).where(func.lower(User.email) == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "มีบัญชีอีเมลนี้อยู่แล้ว")
    user = User(
        email=email, full_name=body.full_name.strip(), role=UserRole.instructor,
        password_hash=hash_password(body.initial_password), must_change_password=True,
    )
    session.add(user)
    session.commit()
    return user


@router.get("", response_model=list[UserOut])
def list_users(
    _: Annotated[User, Depends(require_role(UserRole.admin, UserRole.instructor))],
    session: Annotated[Session, Depends(get_session)],
    role: UserRole | None = None,
) -> list[User]:
    # staff still asking for access through SSO are listed by /users/access-requests, not here
    query = select(User).where(User.access_request.is_(None)).order_by(User.role, User.full_name)
    if role is not None:
        query = query.where(User.role == role)
    return list(session.scalars(query))


class PasswordResetIn(BaseModel):
    # students: leave empty to go back to the student number
    new_password: str | None = Field(None, min_length=8, max_length=200)


class UserPatch(BaseModel):
    is_active: bool | None = None
    full_name: str | None = Field(None, min_length=1, max_length=200)
    email: EmailStr | None = None


def _target(session: Session, user_id: uuid.UUID, admin: User) -> User:
    user = session.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบผู้ใช้")
    if user.id == admin.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "แก้บัญชีของตัวเองจากหน้านี้ไม่ได้")
    return user


@router.post("/{user_id}/reset-password", status_code=status.HTTP_204_NO_CONTENT)
def reset_password(
    user_id: uuid.UUID,
    body: PasswordResetIn,
    admin: Annotated[User, Depends(require_role(UserRole.admin))],
    session: Annotated[Session, Depends(get_session)],
) -> None:
    user = _target(session, user_id, admin)
    password = body.new_password or (user.student_number if user.role == UserRole.student else None)
    if not password:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "ต้องกำหนดรหัสผ่านชั่วคราว")
    user.password_hash = hash_password(password)
    user.must_change_password = True
    session.execute(delete(AuthSession).where(AuthSession.user_id == user.id))
    session.commit()


@router.patch("/{user_id}", response_model=UserOut)
def update_user(
    user_id: uuid.UUID,
    body: UserPatch,
    admin: Annotated[User, Depends(require_role(UserRole.admin, UserRole.instructor))],
    session: Annotated[Session, Depends(get_session)],
) -> User:
    user = _target(session, user_id, admin)
    # an instructor manages only other instructors' accounts (name, email, active); admins manage all
    if admin.role == UserRole.instructor and user.role != UserRole.instructor:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "แก้ได้เฉพาะบัญชีอาจารย์")
    if body.email is not None:
        email = body.email.lower()
        if session.scalar(select(User.id).where(func.lower(User.email) == email, User.id != user.id)):
            raise HTTPException(status.HTTP_409_CONFLICT, "มีบัญชีอีเมลนี้อยู่แล้ว")
        body.email = email
    for key, value in body.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(user, key, value.strip() if isinstance(value, str) else value)
    if body.is_active is False:
        session.execute(delete(AuthSession).where(AuthSession.user_id == user.id))
    session.commit()
    return user


# Instructor access asked for through KMUTNB SSO (routers/sso.py)
@router.get("/access-requests", response_model=list[UserOut])
def access_requests(
    _: Annotated[User, Depends(require_role(UserRole.admin))],
    session: Annotated[Session, Depends(get_session)],
) -> list[User]:
    return list(session.scalars(select(User).where(User.access_request == "pending").order_by(User.created_at)))


def _request(session: Session, user_id: uuid.UUID) -> User:
    user = session.get(User, user_id)
    if user is None or user.access_request != "pending":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบคำขอนี้ หรือมีการตัดสินแล้ว")
    return user


@router.post("/{user_id}/access-request/approve", response_model=UserOut)
def approve_access(
    user_id: uuid.UUID,
    _: Annotated[User, Depends(require_role(UserRole.admin))],
    session: Annotated[Session, Depends(get_session)],
) -> User:
    user = _request(session, user_id)
    user.access_request = None
    user.is_active = True
    session.commit()
    return user


@router.post("/{user_id}/access-request/reject", response_model=UserOut)
def reject_access(
    user_id: uuid.UUID,
    _: Annotated[User, Depends(require_role(UserRole.admin))],
    session: Annotated[Session, Depends(get_session)],
) -> User:
    user = _request(session, user_id)
    user.access_request = "rejected"
    session.commit()
    return user
