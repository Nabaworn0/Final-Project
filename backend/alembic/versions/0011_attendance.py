"""attendance: weekly check-in per student, taken by the instructor

Revision ID: 0011
Revises: 0010
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "attendance",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("enrollment_id", UUID(as_uuid=True), sa.ForeignKey("enrollments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("week", sa.Integer, nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("marked_by", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("marked_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("enrollment_id", "week"),
        sa.CheckConstraint("status IN ('present', 'late', 'absent', 'leave')", name="attendance_status"),
        sa.CheckConstraint("week BETWEEN 1 AND 20", name="attendance_week"),
    )
    op.create_index("ix_attendance_enrollment_id", "attendance", ["enrollment_id"])


def downgrade() -> None:
    op.drop_index("ix_attendance_enrollment_id", table_name="attendance")
    op.drop_table("attendance")
