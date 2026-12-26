"""the order in which the students of an exam group teach (drawn on a wheel); null until it is decided

Revision ID: 0019
Revises: 0018
"""

import sqlalchemy as sa
from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("exam_seats", sa.Column("position", sa.Integer))


def downgrade() -> None:
    op.drop_column("exam_seats", "position")
