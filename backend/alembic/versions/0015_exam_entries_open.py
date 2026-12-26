"""exam_rooms.entries_open_at: when the instructor opened the exam for students to fill in what they will teach

Set on both rooms of a class together, like starts_at. NULL = not open.

Revision ID: 0015
Revises: 0014
"""

import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("exam_rooms", sa.Column("entries_open_at", sa.DateTime(timezone=True)))


def downgrade() -> None:
    op.drop_column("exam_rooms", "entries_open_at")
