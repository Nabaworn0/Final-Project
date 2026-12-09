"""Add test accounts for local development. Every password is "password1234" (dev only)."""

from sqlalchemy import select

from app.db import SessionLocal
from app.models import User, UserRole
from app.security import hash_password

DEV_PASSWORD = "password1234"
ACCOUNTS = [
    ("admin@email.kmutnb.ac.th", "ผู้ดูแลระบบ", UserRole.admin, None),
    ("instructor@email.kmutnb.ac.th", "อาจารย์ทดสอบ", UserRole.instructor, None),
    ("student@email.kmutnb.ac.th", "นักศึกษาทดสอบ", UserRole.student, "6800000000001"),
]


def main() -> None:
    with SessionLocal() as session:
        for email, name, role, student_number in ACCOUNTS:
            user = session.scalar(select(User).where(User.email == email))
            if user is None:
                session.add(User(email=email, full_name=name, role=role, student_number=student_number,
                                 password_hash=hash_password(DEV_PASSWORD)))
                print(f"added {email}")
            elif user.password_hash is None:
                user.password_hash = hash_password(DEV_PASSWORD)
        session.commit()


if __name__ == "__main__":
    main()
