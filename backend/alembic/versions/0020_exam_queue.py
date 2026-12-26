"""which place in the order an exam group has called; null until its first is called

Revision ID: 0020
Revises: 0019
"""

import sqlalchemy as sa
from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("exam_rooms", sa.Column("called_position", sa.Integer))


def downgrade() -> None:
    op.drop_column("exam_rooms", "called_position")
