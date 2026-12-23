"""One-click test accounts on the login page."""

import pytest

from app.config import settings
from app.db import SessionLocal
from app.models import User, UserRole

from .conftest import ADMIN, INSTRUCTOR, STUDENT


@pytest.fixture
def demo_on(monkeypatch):
    monkeypatch.setattr(settings, "demo_login", True)
    # the test database names its accounts like the seed does
    monkeypatch.setitem(__import__("app.routers.demo", fromlist=["x"]).DEMO_ACCOUNTS, "student",
                        (STUDENT, UserRole.student))
    monkeypatch.setitem(__import__("app.routers.demo", fromlist=["x"]).DEMO_ACCOUNTS, "instructor",
                        (INSTRUCTOR, UserRole.instructor))


def test_off_unless_turned_on(client, monkeypatch):
    monkeypatch.setattr(settings, "demo_login", False)
    assert client.get("/api/v1/auth/demo/status").json() == {"enabled": False}
    assert client.post("/api/v1/auth/demo/login", json={"role": "student"}).status_code == 404


@pytest.mark.parametrize("role,email", [("student", STUDENT), ("instructor", INSTRUCTOR)])
def test_one_click_login(client, demo_on, role, email):
    r = client.post("/api/v1/auth/demo/login", json={"role": role})
    assert r.status_code == 200 and r.json()["email"] == email
    assert client.get("/api/v1/auth/me").json()["email"] == email


def test_admin_is_not_offered(client, demo_on):
    assert client.post("/api/v1/auth/demo/login", json={"role": "admin"}).status_code == 422
    with SessionLocal() as s:
        assert s.query(User).filter(User.email == ADMIN).one().role == UserRole.admin
