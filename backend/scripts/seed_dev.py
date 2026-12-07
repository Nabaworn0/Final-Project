"""Add test accounts for local development (no passwords: dev mode uses the X-Dev-User header)."""

from sqlalchemy import select

from app.db import SessionLocal
from app.models import User, UserRole

ACCOUNTS = [
    ("student@email.kmutnb.ac.th", "นักศึกษาทดสอบ", UserRole.student, "6800000000001"),
    ("instructor@email.kmutnb.ac.th", "อาจารย์ทดสอบ", UserRole.instructor, None),
]


def main() -> None:
    with SessionLocal() as session:
        for email, name, role, student_number in ACCOUNTS:
            if session.scalar(select(User).where(User.email == email)) is None:
                session.add(User(email=email, full_name=name, role=role, student_number=student_number))
                print(f"added {email}")
        session.commit()


if __name__ == "__main__":
    main()
