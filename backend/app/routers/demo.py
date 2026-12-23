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
from .auth import _new_session, _set_cookie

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


@router.post("/login", response_model=UserOut)
def demo_login(body: DemoLoginIn, response: Response, session: Annotated[Session, Depends(get_session)]) -> User:
    if not settings.demo_login:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not Found")
    email, role = DEMO_ACCOUNTS[body.role]
    user = session.scalar(select(User).where(User.email == email, User.role == role, User.is_active))
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ไม่พบบัญชีทดลอง กรุณารัน scripts/seed_dev.py")
    _set_cookie(response, _new_session(session, user.id, timedelta(hours=settings.session_hours)))
    return user
