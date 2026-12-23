"""Sign in with KMUTNB SSO.

Students may sign in only if they are on a course roster (the roster import makes their accounts).
Staff with an account (added by an admin) sign in straight away. The first SSO sign-in links the
account: students by their 13-digit number, staff by e-mail; later sign-ins go by the SSO subject.

Staff without an account get an inactive instructor account and the /login/request-access page,
where they ask for instructor access; an admin approves or rejects it (routers/users.py). Being
"personnel" alone is not enough: every university employee is.
Errors go back to /login?sso_error=<code>, which the login page turns into a message.
"""

import logging
import secrets
from datetime import datetime, timedelta, UTC
from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, HTTPException, status
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import SESSION_COOKIE
from ..config import settings
from ..db import get_session
from ..models import AuthSession, User, UserRole
from ..security import hash_token
from ..services import sso
from .auth import _new_session, _set_cookie

log = logging.getLogger(__name__)
router = APIRouter(prefix="/auth/sso", tags=["auth"])

STATE_COOKIE = "ced_sso"
STATE_PATH = "/api/v1/auth/sso"
STATE_MINUTES = 10
# the request-access page reads who signed in from this cookie (an AuthSession row of the
# inactive account, so it can never act as a normal login)
REQUEST_COOKIE = "ced_access_request"
REQUEST_MINUTES = 30
# SSO account types that may ask for instructor access
STAFF_TYPES = {"personnel", "templecturer"}


def _home(user: User) -> str:
    if user.must_change_password:
        return "/change-password"
    if user.role == UserRole.admin:
        return "/admin"
    return "/student/dashboard" if user.role == UserRole.student else "/instructor/courses"


def _fail(code: str) -> RedirectResponse:
    response = RedirectResponse(f"/login?sso_error={code}", status.HTTP_302_FOUND)
    response.delete_cookie(STATE_COOKIE, path=STATE_PATH)
    return response


def _require_enabled() -> None:
    if not sso.enabled():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "ยังไม่ได้ตั้งค่า KMUTNB SSO")


@router.get("/status")
def sso_status() -> dict:
    """Whether the login page shows the KMUTNB SSO button."""
    return {"enabled": sso.enabled()}


@router.get("/login", dependencies=[Depends(_require_enabled)])
def sso_login(
    session: Annotated[Session, Depends(get_session)],
    ced_session: Annotated[str | None, Cookie()] = None,
) -> RedirectResponse:
    """The app's Login URL: someone already signed in goes straight in, anyone else to KMUTNB SSO."""
    if ced_session:
        row = session.scalar(select(AuthSession).where(AuthSession.token_hash == hash_token(ced_session)))
        if row and row.expires_at > datetime.now(UTC) and row.user.is_active:
            return RedirectResponse(_home(row.user), status.HTTP_302_FOUND)
    state, verifier = secrets.token_urlsafe(24), sso.new_verifier()
    response = RedirectResponse(sso.authorize_url(state, verifier), status.HTTP_302_FOUND)
    # state (CSRF check) and the PKCE verifier wait in a short cookie only the callback receives
    response.set_cookie(STATE_COOKIE, f"{state}.{verifier}", max_age=STATE_MINUTES * 60, httponly=True,
                        samesite="lax", secure=settings.cookie_secure, path=STATE_PATH)
    return response


def _linked_user(session: Session, who: sso.Identity) -> User | None:
    user = session.scalar(select(User).where(User.sso_subject == who.subject))
    if user is not None:
        return user
    if who.account_type in (None, "student") and who.student_number:
        return session.scalar(select(User).where(User.role == UserRole.student,
                                                 User.student_number == who.student_number))
    if who.account_type != "student" and who.email:
        return session.scalar(select(User).where(User.role != UserRole.student,
                                                 func.lower(User.email) == who.email))
    return None


def _new_request_account(session: Session, who: sso.Identity) -> User | None:
    """An inactive instructor account for staff with no account yet, waiting for its request."""
    if who.account_type not in STAFF_TYPES or not who.email:
        return None
    if session.scalar(select(User.id).where(func.lower(User.email) == who.email)):
        return None  # the e-mail belongs to another kind of account
    user = User(email=who.email, full_name=(who.name or who.subject).strip(), role=UserRole.instructor,
                sso_subject=who.subject, is_active=False, access_request="new")
    session.add(user)
    session.flush()
    log.warning("KMUTNB SSO: new staff account waiting for an access request: %s (%s)", who.subject, who.email)
    return user


@router.get("/callback", dependencies=[Depends(_require_enabled)])
def sso_callback(
    session: Annotated[Session, Depends(get_session)],
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    ced_sso: Annotated[str | None, Cookie()] = None,
) -> RedirectResponse:
    if error:  # e.g. the user pressed "deny" on the consent page
        return _fail("denied" if error == "access_denied" else "sso")
    expected_state, _, verifier = (ced_sso or "").partition(".")
    if not code or not state or not expected_state or not secrets.compare_digest(state, expected_state):
        return _fail("state")
    try:
        token = sso.exchange_code(code, verifier)
        info = sso.fetch_userinfo(token["access_token"])
        who = sso.identity(token, info)
    except (sso.SsoError, KeyError) as exc:
        log.warning("KMUTNB SSO sign-in failed: %s", exc)
        return _fail("sso")

    user = _linked_user(session, who) or _new_request_account(session, who)
    if user is not None and user.access_request is not None:
        session.commit()
        response = RedirectResponse("/login/request-access", status.HTTP_302_FOUND)
        response.delete_cookie(STATE_COOKIE, path=STATE_PATH)
        response.set_cookie(REQUEST_COOKIE, _new_session(session, user.id, timedelta(minutes=REQUEST_MINUTES)),
                            max_age=REQUEST_MINUTES * 60, httponly=True, samesite="lax",
                            secure=settings.cookie_secure, path=STATE_PATH)
        return response
    if user is None or not user.is_active:
        # warning, not info: uvicorn shows only warnings from app loggers, and an admin needs
        # these to add the missing account (staff are matched by this e-mail)
        log.warning("KMUTNB SSO: no active account for username=%s type=%s email=%s student_number=%s",
                    who.subject, who.account_type, who.email, who.student_number)
        return _fail("no_account")
    if user.sso_subject is None:
        user.sso_subject = who.subject
        if user.must_change_password:
            # the starting password (the student number) is easy to know: an SSO account drops it
            user.password_hash = None
            user.must_change_password = False
    session.commit()

    response = RedirectResponse(_home(user), status.HTTP_302_FOUND)
    response.delete_cookie(STATE_COOKIE, path=STATE_PATH)
    _set_cookie(response, _new_session(session, user.id, timedelta(hours=settings.session_hours)))
    return response


class AccessRequestOut(BaseModel):
    full_name: str
    email: str
    username: str | None
    status: str  # new / pending / rejected / approved


def _requester(session: Session, token: str | None) -> User:
    row = token and session.scalar(select(AuthSession).where(AuthSession.token_hash == hash_token(token)))
    if not row or row.expires_at <= datetime.now(UTC):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "หมดเวลา กรุณาเข้าสู่ระบบด้วย KMUTNB SSO อีกครั้ง")
    return row.user


def _request_out(user: User) -> AccessRequestOut:
    return AccessRequestOut(full_name=user.full_name, email=user.email, username=user.sso_subject,
                            status=user.access_request or ("approved" if user.is_active else "rejected"))


@router.get("/access-request", response_model=AccessRequestOut)
def access_request(
    session: Annotated[Session, Depends(get_session)],
    ced_access_request: Annotated[str | None, Cookie()] = None,
) -> AccessRequestOut:
    return _request_out(_requester(session, ced_access_request))


@router.post("/access-request", response_model=AccessRequestOut)
def send_access_request(
    session: Annotated[Session, Depends(get_session)],
    ced_access_request: Annotated[str | None, Cookie()] = None,
) -> AccessRequestOut:
    """Send (or, after a rejection, send again) the request for instructor access."""
    user = _requester(session, ced_access_request)
    if user.access_request in ("new", "rejected"):
        user.access_request = "pending"
        session.commit()
        log.warning("KMUTNB SSO: instructor access requested by %s (%s)", user.sso_subject, user.email)
    return _request_out(user)
