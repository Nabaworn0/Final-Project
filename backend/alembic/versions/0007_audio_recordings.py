"""Practice recordings from an uploaded audio file; drop clip kind/week

Clips are a student self-check tool, not submissions (decided 2026-12-08), so the
kind/week fields from 0006 go away. A recording is a YouTube link or an audio file.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-08
"""
import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None

clip_source = sa.Enum("youtube", "audio", name="clip_source")
session_kind = sa.Enum("weekly", "midterm", "final", name="session_kind")


def upgrade() -> None:
    op.drop_column("teaching_sessions", "week")
    op.drop_column("teaching_sessions", "kind")
    session_kind.drop(op.get_bind(), checkfirst=True)

    clip_source.create(op.get_bind(), checkfirst=True)
    op.add_column("teaching_sessions", sa.Column("source", clip_source, nullable=False, server_default="youtube"))
    op.alter_column("teaching_sessions", "youtube_url", existing_type=sa.String(300), nullable=True)
    op.alter_column("teaching_sessions", "youtube_id", existing_type=sa.String(20), nullable=True)
    op.add_column("teaching_sessions", sa.Column("audio_path", sa.String(500), nullable=True))
    op.add_column("teaching_sessions", sa.Column("audio_filename", sa.String(255), nullable=True))
    op.add_column("teaching_sessions", sa.Column("audio_size", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.execute("DELETE FROM teaching_sessions WHERE source = 'audio'")
    for column in ("audio_size", "audio_filename", "audio_path", "source"):
        op.drop_column("teaching_sessions", column)
    clip_source.drop(op.get_bind(), checkfirst=True)
    op.alter_column("teaching_sessions", "youtube_id", existing_type=sa.String(20), nullable=False)
    op.alter_column("teaching_sessions", "youtube_url", existing_type=sa.String(300), nullable=False)
    session_kind.create(op.get_bind(), checkfirst=True)
    op.add_column("teaching_sessions", sa.Column("kind", session_kind, nullable=False, server_default="weekly"))
    op.add_column("teaching_sessions", sa.Column("week", sa.Integer(), nullable=True))
