from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import require_role
from ..db import get_session
from ..models import User, UserRole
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
    _: Annotated[User, Depends(require_role(UserRole.admin))],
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
    query = select(User).order_by(User.role, User.full_name)
    if role is not None:
        query = query.where(User.role == role)
    return list(session.scalars(query))
