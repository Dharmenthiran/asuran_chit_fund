"""add phone column to users

Revision ID: a3b9c2d1e404
Revises: f2a8c1d4e503
Create Date: 2026-12-31 09:45:00.000000

"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = 'a3b9c2d1e404'
down_revision = 'f2a8c1d4e503'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('users') as batch_op:
        batch_op.add_column(sa.Column('phone', sa.String(length=30), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('users') as batch_op:
        batch_op.drop_column('phone')
