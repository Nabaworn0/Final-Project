"""Clip kind (weekly practice / midterm / final) and practice week

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-08
"""
import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

session_kind = sa.Enum("weekly", "midterm", "final", name="session_kind")


def upgrade() -> None:
    session_kind.create(op.get_bind(), checkfirst=True)
    op.add_column("teaching_sessions", sa.Column("kind", session_kind, nullable=False, server_default="weekly"))
    op.add_column("teaching_sessions", sa.Column("week", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("teaching_sessions", "week")
    op.drop_column("teaching_sessions", "kind")
    session_kind.drop(op.get_bind(), checkfirst=True)
