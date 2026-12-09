"""Evaluation: rubric as data, exam committees, final-exam teams, rubric scores, weekly feedback

Loads the department form (app/rubric_data.py: 12 points, 65 sub-items, 100 marks) as rubric v1.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-09
"""
import uuid

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.rubric_data import CRITERIA, RUBRIC_NAME, RUBRIC_VERSION

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None

exam_kind = sa.Enum("midterm", "final", name="exam_kind")
evaluation_status = sa.Enum("draft", "submitted", name="evaluation_status")


def _id():
    return sa.Column("id", UUID(as_uuid=True), primary_key=True)


def _now(name: str):
    return sa.Column(name, sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)


def upgrade() -> None:
    bind = op.get_bind()
    exam_kind.create(bind, checkfirst=True)
    evaluation_status.create(bind, checkfirst=True)
    kind = sa.Enum(name="exam_kind", create_type=False)
    status = sa.Enum(name="evaluation_status", create_type=False)

    op.add_column("enrollments", sa.Column("final_team", sa.Integer()))

    rubrics = op.create_table(
        "rubrics", _id(),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        _now("created_at"),
        sa.UniqueConstraint("name", "version"),
    )
    criteria = op.create_table(
        "rubric_criteria", _id(),
        sa.Column("rubric_id", UUID(as_uuid=True), sa.ForeignKey("rubrics.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("section", sa.String(80), nullable=False),
        sa.Column("form", sa.String(4), nullable=False),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("max_score", sa.Numeric(5, 1), nullable=False),
        sa.UniqueConstraint("rubric_id", "number"),
    )
    items = op.create_table(
        "rubric_items", _id(),
        sa.Column("criterion_id", UUID(as_uuid=True), sa.ForeignKey("rubric_criteria.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(10), nullable=False),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("max_score", sa.Numeric(4, 1), nullable=False),
        sa.UniqueConstraint("criterion_id", "position"),
    )
    op.create_table(
        "exam_committees", _id(),
        sa.Column("group_id", UUID(as_uuid=True), sa.ForeignKey("student_groups.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("kind", kind, nullable=False),
        sa.Column("instructor_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.UniqueConstraint("group_id", "kind", "instructor_id"),
    )
    op.create_table(
        "evaluations", _id(),
        sa.Column("kind", kind, nullable=False),
        sa.Column("enrollment_id", UUID(as_uuid=True), sa.ForeignKey("enrollments.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("evaluator_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("rubric_id", UUID(as_uuid=True), sa.ForeignKey("rubrics.id"), nullable=False),
        sa.Column("status", status, nullable=False, server_default="draft"),
        sa.Column("topic", sa.String(300)),
        sa.Column("taught_on", sa.Date()),
        sa.Column("criterion_comments", JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("comment", sa.Text()),
        _now("created_at"),
        _now("updated_at"),
        sa.Column("submitted_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("kind", "enrollment_id", "evaluator_id"),
    )
    op.create_table(
        "evaluation_scores",
        sa.Column("evaluation_id", UUID(as_uuid=True), sa.ForeignKey("evaluations.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("item_id", UUID(as_uuid=True), sa.ForeignKey("rubric_items.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("score", sa.Numeric(4, 1), nullable=False),
    )
    op.create_table(
        "weekly_feedback", _id(),
        sa.Column("enrollment_id", UUID(as_uuid=True), sa.ForeignKey("enrollments.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("instructor_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("week", sa.Integer(), nullable=False),
        sa.Column("comment", sa.Text(), nullable=False),
        _now("created_at"),
        _now("updated_at"),
        sa.UniqueConstraint("enrollment_id", "week", "instructor_id"),
    )

    rubric_id = uuid.uuid4()
    op.bulk_insert(rubrics, [{"id": rubric_id, "name": RUBRIC_NAME, "version": RUBRIC_VERSION, "is_active": True}])
    criterion_rows, item_rows = [], []
    for number, section, form, title, sub_items in CRITERIA:
        criterion_id = uuid.uuid4()
        criterion_rows.append({"id": criterion_id, "rubric_id": rubric_id, "number": number, "section": section,
                               "form": form, "title": title, "max_score": sum(m for _, m in sub_items)})
        for position, (item_title, max_score) in enumerate(sub_items, 1):
            item_rows.append({"id": uuid.uuid4(), "criterion_id": criterion_id, "position": position,
                              "code": f"{number}.{position}", "title": item_title, "max_score": max_score})
    op.bulk_insert(criteria, criterion_rows)
    op.bulk_insert(items, item_rows)


def downgrade() -> None:
    for table in ("weekly_feedback", "evaluation_scores", "evaluations", "exam_committees",
                  "rubric_items", "rubric_criteria", "rubrics"):
        op.drop_table(table)
    op.drop_column("enrollments", "final_team")
    evaluation_status.drop(op.get_bind(), checkfirst=True)
    exam_kind.drop(op.get_bind(), checkfirst=True)
