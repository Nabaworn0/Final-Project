"""phrases an evaluator presses instead of typing: some with each point of the form, more of their own

Existing forms get the starting phrases of app/rubric_data.py on the points that still have the original title.

Revision ID: 0018
Revises: 0017
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from app.rubric_data import CRITERIA, PHRASES

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("rubric_criteria", sa.Column("phrases", postgresql.JSONB, nullable=False, server_default="{}"))
    criteria = sa.table("rubric_criteria", sa.column("title", sa.String), sa.column("phrases", postgresql.JSONB))
    for number, _section, _form, title, _items in CRITERIA:
        good, fair, improve = PHRASES[number]
        op.execute(criteria.update().where(criteria.c.title == title)
                   .values(phrases={"good": good, "fair": fair, "improve": improve}))
    op.create_table(
        "comment_phrases",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("instructor_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("criterion", sa.String(300), nullable=False),
        sa.Column("tone", sa.String(10), nullable=False),
        sa.Column("text", sa.String(120), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("instructor_id", "criterion", "text"),
        sa.CheckConstraint("tone IN ('good', 'fair', 'improve')", name="comment_phrases_tone"),
    )


def downgrade() -> None:
    op.drop_table("comment_phrases")
    op.drop_column("rubric_criteria", "phrases")
