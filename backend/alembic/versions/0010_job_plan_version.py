"""analysis_jobs.plan_version_id: the lesson plan version a clip is compared with, fixed when it is sent

Revision ID: 0010
Revises: 0009
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # empty for jobs sent before this column: those use the plan's latest version, as they did
    op.add_column("analysis_jobs", sa.Column(
        "plan_version_id", UUID(as_uuid=True), sa.ForeignKey("lesson_plan_versions.id", ondelete="SET NULL")))


def downgrade() -> None:
    op.drop_column("analysis_jobs", "plan_version_id")
