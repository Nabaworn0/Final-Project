"""exam groups: any number of them, and each starts when one of its supervisors says so

starts_at stays as the planned time of the whole class; started_at is when the group really began. Exams
whose planned time has passed count as started then, so nothing that is running or over changes state.

Revision ID: 0016
Revises: 0015
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("exam_rooms", sa.Column("started_at", sa.DateTime(timezone=True)))
    op.add_column("exam_rooms", sa.Column(
        "started_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL")))
    op.execute("UPDATE exam_rooms SET started_at = coalesce(starts_at, ended_at) WHERE ended_at IS NOT NULL OR starts_at <= now()")
    op.drop_constraint("exam_rooms_number", "exam_rooms", type_="check")
    op.create_check_constraint("exam_rooms_number", "exam_rooms", "number >= 1")


def downgrade() -> None:
    op.execute("DELETE FROM exam_rooms WHERE number > 2")
    op.drop_constraint("exam_rooms_number", "exam_rooms", type_="check")
    op.create_check_constraint("exam_rooms_number", "exam_rooms", "number IN (1, 2)")
    op.drop_column("exam_rooms", "started_by_id")
    op.drop_column("exam_rooms", "started_at")
