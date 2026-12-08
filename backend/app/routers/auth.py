from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..auth import SESSION_COOKIE, current_user
from ..config import settings
from ..db import get_session
from ..models import AuthSession, User
from ..schemas import UserOut
from ..security import hash_password, hash_token, new_token, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginIn(BaseModel):
    # an e-mail, or a student's 13-digit number
    username: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=200)


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=200)


def _find_user(session: Session, username: str) -> User | None:
    name = username.strip().lower()
    digits = "".join(ch for ch in name if ch.isdigit())
    query = select(User).where(User.is_active)
    if "@" in name:
        return session.scalar(query.where(func.lower(User.email) == name))
    if len(digits) == 13:
        return session.scalar(query.where(User.student_number == digits))
    return None


@router.post("/login", response_model=UserOut)
def login(body: LoginIn, response: Response, session: Annotated[Session, Depends(get_session)]) -> User:
    user = _find_user(session, body.username)
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "อีเมล/รหัสนักศึกษา หรือรหัสผ่านไม่ถูกต้อง")
    token = new_token()
    expires = datetime.now(UTC) + timedelta(hours=settings.session_hours)
    session.execute(delete(AuthSession).where(AuthSession.expires_at < datetime.now(UTC)))
    session.add(AuthSession(user_id=user.id, token_hash=hash_token(token), expires_at=expires))
    session.commit()
    response.set_cookie(
        SESSION_COOKIE, token, max_age=settings.session_hours * 3600,
        httponly=True, samesite="lax", secure=settings.cookie_secure, path="/",
    )
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    response: Response,
    session: Annotated[Session, Depends(get_session)],
    ced_session: Annotated[str | None, Cookie()] = None,
) -> None:
    if ced_session:
        session.execute(delete(AuthSession).where(AuthSession.token_hash == hash_token(ced_session)))
        session.commit()
    response.delete_cookie(SESSION_COOKIE, path="/")


@router.get("/me", response_model=UserOut)
def me(user: Annotated[User, Depends(current_user)]) -> User:
    return user


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    body: ChangePasswordIn,
    user: Annotated[User, Depends(current_user)],
    session: Annotated[Session, Depends(get_session)],
) -> None:
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "รหัสผ่านปัจจุบันไม่ถูกต้อง")
    if body.new_password == body.current_password or body.new_password == user.student_number:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสเดิมหรือรหัสนักศึกษา")
    db_user = session.get(User, user.id)
    db_user.password_hash = hash_password(body.new_password)
    db_user.must_change_password = False
    session.commit()
