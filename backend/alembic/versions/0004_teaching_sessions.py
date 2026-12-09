"""teaching sessions, analysis jobs and transcripts

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-08
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

UUID = postgresql.UUID(as_uuid=True)


def upgrade() -> None:
    job_status = postgresql.ENUM("queued", "downloading", "transcribing", "done", "failed", name="job_status")
    op.create_table(
        "teaching_sessions",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("student_id", UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("lesson_plan_id", UUID, sa.ForeignKey("lesson_plans.id", ondelete="SET NULL")),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("youtube_url", sa.String(300), nullable=False),
        sa.Column("youtube_id", sa.String(20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_table(
        "analysis_jobs",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("session_id", UUID, sa.ForeignKey("teaching_sessions.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("status", job_status, nullable=False),
        sa.Column("progress", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("engine", sa.String(80), nullable=False),
        sa.Column("error", sa.Text()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("started_at", sa.DateTime(timezone=True)),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
    )
    op.create_table(
        "transcripts",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("job_id", UUID, sa.ForeignKey("analysis_jobs.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("engine", sa.String(80), nullable=False),
        sa.Column("duration_s", sa.Float(), nullable=False),
        sa.Column("processing_s", sa.Float(), nullable=False),
        sa.Column("segments", postgresql.JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("transcripts")
    op.drop_table("analysis_jobs")
    op.drop_table("teaching_sessions")
    postgresql.ENUM(name="job_status").drop(op.get_bind(), checkfirst=True)
