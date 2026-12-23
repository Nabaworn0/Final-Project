"""KMUTNB SSO sign-in, with the SSO server replaced by fakes (no network)."""

from urllib.parse import parse_qs, urlparse

import pytest
from sqlalchemy import select

from app.config import settings
from app.db import SessionLocal
from app.models import User, UserRole
from app.security import hash_password
from app.services import sso

from .conftest import INSTRUCTOR

CALLBACK = "/api/v1/auth/sso/callback"


@pytest.fixture
def sso_on(monkeypatch):
    monkeypatch.setattr(settings, "sso_client_id", "test-client")
    monkeypatch.setattr(settings, "sso_client_secret", "test-secret")
    monkeypatch.setattr(settings, "sso_redirect_uri", "http://localhost:3000" + CALLBACK)
    monkeypatch.setattr(settings, "sso_scope", "openid profile email student_info")
    monkeypatch.setattr(settings, "sso_pkce", True)


def fake_sso(monkeypatch, info: dict, token_extra: dict | None = None):
    seen = {}

    def exchange(code, verifier):
        seen["code"], seen["verifier"] = code, verifier
        return {"access_token": "at", "token_type": "Bearer", **(token_extra or {})}

    def userinfo(access_token):
        assert access_token == "at"
        return info

    monkeypatch.setattr(sso, "exchange_code", exchange)
    monkeypatch.setattr(sso, "fetch_userinfo", userinfo)
    return seen


def start(client) -> str:
    """Go to the Login URL; return the state sent to the SSO server."""
    r = client.get("/api/v1/auth/sso/login", follow_redirects=False)
    assert r.status_code == 302
    return parse_qs(urlparse(r.headers["location"]).query)["state"][0]


@pytest.fixture
def imported_student():
    """A student from the roster import: starting password = the 13 digits, not linked yet."""
    with SessionLocal() as s:
        user = User(email="s6800000000099@email.kmutnb.ac.th", full_name="นักศึกษา SSO", role=UserRole.student,
                    student_number="6800000000099", password_hash=hash_password("6800000000099"),
                    must_change_password=True)
        s.add(user)
        s.commit()
        user_id = user.id
    yield user_id
    with SessionLocal() as s:
        s.delete(s.get(User, user_id))
        s.commit()


def test_off_until_configured(client, monkeypatch):
    monkeypatch.setattr(settings, "sso_client_id", "")
    assert client.get("/api/v1/auth/sso/status").json() == {"enabled": False}
    assert client.get("/api/v1/auth/sso/login", follow_redirects=False).status_code == 404


def test_login_redirects_to_kmutnb_sso(client, sso_on):
    assert client.get("/api/v1/auth/sso/status").json() == {"enabled": True}
    r = client.get("/api/v1/auth/sso/login", follow_redirects=False)
    url = urlparse(r.headers["location"])
    query = parse_qs(url.query)
    assert f"{url.scheme}://{url.netloc}{url.path}" == "https://sso.kmutnb.ac.th/auth/authorize"
    assert query["response_type"] == ["code"]
    assert query["client_id"] == ["test-client"]
    assert query["redirect_uri"] == ["http://localhost:3000" + CALLBACK]
    assert query["scope"] == ["openid profile email student_info"]
    assert query["code_challenge_method"] == ["S256"]
    state, verifier = r.cookies["ced_sso"].strip('"').split(".", 1)
    assert query["state"] == [state]
    assert query["code_challenge"] == [sso.challenge(verifier)]


def test_wrong_state_is_refused(client, sso_on, monkeypatch):
    fake_sso(monkeypatch, {"sub": "x"})
    start(client)
    r = client.get(CALLBACK, params={"code": "c", "state": "forged"}, follow_redirects=False)
    assert r.headers["location"] == "/login?sso_error=state"
    assert "ced_session" not in r.cookies


def test_denied_consent(client, sso_on):
    start(client)
    r = client.get(CALLBACK, params={"error": "access_denied"}, follow_redirects=False)
    assert r.headers["location"] == "/login?sso_error=denied"


def test_student_links_by_student_number(client, sso_on, monkeypatch, imported_student):
    # OIDC claims; REG gave no student_info, so the number comes from the username
    seen = fake_sso(monkeypatch, {"sub": "s6800000000099", "preferred_username": "s6800000000099",
                                  "kmutnb_account_type": "student", "kmutnb_student_info": None})
    state = start(client)
    r = client.get(CALLBACK, params={"code": "the-code", "state": state}, follow_redirects=False)
    assert r.headers["location"] == "/student/dashboard"
    assert seen["code"] == "the-code" and seen["verifier"]
    me = client.get("/api/v1/auth/me").json()
    assert me["student_number"] == "6800000000099" and me["sso"] is True
    with SessionLocal() as s:
        user = s.get(User, imported_student)
        assert user.sso_subject == "s6800000000099"
        # the guessable starting password no longer works
        assert user.password_hash is None and not user.must_change_password
    assert client.post("/api/v1/auth/login", json={"username": "6800000000099", "password": "6800000000099"}
                       ).status_code == 401


def test_student_info_stu_code_without_openid(client, sso_on, monkeypatch, imported_student):
    fake_sso(monkeypatch, {"profile": {"username": "someone", "account_type": "student"},
                           "student_info": {"stu_code": "6800000000099"}})
    r = client.get(CALLBACK, params={"code": "c", "state": start(client)}, follow_redirects=False)
    assert r.headers["location"] == "/student/dashboard"


def test_instructor_links_by_email(client, sso_on, monkeypatch):
    fake_sso(monkeypatch, {"sub": "teacher.t", "kmutnb_account_type": "personnel", "email": INSTRUCTOR.upper()})
    r = client.get(CALLBACK, params={"code": "c", "state": start(client)}, follow_redirects=False)
    assert r.headers["location"] == "/instructor/courses"
    with SessionLocal() as s:
        user = s.scalar(select(User).where(User.email == INSTRUCTOR))
        assert user.sso_subject == "teacher.t"
        assert user.password_hash  # a password the instructor chose stays
        user.sso_subject = None
        s.commit()


def test_unknown_person_gets_no_account(client, sso_on, monkeypatch):
    fake_sso(monkeypatch, {"sub": "s6899999999999", "kmutnb_account_type": "student"})
    r = client.get(CALLBACK, params={"code": "c", "state": start(client)}, follow_redirects=False)
    assert r.headers["location"] == "/login?sso_error=no_account"


def test_staff_cannot_take_a_student_account(client, sso_on, monkeypatch, imported_student):
    fake_sso(monkeypatch, {"sub": "staff", "kmutnb_account_type": "personnel",
                           "email": "s6800000000099@email.kmutnb.ac.th"})
    r = client.get(CALLBACK, params={"code": "c", "state": start(client)}, follow_redirects=False)
    assert r.headers["location"] == "/login?sso_error=no_account"


def test_sso_server_error(client, sso_on, monkeypatch):
    def broken(code, verifier):
        raise sso.SsoError("HTTP 400 invalid_grant")

    monkeypatch.setattr(sso, "exchange_code", broken)
    r = client.get(CALLBACK, params={"code": "c", "state": start(client)}, follow_redirects=False)
    assert r.headers["location"] == "/login?sso_error=sso"


def test_signed_in_user_skips_sso(client, sso_on):
    from .conftest import PASSWORD
    client.post("/api/v1/auth/login", json={"username": INSTRUCTOR, "password": PASSWORD})
    r = client.get("/api/v1/auth/sso/login", follow_redirects=False)
    assert r.headers["location"] == "/instructor/courses"


# --- staff without an account ask for instructor access ---

NEW_STAFF = {"sub": "newteacher", "preferred_username": "newteacher", "kmutnb_account_type": "personnel",
             "email": "newteacher@kmutnb.ac.th", "name": "อาจารย์ ใหม่"}


@pytest.fixture
def cleanup_new_staff():
    yield
    with SessionLocal() as s:
        s.query(User).filter(User.sso_subject == "newteacher").delete()
        s.commit()


def sso_sign_in(client, monkeypatch, info):
    fake_sso(monkeypatch, info)
    return client.get(CALLBACK, params={"code": "c", "state": start(client)}, follow_redirects=False)


def test_staff_request_access_then_admin_approves(client, sso_on, monkeypatch, cleanup_new_staff):
    from .conftest import ADMIN, as_user

    r = sso_sign_in(client, monkeypatch, NEW_STAFF)
    assert r.headers["location"] == "/login/request-access"
    assert "ced_session" not in r.cookies  # not signed in yet
    request_token = r.cookies["ced_access_request"]

    page = client.get("/api/v1/auth/sso/access-request").json()
    assert page == {"full_name": "อาจารย์ ใหม่", "email": "newteacher@kmutnb.ac.th",
                    "username": "newteacher", "status": "new"}
    # the request cookie is never a login
    assert client.get("/api/v1/auth/me", cookies={"ced_session": request_token}).status_code == 401

    # not sent yet: the admin does not see it
    assert client.get("/api/v1/users/access-requests", headers=as_user(ADMIN)).json() == []
    assert client.post("/api/v1/auth/sso/access-request").json()["status"] == "pending"
    pending = client.get("/api/v1/users/access-requests", headers=as_user(ADMIN)).json()
    assert [u["email"] for u in pending] == ["newteacher@kmutnb.ac.th"]
    # not mixed into the ordinary instructor list
    listed = client.get("/api/v1/users?role=instructor", headers=as_user(ADMIN)).json()
    assert "newteacher@kmutnb.ac.th" not in [u["email"] for u in listed]

    # signing in again before approval goes back to the request page
    assert sso_sign_in(client, monkeypatch, NEW_STAFF).headers["location"] == "/login/request-access"

    approved = client.post(f"/api/v1/users/{pending[0]['id']}/access-request/approve", headers=as_user(ADMIN))
    assert approved.json()["is_active"] is True and approved.json()["access_request"] is None
    r = sso_sign_in(client, monkeypatch, NEW_STAFF)
    assert r.headers["location"] == "/instructor/courses"
    assert client.get("/api/v1/auth/me").json()["role"] == "instructor"


def test_rejected_request_can_be_sent_again(client, sso_on, monkeypatch, cleanup_new_staff):
    from .conftest import ADMIN, as_user

    sso_sign_in(client, monkeypatch, NEW_STAFF)
    client.post("/api/v1/auth/sso/access-request")
    user_id = client.get("/api/v1/users/access-requests", headers=as_user(ADMIN)).json()[0]["id"]
    assert client.post(f"/api/v1/users/{user_id}/access-request/reject", headers=as_user(ADMIN)).status_code == 200
    assert client.post(f"/api/v1/users/{user_id}/access-request/approve", headers=as_user(ADMIN)).status_code == 404

    sso_sign_in(client, monkeypatch, NEW_STAFF)
    assert client.get("/api/v1/auth/sso/access-request").json()["status"] == "rejected"
    assert client.post("/api/v1/auth/sso/access-request").json()["status"] == "pending"


def test_only_admin_decides(client, sso_on):
    from .conftest import INSTRUCTOR, as_user

    assert client.get("/api/v1/users/access-requests", headers=as_user(INSTRUCTOR)).status_code == 403


def test_access_request_page_needs_the_cookie(client):
    assert client.get("/api/v1/auth/sso/access-request").status_code == 401
