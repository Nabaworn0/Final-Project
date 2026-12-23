"""users.access_request: a staff member who signed in through KMUTNB SSO and asks for instructor access

new = account made at the first SSO sign-in, request not sent yet; pending = waiting for an admin;
rejected = an admin said no. NULL for every ordinary account. Such accounts stay inactive until approved.

Revision ID: 0012
Revises: 0011
"""

import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("access_request", sa.String(10)))
    op.create_check_constraint("users_access_request", "users",
                               "access_request IN ('new', 'pending', 'rejected')")


def downgrade() -> None:
    op.drop_constraint("users_access_request", "users", type_="check")
    op.drop_column("users", "access_request")
