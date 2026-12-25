"""One-click test accounts on the login page."""

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.db import SessionLocal
from app.main import app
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


def test_handoff_keeps_both_accounts_signed_in(demo_on):
    student, instructor = TestClient(app), TestClient(app)  # two addresses, each with its own cookie
    assert student.post("/api/v1/auth/demo/login", json={"role": "student"}).status_code == 200
    handoff = student.post("/api/v1/auth/demo/handoff", json={"role": "instructor"})
    assert handoff.status_code == 200 and "ced_session" not in handoff.cookies
    redeemed = instructor.post("/api/v1/auth/dev-handoff/redeem", json={"token": handoff.json()["token"]})
    assert redeemed.status_code == 200
    assert student.get("/api/v1/auth/me").json()["email"] == STUDENT
    assert instructor.get("/api/v1/auth/me").json()["email"] == INSTRUCTOR


def test_handoff_is_off_on_a_server_or_without_demo(client, demo_on, monkeypatch):
    monkeypatch.setattr(settings, "auth_mode", "local")
    assert client.post("/api/v1/auth/demo/handoff", json={"role": "student"}).status_code == 404
    monkeypatch.setattr(settings, "auth_mode", "dev")
    monkeypatch.setattr(settings, "demo_login", False)
    assert client.post("/api/v1/auth/demo/handoff", json={"role": "student"}).status_code == 404
