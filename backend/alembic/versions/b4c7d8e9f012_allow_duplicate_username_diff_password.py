"""allow same username with different password

Revision ID: b4c7d8e9f012
Revises: a3b9c2d1e404
Create Date: 2026-12-31 17:50:00.000000

"""
from __future__ import annotations

from alembic import op


revision = 'b4c7d8e9f012'
down_revision = 'a3b9c2d1e404'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('users') as batch_op:
        batch_op.drop_index('ix_users_username')
        batch_op.create_index('ix_users_username', ['username'], unique=False)


def downgrade() -> None:
    with op.batch_alter_table('users') as batch_op:
        batch_op.drop_index('ix_users_username')
        batch_op.create_index('ix_users_username', ['username'], unique=True)
