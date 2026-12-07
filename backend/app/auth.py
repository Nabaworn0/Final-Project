"""Who is calling the API.

Milestone 25% has no login yet: in auth_mode "dev" the caller names themself with the
X-Dev-User header (an e-mail of a seeded user). Milestone 50% replaces this with
local login + sessions, then KMUTNB SSO, behind the same `current_user` dependency.
"""

from typing import Annotated

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .db import get_session
from .models import User, UserRole


def current_user(
    session: Annotated[Session, Depends(get_session)],
    x_dev_user: Annotated[str | None, Header()] = None,
) -> User:
    if settings.auth_mode != "dev":
        raise HTTPException(status.HTTP_501_NOT_IMPLEMENTED, "ยังไม่ได้เปิดระบบเข้าสู่ระบบจริง")
    if not x_dev_user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "ต้องระบุผู้ใช้")
    user = session.scalar(select(User).where(User.email == x_dev_user.strip().lower(), User.is_active))
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "ไม่พบผู้ใช้")
    return user


def require_role(*roles: UserRole):
    def check(user: Annotated[User, Depends(current_user)]) -> User:
        if user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "ไม่มีสิทธิ์ใช้งานส่วนนี้")
        return user

    return check
