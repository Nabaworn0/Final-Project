"""exam rooms: each class sits an exam as two groups in two rooms at once; pairs for the final

Until now the practice group doubled as the exam group. Committees already set for groups 1 and 2 move to
exam rooms 1 and 2 together with those groups' students, so nobody loses access to what they are scoring.
The old exam_committees table is left as it was (nothing reads it any more).

Pair numbers were per practice group and are now per class: classes where two groups used the same number
are renumbered.

Revision ID: 0013
Revises: 0012
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None

UUID = postgresql.UUID(as_uuid=True)
KIND = postgresql.ENUM("midterm", "final", name="exam_kind", create_type=False)


def upgrade() -> None:
    op.add_column("courses", sa.Column("pair_mode", sa.String(10), nullable=False, server_default="instructor"))
    op.create_check_constraint("courses_pair_mode", "courses", "pair_mode IN ('instructor', 'student')")
    op.create_table(
        "exam_rooms",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("cohort_id", UUID, sa.ForeignKey("cohorts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", KIND, nullable=False),
        sa.Column("number", sa.Integer, nullable=False),
        sa.Column("place", sa.String(80)),
        sa.Column("starts_at", sa.DateTime(timezone=True)),
        sa.Column("ended_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("cohort_id", "kind", "number"),
        sa.CheckConstraint("number IN (1, 2)", name="exam_rooms_number"),
    )
    op.create_table(
        "exam_seats",
        sa.Column("enrollment_id", UUID, sa.ForeignKey("enrollments.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("kind", KIND, primary_key=True),
        sa.Column("room_id", UUID, sa.ForeignKey("exam_rooms.id", ondelete="CASCADE"), nullable=False, index=True),
    )
    op.create_table(
        "exam_room_judges",
        sa.Column("room_id", UUID, sa.ForeignKey("exam_rooms.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("instructor_id", UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    )
    op.create_table(
        "pair_requests",
        sa.Column("from_id", UUID, sa.ForeignKey("enrollments.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("to_id", UUID, sa.ForeignKey("enrollments.id", ondelete="CASCADE"), nullable=False, index=True),
    )

    op.execute("""
        INSERT INTO exam_rooms (id, cohort_id, kind, number)
        SELECT gen_random_uuid(), used.cohort_id, used.kind, n
        FROM (SELECT DISTINCT g.cohort_id, x.kind FROM exam_committees x JOIN student_groups g ON g.id = x.group_id
              WHERE g.number IN (1, 2)) used CROSS JOIN generate_series(1, 2) n
    """)
    op.execute("""
        INSERT INTO exam_room_judges (room_id, instructor_id)
        SELECT r.id, x.instructor_id FROM exam_committees x JOIN student_groups g ON g.id = x.group_id
        JOIN exam_rooms r ON r.cohort_id = g.cohort_id AND r.kind = x.kind AND r.number = g.number
    """)
    op.execute("""
        INSERT INTO exam_seats (enrollment_id, kind, room_id)
        SELECT e.id, r.kind, r.id FROM enrollments e JOIN student_groups g ON g.id = e.group_id
        JOIN exam_rooms r ON r.cohort_id = e.cohort_id AND r.number = g.number
    """)
    op.execute("""
        WITH clash AS (
            SELECT DISTINCT cohort_id FROM enrollments WHERE final_team IS NOT NULL
            GROUP BY cohort_id, final_team HAVING count(DISTINCT group_id) > 1
        ), renumbered AS (
            SELECT id, dense_rank() OVER (PARTITION BY cohort_id ORDER BY group_id, final_team) AS team
            FROM enrollments WHERE final_team IS NOT NULL AND cohort_id IN (SELECT cohort_id FROM clash)
        )
        UPDATE enrollments e SET final_team = r.team FROM renumbered r WHERE r.id = e.id
    """)


def downgrade() -> None:
    op.drop_table("pair_requests")
    op.drop_table("exam_room_judges")
    op.drop_table("exam_seats")
    op.drop_table("exam_rooms")
    op.drop_constraint("courses_pair_mode", "courses", type_="check")
    op.drop_column("courses", "pair_mode")
