"""exam entries: the subject and topic a student fills in before each exam

Evaluators used to type the topic and date on every evaluation. Those columns stay for the evaluations
that have them; nothing writes them any more.

Revision ID: 0014
Revises: 0013
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "exam_entries",
        sa.Column("enrollment_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("enrollments.id", ondelete="CASCADE"),
                  primary_key=True),
        sa.Column("kind", postgresql.ENUM("midterm", "final", name="exam_kind", create_type=False), primary_key=True),
        sa.Column("subject", sa.String(200), nullable=False),
        sa.Column("topic", sa.String(300), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("exam_entries")
