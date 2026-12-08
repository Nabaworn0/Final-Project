"""practice day/time of a group

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-08
"""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("student_groups", sa.Column("schedule", sa.String(80)))


def downgrade() -> None:
    op.drop_column("student_groups", "schedule")
