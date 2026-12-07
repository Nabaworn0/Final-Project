import os

# Point the app at the test database before anything imports app.db.
os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://ced:ced@localhost:5432/ced_test"
)

import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.config import settings  # noqa: E402
from app.db import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.models import User, UserRole  # noqa: E402

STUDENT = "student@email.kmutnb.ac.th"
OTHER_STUDENT = "student2@email.kmutnb.ac.th"
INSTRUCTOR = "instructor@email.kmutnb.ac.th"


@pytest.fixture(scope="session", autouse=True)
def database():
    """Build the schema with the real migrations, then remove it after the run."""
    config = Config(os.path.join(os.path.dirname(__file__), "..", "alembic.ini"))
    config.set_main_option("script_location", os.path.join(os.path.dirname(__file__), "..", "alembic"))
    command.downgrade(config, "base")
    command.upgrade(config, "head")
    with SessionLocal() as session:
        session.add_all([
            User(email=STUDENT, full_name="นักศึกษา หนึ่ง", role=UserRole.student, student_number="6800000000001"),
            User(email=OTHER_STUDENT, full_name="นักศึกษา สอง", role=UserRole.student, student_number="6800000000002"),
            User(email=INSTRUCTOR, full_name="อาจารย์ ทดสอบ", role=UserRole.instructor),
        ])
        session.commit()
    yield
    command.downgrade(config, "base")


@pytest.fixture(autouse=True)
def upload_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "upload_dir", tmp_path / "uploads")
    return tmp_path / "uploads"


@pytest.fixture
def client():
    return TestClient(app)


def as_user(email: str) -> dict:
    return {"X-Dev-User": email}
