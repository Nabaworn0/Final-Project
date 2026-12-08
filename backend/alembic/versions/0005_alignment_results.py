"""LLM alignment results and the "analyzing" job status

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-08
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE job_status ADD VALUE IF NOT EXISTS 'analyzing' AFTER 'transcribing'")
    op.create_table(
        "alignment_results",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("job_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("analysis_jobs.id", ondelete="CASCADE"),
                  nullable=False, unique=True),
        sa.Column("plan_version_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("lesson_plan_versions.id", ondelete="SET NULL")),
        sa.Column("model", sa.String(120), nullable=False),
        sa.Column("processing_s", sa.Float(), nullable=False),
        sa.Column("segment_stages", postgresql.JSONB(), nullable=False),
        sa.Column("stages", postgresql.JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("alignment_results")
    # PostgreSQL cannot drop one enum value; rebuild the type without it
    op.execute("UPDATE analysis_jobs SET status = 'transcribing' WHERE status = 'analyzing'")
    op.execute("ALTER TYPE job_status RENAME TO job_status_old")
    op.execute("CREATE TYPE job_status AS ENUM ('queued', 'downloading', 'transcribing', 'done', 'failed')")
    op.execute("ALTER TABLE analysis_jobs ALTER COLUMN status TYPE job_status USING status::text::job_status")
    op.execute("DROP TYPE job_status_old")
