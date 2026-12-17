"""Who is calling the API.

Normal path: the `ced_session` cookie set by POST /auth/login (KMUTNB SSO later fills the
same session). In auth_mode "dev" the X-Dev-User header (an e-mail) is also accepted, for
tests and API tools.
"""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import Cookie, Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .db import get_session
from .models import AuthSession, User, UserRole
from .security import hash_token

SESSION_COOKIE = "ced_session"


def signed_in_user(
    session: Annotated[Session, Depends(get_session)],
    ced_session: Annotated[str | None, Cookie()] = None,
    x_dev_user: Annotated[str | None, Header()] = None,
) -> User:
    if ced_session:
        row = session.scalar(select(AuthSession).where(AuthSession.token_hash == hash_token(ced_session)))
        if row and row.expires_at > datetime.now(UTC) and row.user.is_active:
            return row.user
    if settings.auth_mode == "dev" and x_dev_user:
        user = session.scalar(select(User).where(User.email == x_dev_user.strip().lower(), User.is_active))
        if user is not None:
            return user
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "กรุณาเข้าสู่ระบบ")


def current_user(user: Annotated[User, Depends(signed_in_user)]) -> User:
    """A signed-in user who may use the system: a first login (or a reset) must set its own password
    first, since the starting password (a student number for imported students) is easy to know.
    Only /auth/me and /auth/change-password take signed_in_user instead."""
    if user.must_change_password:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "กรุณาตั้งรหัสผ่านใหม่ก่อนใช้งาน")
    return user


def require_role(*roles: UserRole):
    def check(user: Annotated[User, Depends(current_user)]) -> User:
        if user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "ไม่มีสิทธิ์ใช้งานส่วนนี้")
        return user

    return check
