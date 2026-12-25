"""One-click sign-in to the two test accounts, for trying the system out.

Off unless DEMO_LOGIN=true: anyone who opens the login page could otherwise enter as these
accounts. The accounts themselves come from scripts/seed_dev.py. Admin is never offered here.
"""

from datetime import timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_session
from ..models import User, UserRole
from ..schemas import UserOut
from .auth import HandoffOut, _dev_only, _new_session, _set_cookie

router = APIRouter(prefix="/auth/demo", tags=["auth"])

DEMO_ACCOUNTS = {
    "student": ("student@email.kmutnb.ac.th", UserRole.student),
    "instructor": ("instructor@email.kmutnb.ac.th", UserRole.instructor),
}


class DemoLoginIn(BaseModel):
    role: Literal["student", "instructor"]


@router.get("/status")
def demo_status() -> dict:
    return {"enabled": settings.demo_login}


def _demo_user(session: Session, account: str) -> User:
    if not settings.demo_login:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not Found")
    email, role = DEMO_ACCOUNTS[account]
    user = session.scalar(select(User).where(User.email == email, User.role == role, User.is_active))
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบบัญชีทดลอง กรุณารัน scripts/seed_dev.py")
    return user


@router.post("/login", response_model=UserOut)
def demo_login(body: DemoLoginIn, response: Response, session: Annotated[Session, Depends(get_session)]) -> User:
    user = _demo_user(session, body.role)
    _set_cookie(response, _new_session(session, user.id, timedelta(hours=settings.session_hours)))
    return user


@router.post("/handoff", response_model=HandoffOut, dependencies=[Depends(_dev_only)])
def demo_handoff(body: DemoLoginIn, session: Annotated[Session, Depends(get_session)]) -> HandoffOut:
    """Like /auth/dev-handoff: the login goes to the role's own address, so both accounts stay open at once."""
    user = _demo_user(session, body.role)
    return HandoffOut(user=UserOut.model_validate(user), token=_new_session(session, user.id, timedelta(minutes=1)))
