"""a third way to make the final's pairs: by the midterm scores, a strong student with a weak one

Revision ID: 0017
Revises: 0016
"""

from alembic import op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("courses_pair_mode", "courses", type_="check")
    op.create_check_constraint("courses_pair_mode", "courses", "pair_mode IN ('instructor', 'student', 'score')")


def downgrade() -> None:
    op.execute("UPDATE courses SET pair_mode = 'instructor' WHERE pair_mode = 'score'")
    op.drop_constraint("courses_pair_mode", "courses", type_="check")
    op.create_check_constraint("courses_pair_mode", "courses", "pair_mode IN ('instructor', 'student')")
