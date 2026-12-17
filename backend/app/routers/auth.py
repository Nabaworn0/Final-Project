from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..auth import SESSION_COOKIE, signed_in_user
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


def _checked_user(session: Session, body: LoginIn) -> User:
    user = _find_user(session, body.username)
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "อีเมล/รหัสนักศึกษา หรือรหัสผ่านไม่ถูกต้อง")
    return user


def _new_session(session: Session, user_id, lifetime: timedelta) -> str:
    token = new_token()
    session.execute(delete(AuthSession).where(AuthSession.expires_at < datetime.now(UTC)))
    session.add(AuthSession(user_id=user_id, token_hash=hash_token(token), expires_at=datetime.now(UTC) + lifetime))
    session.commit()
    return token


def _set_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        SESSION_COOKIE, token, max_age=settings.session_hours * 3600,
        httponly=True, samesite="lax", secure=settings.cookie_secure, path="/",
    )


@router.post("/login", response_model=UserOut)
def login(body: LoginIn, response: Response, session: Annotated[Session, Depends(get_session)]) -> User:
    user = _checked_user(session, body)
    _set_cookie(response, _new_session(session, user.id, timedelta(hours=settings.session_hours)))
    return user


# Testing on one computer: a browser keeps one login per address, so each role gets its own
# address (localhost / 127.0.0.2 / 127.0.0.1). The login page checks the password here without
# touching this address's cookie, then hands a one-minute, one-use token to the role's address,
# which trades it for its own session. Dev mode only: a server (AUTH_MODE=local) answers 404.
class HandoffOut(BaseModel):
    user: UserOut
    token: str


class RedeemIn(BaseModel):
    token: str = Field(min_length=1, max_length=200)


def _dev_only() -> None:
    if settings.auth_mode != "dev":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not Found")


@router.post("/dev-handoff", response_model=HandoffOut, dependencies=[Depends(_dev_only)])
def dev_handoff(body: LoginIn, session: Annotated[Session, Depends(get_session)]) -> HandoffOut:
    user = _checked_user(session, body)
    token = _new_session(session, user.id, timedelta(minutes=1))
    return HandoffOut(user=UserOut.model_validate(user), token=token)


@router.post("/dev-handoff/redeem", response_model=UserOut, dependencies=[Depends(_dev_only)])
def dev_handoff_redeem(body: RedeemIn, response: Response, session: Annotated[Session, Depends(get_session)]) -> User:
    handoff = session.scalar(select(AuthSession).where(AuthSession.token_hash == hash_token(body.token)))
    if handoff is None or handoff.expires_at < datetime.now(UTC):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "ลิงก์เข้าสู่ระบบหมดอายุแล้ว กรุณาเข้าสู่ระบบอีกครั้ง")
    user = session.get(User, handoff.user_id)
    session.delete(handoff)  # one use
    session.commit()
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "บัญชีนี้ใช้งานไม่ได้")
    _set_cookie(response, _new_session(session, user.id, timedelta(hours=settings.session_hours)))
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
def me(user: Annotated[User, Depends(signed_in_user)]) -> User:
    return user


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    body: ChangePasswordIn,
    user: Annotated[User, Depends(signed_in_user)],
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
